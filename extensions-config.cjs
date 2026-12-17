"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
function mcpConfig(name,url){
  if(typeof name!=="string"||!(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/).test(name)||name==="custom-user-tools")throw Error("Choose a simple, unique MCP server name.");
  let u;try{u=new URL(url);}catch{throw Error("Enter a valid MCP endpoint URL.");}
  const loopback=["localhost","127.0.0.1","[::1]"].includes(u.hostname);
  if((u.protocol!=="https:"&&!(loopback&&u.protocol==="http:"))||u.username||u.password||u.search||u.hash||u.href.length>1000)throw Error("Use HTTPS or explicitly selected local HTTP, without credentials, query or fragment.");
  return{name,url:u.href};
}
function serverOptions(config){const c=mcpConfig(config.name,config.url);return{[c.name]:{type:"http",url:c.url,skills:"disabled"}};}
async function workspaceSkills(root,ignored=()=>false){
  const base=await fs.realpath(root),result=[];
  for(const parent of [".cursor/skills",".agents/skills"]){
    const dir=path.join(base,parent);let entries;try{if(await fs.realpath(dir)!==dir)continue;entries=await fs.readdir(dir,{withFileTypes:true});}catch{continue;}
    for(const entry of entries.slice(0,200)){if(!entry.isDirectory()||entry.isSymbolicLink()||!(/^[a-zA-Z0-9_-]{1,80}$/).test(entry.name))continue;
      const rel=parent+"/"+entry.name+"/SKILL.md";if(ignored(rel))continue;
      try{const file=path.join(base,rel),st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>20000||await fs.realpath(file)!==file)continue;result.push({name:entry.name,rel});}catch{}
    }
  }return result;
}
async function loadSkill(root,relative,ignored=()=>false){
  const available=await workspaceSkills(root,ignored);if(!available.some(x=>x.rel===relative))throw Error("Selected skill is unavailable or excluded.");
  const base=await fs.realpath(root),file=path.join(base,relative),text=new TextDecoder("utf-8",{fatal:true}).decode(await fs.readFile(file));
  if(!text.trim()||text.length>20000||text.includes("\0")||/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{20,})\b/i.test(text))throw Error("Skill contains unsupported or potential credential content.");
  return text;
}
module.exports={mcpConfig,serverOptions,workspaceSkills,loadSkill};
