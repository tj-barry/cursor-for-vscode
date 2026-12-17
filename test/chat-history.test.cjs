"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),h=require("../chat-history.cjs");
test("saved conversations remain scoped to authenticated profile and workspace, preserve replies and omit checkpoints",async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-history-test-"));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const id=crypto.randomUUID(),p=crypto.randomUUID(),a=h.scope(p,"file:///repo/a"),b=h.scope(p,"file:///repo/b"),c=h.scope(crypto.randomUUID(),"file:///repo/a");
 await h.save(dir,a,id,[{role:"user",text:"Explain this project"},{role:"assistant",id:crypto.randomUUID(),done:true,text:"A module.",tokens:123},{role:"changes",id:"checkpoint"},{role:"assistant",text:"pending",done:false}]);
 assert.equal((await h.list(dir,a)).length,1);assert.equal((await h.list(dir,b)).length,0);assert.equal((await h.list(dir,c)).length,0);const saved=await h.load(dir,a,id);assert.equal(saved.messages.length,2);assert.equal(saved.messages[1].tokens,123);assert.match(h.recent(saved.messages),/A module/);await h.remove(dir,a,id);assert.equal((await h.list(dir,a)).length,0);
});
test("restored context bounded; invalid scopes and empty history rejected",async()=>{assert.equal(h.scope("invalid","file:///repo"),null);assert.ok(h.recent(Array.from({length:15},(_,i)=>({role:"user",text:"x".repeat(4000)+i}))).length<=6000);await assert.rejects(h.list("/tmp","../invalid"));});
