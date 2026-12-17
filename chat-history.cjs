"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto");
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES=2_000_000,MAX_MESSAGES=200;
function scope(profileId,workspaceUri){if(!ID.test(profileId??"")||typeof workspaceUri!=="string"||!workspaceUri)return null;return crypto.createHash("sha256").update(profileId+"\0"+workspaceUri).digest("hex");}
function transcript(messages){
  const items=(Array.isArray(messages)?messages:[]).filter(m=>["user","assistant","event"].includes(m?.role)&&typeof m.text==="string"&&(m.role!=="assistant"||m.done)).slice(-MAX_MESSAGES).map(m=>({role:m.role,text:m.text.slice(0,400000),...(m.role==="assistant"?{id:ID.test(m.id??"")?m.id:crypto.randomUUID(),done:true,modelLabel:typeof m.modelLabel==="string"?m.modelLabel.slice(0,200):"",tokens:Number.isSafeInteger(m.tokens)&&m.tokens>=0?m.tokens:undefined}:{})}));
  while(items.length&&Buffer.byteLength(JSON.stringify(items))>MAX_BYTES-1000)items.shift();
  return items;
}
function directory(storage,key){if(!/^[a-f0-9]{64}$/.test(key??""))throw Error("Invalid history scope");return path.join(storage,"chat-history-v1",key);}
function filename(storage,key,id){if(!ID.test(id??""))throw Error("Invalid chat id");return path.join(directory(storage,key),id+".json");}
async function save(storage,key,id,messages){
  const clean=transcript(messages);if(!clean.some(m=>m.role==="user"))return false;
  const target=filename(storage,key,id),dir=path.dirname(target);await fs.mkdir(dir,{recursive:true,mode:0o700});
  const first=clean.find(m=>m.role==="user");const chat={id,updated:Date.now(),title:first.text.replace(/\s+/g," ").slice(0,100),messages:clean};
  const tmp=path.join(dir,"."+crypto.randomUUID()+".tmp");
  try{await fs.writeFile(tmp,JSON.stringify(chat),{mode:0o600,flag:"wx"});await fs.rename(tmp,target);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
  return true;
}
async function load(storage,key,id){const file=filename(storage,key,id);const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)throw Error("Invalid chat history");const item=JSON.parse(await fs.readFile(file,"utf8"));if(item.id!==id||!Number.isSafeInteger(item.updated)||typeof item.title!=="string")throw Error("Invalid chat");return{...item,title:item.title.slice(0,100),messages:transcript(item.messages)};}
async function list(storage,key){let files;try{files=await fs.readdir(directory(storage,key));}catch(e){if(e.code==="ENOENT")return[];throw e;}
  const ids=files.filter(f=>f.endsWith(".json")&&ID.test(f.slice(0,-5))).map(f=>f.slice(0,-5)),result=[];
  for(let i=0;i<ids.length;i+=32){const batch=await Promise.all(ids.slice(i,i+32).map(async id=>{try{const c=await load(storage,key,id);return{id:c.id,title:c.title,updated:c.updated};}catch{return null;}}));result.push(...batch.filter(Boolean));}
  return result.sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id));
}
async function remove(storage,key,id){await fs.rm(filename(storage,key,id),{force:true});}
// Context is intentionally bounded and recent; do not resend the entire history.
function recent(messages,max=6000){
  const turns=transcript(messages).filter(m=>m.role==="user"||m.role==="assistant").slice(-6);
  let left=max,out=[];for(const m of turns.reverse()){const prefix=m.role+": ",text=m.text.length>Math.min(2000,left-prefix.length)?m.text.slice(0,Math.max(0,Math.min(2000,left-prefix.length-14)))+" [truncated]":m.text;const line=prefix+text;if(left<line.length)break;out.unshift(line);left-=line.length+1;}
  return out.join("\n");
}
module.exports={scope,transcript,save,load,list,remove,recent};
