"use strict";
const fs=require("node:fs"),path=require("node:path");
const VERSION="1.6.0";
function sdkRoot(storage,extensionPath=__dirname){for(const dir of [path.join(extensionPath,"node_modules","@cursor","sdk"),...(storage?[path.join(storage,"cursor-sdk-runtime","node_modules","@cursor","sdk")]:[])]){
 try{const meta=JSON.parse(fs.readFileSync(path.join(dir,"package.json"),"utf8"));if(meta.name==="@cursor/sdk"&&meta.version===VERSION&&fs.statSync(path.join(dir,"dist","cjs","index.js")).isFile())return dir;}catch{}
 }return null;}
function loadSDK(storage){const root=sdkRoot(storage);if(!root)throw Error("Cursor SDK "+VERSION+" is not installed. Run Cursor: Setup SDK Runtime.");return require(path.join(root,"dist","cjs","index.js"));}
function setupArgs(storage){return["install","--prefix",path.join(storage,"cursor-sdk-runtime"),"--save-exact","--no-audit","--no-fund","@cursor/sdk@"+VERSION];}
module.exports={VERSION,sdkRoot,loadSDK,setupArgs};
