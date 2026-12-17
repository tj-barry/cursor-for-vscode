"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),ignore=require("ignore");
async function loadContextIgnore(root){
 const base=await fs.realpath(root),file=path.join(base,".cursorignore");let stat;
 try{stat=await fs.lstat(file);}catch(e){if(e.code==="ENOENT")return ()=>false;throw e;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>64000||await fs.realpath(file)!==file)throw Error("Workspace .cursorignore is not a supported regular file.");
 const rules=ignore().add(await fs.readFile(file,"utf8"));return rel=>rules.ignores(rel);
}
module.exports={loadContextIgnore};
