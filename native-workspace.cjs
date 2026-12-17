"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {SANDBOX_CONFIG}=require("./native-runtime-probe.cjs");
const POLICY_TEXT=JSON.stringify(SANDBOX_CONFIG,null,2)+"\n";
const IGNORE_TEXT="# Cursor independent SDK client: additional context exclusions\n.env*\n*.pem\n*.key\n*.pfx\n*.p12\n*.kdbx\n**/credentials*\n**/secrets*\n**/.ssh/\n**/.aws/\n**/.azure/\n**/.git/\n**/node_modules/\n";
const SAFE_FIELDS=new Set(["type","readBoundary","additionalReadPaths","additionalReadonlyPaths","additionalReadwritePaths","networkPolicy","disableTmpWrite","privateTmp","enableSharedBuildCache","networkPolicyStrict"]);
class NativePolicyError extends Error{}
function emptyArray(v){return v===undefined||(Array.isArray(v)&&v.length===0);}
function validPolicy(value,{project=true}={}){
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!SAFE_FIELDS.has(k)))return false;
  if(value.type!==undefined&&value.type!=="workspace_readwrite")return false;
  if(project?value.readBoundary!=="workspace":value.readBoundary!==undefined&&value.readBoundary!=="workspace")return false;
  if(!["additionalReadPaths","additionalReadonlyPaths","additionalReadwritePaths"].every(k=>emptyArray(value[k])))return false;
  if(["disableTmpWrite","privateTmp","networkPolicyStrict","enableSharedBuildCache"].some(k=>value[k]!==undefined&&typeof value[k]!=="boolean"))return false;
  if(value.enableSharedBuildCache===true)return false;
  const n=value.networkPolicy;
  if(n===undefined)return !project;
  if(!n||typeof n!=="object"||Array.isArray(n)||Object.keys(n).some(k=>!["default","allow","deny"].includes(k)))return false;
  if(project?n.default!=="deny":n.default!==undefined&&n.default!=="deny")return false;
  if(!emptyArray(n.allow))return false;
  if(n.deny!==undefined&&(!Array.isArray(n.deny)||n.deny.some(v=>typeof v!=="string")))return false;
  return !project||(["127.0.0.1","::1"].every(v=>n.deny?.includes(v)));
}
async function regularText(file,{optional=false}={}){
  try{const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>65536)throw new NativePolicyError("Native runtime policy must be a regular, small file.");return await fs.readFile(file,"utf8");}
  catch(e){if(optional&&e.code==="ENOENT")return null;throw e;}
}
async function directory(file,{optional=false}={}){
  try{const st=await fs.lstat(file);if(!st.isDirectory()||st.isSymbolicLink())throw new NativePolicyError("Native runtime configuration folder is not a regular directory.");return true;}catch(e){if(optional&&e.code==="ENOENT")return false;throw e;}
}
async function absent(file){try{await fs.lstat(file);return false;}catch(e){if(e.code==="ENOENT")return true;throw e;}}
function parsePolicy(text){try{return JSON.parse(text);}catch{throw new NativePolicyError("Native sandbox policy is not valid JSON.");}}
async function checkAmbient(home=os.homedir()){
  const dir=path.join(home,".cursor");if(!await directory(dir,{optional:true}))return;
  const text=await regularText(path.join(dir,"sandbox.json"),{optional:true});
  if(text!==null&&!validPolicy(parsePolicy(text),{project:false}))throw new NativePolicyError("User-level Cursor sandbox configuration may widen access. Native runtime remains disabled.");
  // User settings are not loaded by the SDK configuration below; reject executable hooks anyway.
  if(!await absent(path.join(dir,"hooks.json")))throw new NativePolicyError("User-level Cursor hooks are present. Native beta does not run with unreviewed local hooks.");
}
async function validateNativeWorkspace(root,{home=os.homedir()}={}){
  const base=await fs.realpath(root);const config=path.join(base,".cursor");
  if(!await directory(config,{optional:true}))throw new NativePolicyError("Workspace has no native sandbox policy. Run Cursor: Enable Native Runtime.");
  const text=await regularText(path.join(config,"sandbox.json"),{optional:true});
  if(text===null||!validPolicy(parsePolicy(text)))throw new NativePolicyError("Workspace sandbox policy is missing or not sufficiently restrictive. Native runtime remains disabled.");
  for(const file of ["hooks.json","permissions.json","cli.json","mcp.json","plugins.json"]){if(!await absent(path.join(config,file)))throw new NativePolicyError("Workspace has additional Cursor execution settings. Native beta will not run with unreviewed overrides.");}
  // Parent rule loading is disabled, but the underlying SDK may discover a Git root or a parent policy.
  // Reject nested policy-bearing ancestors rather than silently merging them.
  for(let parent=path.dirname(base);parent!==path.dirname(parent);parent=path.dirname(parent)){
    if(parent===home)break;
    for(const name of ["sandbox.json","hooks.json","permissions.json","cli.json"]){if(!await absent(path.join(parent,".cursor",name)))throw new NativePolicyError("An ancestor Cursor execution policy is present. Open the intended repository root.");}
  }
  await regularText(path.join(base,".cursorignore"),{optional:true});
  await checkAmbient(home);
  return {cwd:base,policyText:text};
}
async function provisionNativeWorkspace(root,options={}){
  const base=await fs.realpath(root),config=path.join(base,".cursor");await checkAmbient(options.home);
  if(!await directory(config,{optional:true}))await fs.mkdir(config,{mode:0o700});
  const file=path.join(config,"sandbox.json");
  if(await absent(file))await fs.writeFile(file,POLICY_TEXT,{flag:"wx",mode:0o600});
  // Never overwrite existing policies or ignores. Existing .cursorignore is the user's policy.
  const checked=await validateNativeWorkspace(base,options),ignore=path.join(base,".cursorignore");
  if(await absent(ignore))await fs.writeFile(ignore,IGNORE_TEXT,{flag:"wx",mode:0o600});
  return checked;
}
function nativeInstruction(mode){return (mode==="auto"?"Infer intent automatically. For questions, explanations, reviews, architecture and planning, inspect relevant code and answer without changing files or running commands that modify state. When the user requests implementation, fix, refactor or validation, use the available tools to accomplish and verify the requested outcome. If materially ambiguous, ask before changing code.":"Work on the requested implementation; inspect the code and verify with appropriate local tests.")+" Native shell execution is sandboxed. Use local installed dependencies; do not try to bypass denied operations or request escalation. Do not inspect credential files, tokens, environment secrets or unrelated data. Do not install packages, commit, push, reset, discard user changes, alter security configuration, or access network services. Do not modify unrelated files. Native edits and shell writes are immediate on disk; report the files changed, commands and test outcomes accurately.";}
function agentOptions({key,model,cwd,store,onDenied}){return{apiKey:key,model,tools:["read","grep","glob","ls","edit","shell"],local:{cwd,settingSources:["project","team","mdm"],loadParentRules:false,sandboxOptions:{enabled:true},store,onToolApproval:async request=>{const kind=["shell","read","write","delete","mcp"].includes(request?.kind)?request.kind:"unknown";onDenied?.(kind);return{kind:"rejected",reason:"Native beta does not permit operations outside its sandbox or approval escalations. Do not retry outside the sandbox."};}}};}
function cleanWorkerEnv(env=process.env){const clean={};for(const name of ["PATH","HOME","USER","LOGNAME","SHELL","TMPDIR","TMP","TEMP","LANG","LC_ALL","LC_CTYPE","TERM","SystemRoot","WINDIR"]){if(typeof env[name]==="string")clean[name]=env[name];}clean.ELECTRON_RUN_AS_NODE="1";return clean;}
module.exports={NativePolicyError,POLICY_TEXT,IGNORE_TEXT,validPolicy,validateNativeWorkspace,provisionNativeWorkspace,nativeInstruction,agentOptions,cleanWorkerEnv};
