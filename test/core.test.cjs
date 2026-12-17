const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../core.cjs");
test("identity matches case-insensitively, and checks user ID when available",()=>{
  assert.equal(c.sameIdentity({userEmail:"TJ@example.com",userId:4},{email:"tj@example.com",userId:4}),true);
  assert.equal(c.sameIdentity({userEmail:"TJ@example.com",userId:5},{email:"tj@example.com",userId:4}),false);
  assert.equal(c.sameIdentity({userEmail:"other@example.com"},{email:"tj@example.com"}),false);
});
test("expired and unknown expiry credentials fail closed",()=>{
  assert.equal(c.profileUsable({expiresAt:101},100),true);
  assert.equal(c.profileUsable({expiresAt:99},100),false);
  assert.equal(c.profileUsable({},100),false);
});
test("account catalog and exact allowed default model parameters",()=>{
  const all=[{id:"a",displayName:"A",secret:"no",variants:[{isDefault:true,params:[{id:"effort",value:"high"}]}],parameters:[{id:"effort",values:[{value:"high"}]}]}];
  assert.deepEqual(c.safeModels(all),[{id:"a",name:"A"}]);
  assert.deepEqual(c.chooseModel(all,"a"),{id:"a",params:[{id:"effort",value:"high"}]});
  assert.throws(()=>c.chooseModel(all,"b"));
});
test("credential and traversal exclusions",()=>{
  for(const file of [".env","src/.env.local",".git/config","../secret.ts","/tmp/x","src/private_key.json","src/credentials.json",".aws/config","src/foo.pem","src/foo\\..\\bar.ts"]) assert.equal(c.attachmentAllowed(file),false,file);
  assert.equal(c.attachmentAllowed("src/greet.ts"),true);
  assert.throws(()=>c.makeSnapshot("src/code.ts","-----BEGIN PRIVATE KEY-----"));
  assert.throws(()=>c.makeSnapshot("src/code.ts","a".repeat(100001)));
});
test("snapshot and draft approval binds content and identity",()=>{
  const s=c.makeSnapshot("src/greet.ts","hello");
  assert.equal(s.virtualPath,"/repo/src/greet.ts");
  const draft={profileId:"A",originalHash:s.hash};
  assert.equal(c.canApply(draft,"A","hello"),true);
  assert.equal(c.canApply(draft,"B","hello"),false);
  assert.equal(c.canApply(draft,"A","changed"),false);
});
test("profile projection does not expose secret material",()=>{
  assert.equal(c.safeProfile({id:"p",email:"user@example.com",apiKey:"secret"}).apiKey,undefined);
});
test("auto is model-directed and manual Ask always enforces read-only",()=>{
  const p=c.turnPolicy("auto","Explain the code");
  assert.equal(p.mode,"auto");
  assert.equal(p.readOnly,false);
  assert.match(p.instruction,/infer intent/);
  assert.equal(c.turnPolicy("ask","Modify the file").readOnly,true);
  assert.equal(c.turnPolicy("agent","Implement the feature").readOnly,false);
});
test("explicit no-edit instructions impose a read-only filesystem even in Auto or Agent",()=>{
  for(const mode of ["auto","agent"])for(const prompt of ["Review this and do not edit the files","Just explain the bug","Read-only analysis please","Fix possible issues without changing anything","Do not make any changes"]){assert.equal(c.turnPolicy(mode,prompt).readOnly,true,prompt);}
});
function routerCatalog(values){return [{id:"auto-smart",displayName:"Auto",parameters:[{id:"optimize_for",values:values.map(value=>({value}))}],variants:[{isDefault:true,params:[{id:"optimize_for",value:"intelligence"}]}]},{id:"default",displayName:"Auto"},{id:"composer-2.5",displayName:"Composer 2.5"},{id:"claude-opus",displayName:"Claude Opus"}];}
test("provider Router expands only catalog-authorized modes and never sends bare Auto or default",()=>{
  const catalog=routerCatalog(["cost","balanced","intelligence","default","future"]),choices=c.safeModels(catalog);
  assert.deepEqual(choices.map(x=>x.id),["@router/cost","@router/balanced","@router/intelligence","composer-2.5","claude-opus"]);
  for(const value of ["cost","balanced","intelligence"])assert.deepEqual(c.chooseModel(catalog,"@router/"+value),{id:"auto-smart",params:[{id:"optimize_for",value}]});
  for(const id of ["auto-smart","default","@router/default","@router/future"])assert.throws(()=>c.chooseModel(catalog,id));
});
test("restricted enterprise router catalog never invents disallowed mode or silently escalates",()=>{
  const catalog=routerCatalog(["balanced"]),choices=c.safeModels(catalog);
  assert.deepEqual(choices.map(m=>m.id),["@router/balanced","composer-2.5","claude-opus"]);
  assert.throws(()=>c.chooseModel(catalog,"@router/cost"));assert.throws(()=>c.chooseModel(catalog,"@router/intelligence"));
  assert.equal(c.defaultModelChoice(choices,"@router/cost"),"");assert.equal(c.defaultModelChoice(choices),"composer-2.5");
});
test("legacy preference migration is cost-first, manual model choice preserved and missing selection requires user choice",()=>{
  const choices=c.safeModels(routerCatalog(["cost","balanced","intelligence"]));
  assert.equal(c.defaultModelChoice(choices),"@router/cost");assert.equal(c.defaultModelChoice(choices,"auto-smart"),"@router/cost");assert.equal(c.defaultModelChoice(choices,"default"),"@router/cost");
  assert.equal(c.defaultModelChoice(choices,"composer-2.5"),"composer-2.5");assert.equal(c.defaultModelChoice(choices,"claude-opus"),"claude-opus");assert.equal(c.defaultModelChoice(choices,"retired-model"),"");
});
test("catalog without explicit optimize_for has no economic routing label; ordinary personal models remain available",()=>{
  const catalog=[{id:"auto-smart",displayName:"Auto",parameters:[]},{id:"auto",displayName:"Auto"},{id:"default",displayName:"Auto"},{id:"composer-2.5",displayName:"Composer 2.5"}];
  assert.deepEqual(c.safeModels(catalog).map(m=>m.id),["auto","composer-2.5"]);assert.throws(()=>c.chooseModel(catalog,"@router/cost"));assert.deepEqual(c.chooseModel(catalog,"auto"),{id:"auto"});
  assert.equal(c.defaultModelChoice(c.safeModels(catalog)),"composer-2.5");
});
test("malformed and duplicate catalog entries do not create selectable router ids",()=>{
  assert.deepEqual(c.safeModels(null),[]);const catalog=[{id:"@router/cost",displayName:"Not a router"},{id:"auto-smart",parameters:[{id:"optimize_for",values:null}]},{id:"a",displayName:"A"},{id:"a",displayName:"duplicate"},{id:"",displayName:"empty"}];
  assert.deepEqual(c.safeModels(catalog),[{id:"a",name:"A"}]);assert.throws(()=>c.chooseModel(catalog,"@router/cost"));
});
