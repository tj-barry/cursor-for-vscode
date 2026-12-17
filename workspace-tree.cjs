"use strict";
const path=require("node:path").posix;
const {attachmentAllowed,makeSnapshot,hash}=require("./core.cjs");
const SKIP=new Set([".git","node_modules","dist","build","target",".venv","venv","__pycache__",".next",".cache",".cursor",".codex",".cursorignore",".ssh",".aws",".azure"]);
const MAX_PATHS=20000,MAX_READS=1200,MAX_BYTES=8000000;
function allowed(name) {
  if(typeof name!=="string" || !name.startsWith("/") || name.includes("\\") || name.includes("\0"))return false;
  const parts=name.slice(1).split("/");
  if(parts.some(p=>!p||p==="."||p===".."||SKIP.has(p.toLowerCase())))return false;
  return attachmentAllowed(name.slice(1));
}
function matches(name,pattern) {
  try{return path.matchesGlob(name,pattern)}catch{return false;}
}
function within(prefix,name) {return prefix==="/"||name.startsWith(prefix.replace(/\/$/,"")+"/");}
class WorkspaceTree {
  constructor({entries,readFile,validateNew,readOnly=false}) {
    this.entries=new Map(entries.filter(e=>allowed(e.path)).slice(0,MAX_PATHS).map(e=>[e.path,e]));
    this.readFile=readFile;this.validateNew=validateNew;this.readOnly=readOnly;
    this.original=new Map();this.overlay=new Map();this.totalBytes=0;this.reads=0;
  }
  paths(){return [...new Set([...this.entries.keys(),...this.overlay.keys()])].sort();}
  async *list(prefix="/",o={}) {
    const base=prefix==="/"?"":prefix.replace(/\/$/,"")+"/";
    const seen=new Set();let count=0;
    for(const name of this.paths()) {
      if(!within(prefix,name))continue;
      const rel=name.slice(base.length||1);
      if(o.excludes?.some(pattern=>matches(rel,pattern)||(!pattern.includes("/")&&rel.split("/").some(p=>matches(p,pattern)))))continue;
      let result=name,kind="file";
      if(Number.isInteger(o.maxDepth)&&o.maxDepth>0&&rel.split("/").length>o.maxDepth){result=(base||"/")+rel.split("/").slice(0,o.maxDepth).join("/");kind="directory";}
      if(seen.has(result))continue;
      seen.add(result);yield {path:result,kind};if(++count>=(o.limit||MAX_PATHS))return;
    }
  }
  async stat(name){if(this.entries.has(name)||this.overlay.has(name))return{kind:"file"};if(this.paths().some(p=>within(name,p)))return{kind:"directory"};return{kind:"missing"};}
  async *glob(pattern,dir="/",o={}){let count=0;for await(const item of this.list(dir)){const rel=item.path.slice(dir==="/"?1:dir.replace(/\/$/,"").length+1);if(matches(rel,pattern)||matches(rel,pattern.replace(/^\*\*\//,""))){yield item;if(++count>=(o.limit||MAX_PATHS))return;}}}
  async read(name){
    if(!allowed(name))throw new Error("Path is outside approved source policy");
    if(this.overlay.has(name))return this.overlay.get(name);
    if(this.original.has(name))return this.original.get(name);
    const entry=this.entries.get(name);if(!entry)throw new Error("File is not in workspace inventory");
    if(this.reads++>=MAX_READS)throw new Error("Per-turn read budget reached");
    const text=await this.readFile(entry);
    if(typeof text!=="string")throw new Error("Unsupported binary file");
    makeSnapshot(name.slice(1),text);
    this.totalBytes+=Buffer.byteLength(text);
    if(this.totalBytes>MAX_BYTES)throw new Error("Per-turn source budget reached");
    this.original.set(name,text);return text;
  }
  async *grep(q){
    if(typeof q.pattern!=="string"||q.pattern.length>180||/\([^)]*[+*][^)]*\)[+*{]|\\[1-9]|\(\?/.test(q.pattern))throw new Error("Search expression is too complex");
    let exp;try{exp=new RegExp(q.pattern,q.caseInsensitive?"i":"")}catch{throw new Error("Invalid search pattern");}
    let hits=0,scanned=0;
    for(const name of this.paths()){
      if(q.path&&q.path!==name&&!within(q.path,name))continue;
      if(q.glob&&!matches(path.basename(name),q.glob)&&!matches(name.slice(1),q.glob))continue;
      if(q.excludes?.some(p=>matches(name.slice(1),p)))continue;
      if(++scanned>600)return;
      let content;try{content=await this.read(name);}catch{continue;}
      let lineNumber=0;for(const line of content.split(/\r?\n/)){lineNumber++;if(line.length>1500)continue;if(exp.test(line)){yield {path:name,lineNumber,line};if(++hits>=(q.maxResults||200))return;}}
    }
  }
  async write(name,value){
    if(this.readOnly)throw new Error("Ask mode is read-only");
    if(!allowed(name))throw new Error("Path is outside approved source policy");
    if(typeof value!=="string") {try{value=new TextDecoder("utf-8",{fatal:true}).decode(value);}catch{throw new Error("Binary writes not allowed");}}
    makeSnapshot(name.slice(1),value);
    if(this.overlay.size>=25&&!this.overlay.has(name))throw new Error("Per-turn changed file limit reached");
    if(this.entries.has(name))await this.read(name);
    else await this.validateNew(name);
    this.overlay.set(name,value);
  }
  async delete(){throw new Error("Deletion is disabled in this preview; ask the user to delete explicitly.");}
  changes(){return [...this.overlay.entries()].filter(([p,v])=>!this.original.has(p)||this.original.get(p)!==v).map(([p,v])=>({path:p,entry:this.entries.get(p),before:this.original.get(p),after:v,hash:this.original.has(p)?hash(this.original.get(p)):null}));}
}
module.exports={WorkspaceTree,allowed,within,MAX_PATHS};
