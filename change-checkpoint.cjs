"use strict";
// Bounded, in-memory source checkpoints. Never snapshot unrestricted workspace data.
const fs=require("node:fs/promises"),{constants}=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {allowed}=require("./workspace-tree.cjs"),{makeSnapshot}=require("./core.cjs");
const MAX_FILES=2000,MAX_FILE_BYTES=200000,MAX_BYTES=16000000,MAX_CHANGES=100,MAX_CHANGE_BYTES=6000000;
const digest=b=>crypto.createHash("sha256").update(b).digest("hex");
function eligible(rel){return typeof rel==="string"&&allowed("/"+rel)&&!rel.includes("\\")&&!/^(?:\.vscode|\.claude|\.agents|\.github)\//i.test(rel)&&!/(?:^|\/)(?:\.cursorignore|\.gitignore|\.gitmodules)$/.test(rel);}
async function safeTarget(base,rel,{missing=false}={}){
  if(!eligible(rel))throw Error("Excluded or invalid checkpoint path.");
  const target=path.resolve(base,rel);if(path.relative(base,target).split(path.sep).join("/")!==rel)throw Error("Path outside checkpoint workspace.");
  const parent=await fs.realpath(path.dirname(target));if(parent!==path.dirname(target))throw Error("Symlink parent is excluded.");
  let st;try{st=await fs.lstat(target);}catch(e){if(missing&&e.code==="ENOENT")return{target,stat:null};throw e;}
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>MAX_FILE_BYTES||await fs.realpath(target)!==target)throw Error("Unsupported file or path alias.");
  return{target,stat:st};
}
async function readRecord(base,rel){
  const {target,stat}=await safeTarget(base,rel);
  let data;const fd=await fs.open(target,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const opened=await fd.stat();if(!opened.isFile()||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.nlink!==1||opened.size>MAX_FILE_BYTES)throw Error("File changed during checkpoint read.");
    data=Buffer.alloc(opened.size);let offset=0;while(offset<data.length){const {bytesRead}=await fd.read(data,offset,data.length-offset,offset);if(!bytesRead)throw Error("File changed during checkpoint read.");offset+=bytesRead;}
    const end=await fd.stat();if(end.size!==opened.size||end.mtimeMs!==opened.mtimeMs||end.mode!==opened.mode||await fs.realpath(target)!==target)throw Error("File changed during checkpoint read.");
  }finally{await fd.close();}
  const text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(data);
  if(text.includes("\0"))throw Error("Binary file.");makeSnapshot(rel,text);
  // Keep exact original bytes, including CRLF and BOM.
  return {data,hash:digest(data),mode:stat.mode&0o777};
}
async function snapshot(root,paths,{inventoryComplete=true,maxFiles=MAX_FILES,maxBytes=MAX_BYTES}={}){
  const base=await fs.realpath(root),all=[...new Set(paths.filter(eligible))].sort(),seen=new Set(all),files=new Map();
  let bytes=0,skipped=0,attempted=0;
  for(const rel of all){if(attempted++>=maxFiles||bytes>=maxBytes){skipped++;continue;}try{const record=await readRecord(base,rel);if(bytes+record.data.length>maxBytes){skipped++;continue;}files.set(rel,record);bytes+=record.data.length;}catch{skipped++;}}
  return{base,seen,files,inventoryComplete,skipped,bytes};
}
function compare(before,after,{maxChanges=MAX_CHANGES,maxBytes=MAX_CHANGE_BYTES}={}){
  if(before.base!==after.base)throw Error("Checkpoint workspace changed.");
  const changes=[];let omitted=0,bytes=0,total=0;
  for(const rel of new Set([...before.files.keys(),...after.files.keys()])){
    const a=before.files.get(rel),b=after.files.get(rel);let kind;
    if(a&&b){if(a.hash===b.hash&&a.mode===b.mode)continue;kind="modified";}
    else if(a&&!b&&after.inventoryComplete&&!after.seen.has(rel))kind="deleted";
    else if(!a&&b&&before.inventoryComplete&&!before.seen.has(rel))kind="created";
    else continue;
    total++;const size=(a?.data.length??0)+(b?.data.length??0);if(changes.length>=maxChanges||bytes+size>maxBytes){omitted++;continue;}
    bytes+=size;changes.push({rel,kind,before:a??null,after:b??null});
  }
  changes.sort((a,b)=>a.rel.localeCompare(b.rel));
  const partial=!before.inventoryComplete||!after.inventoryComplete||before.skipped>0||after.skipped>0||omitted>0;
  return{changes,partial,omitted,total,bytes,skipped:before.skipped+after.skipped};
}
function undoable(checkpoint){return checkpoint.changes.length>0&&!checkpoint.omitted&&!checkpoint.reviewOnly&&checkpoint.changes.every(c=>c.kind==="modified"&&c.before&&c.after);}
async function checkedCurrent(base,c,isDirty){
  if(isDirty(c.rel))throw Error("An affected editor has unsaved changes: "+c.rel);
  const current=await readRecord(base,c.rel);if(current.hash!==c.after.hash||current.mode!==c.after.mode)throw Error("File changed after this Cursor turn: "+c.rel);
  return current;
}
async function undoModified(root,checkpoint,{isDirty=()=>false,beforeWrite=()=>{}}={}){
  if(!undoable(checkpoint))throw Error("This turn contains additions, deletions or unrecorded changes. Review it manually.");
  const base=await fs.realpath(root);if(base!==checkpoint.base)throw Error("Checkpoint belongs to another workspace.");
  // Check every file first; a conflict blocks the entire restore before writing.
  for(const c of checkpoint.changes)await checkedCurrent(base,c,isDirty);
  const restored=[];
  try{
    for(const c of checkpoint.changes){
      await beforeWrite(c.rel);await checkedCurrent(base,c,isDirty);
      const {target}=await safeTarget(base,c.rel);const temp=path.join(path.dirname(target),".cursor-undo-"+crypto.randomUUID()+".tmp");let created=false;
      try{
        await fs.writeFile(temp,c.before.data,{flag:"wx",mode:c.before.mode});created=true;await fs.chmod(temp,c.before.mode);
        // Optimistic comparison immediately before the atomic per-file replacement.
        await checkedCurrent(base,c,isDirty);const latest=await safeTarget(base,c.rel);
        if(latest.target!==target)throw Error("Checkpoint path changed.");
        await fs.rename(temp,target);created=false;restored.push(c.rel);
      }finally{if(created)await fs.unlink(temp).catch(()=>{});}
    }
    return{restored,complete:true};
  }catch(e){return{restored,complete:false,reason:e.message};}
}
function safeView(checkpoint){return{id:checkpoint.id,total:checkpoint.total,partial:checkpoint.partial,omitted:checkpoint.omitted,changes:checkpoint.changes.map(c=>({rel:c.rel,kind:c.kind})),undoable:undoable(checkpoint)&&!checkpoint.undone&&!checkpoint.restoreAttempted};}
module.exports={MAX_FILES,MAX_BYTES,MAX_CHANGES,MAX_CHANGE_BYTES,eligible,snapshot,compare,undoable,undoModified,safeView};
