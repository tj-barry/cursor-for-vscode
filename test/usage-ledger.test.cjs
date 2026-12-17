"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {monthKey,tokenCount,billingSnapshot,reportedBilling,summarize,recordUsage,readUsage}=require("../usage-ledger.cjs");
const uuid=()=>crypto.randomUUID(),at=new Date(2026,11,17,12).getTime(),month=monthKey(new Date(at));
const base=(overrides={})=>({id:uuid(),sessionId:uuid(),at,sessionAt:at-1,tokens:100,chargedCents:3,...overrides});
test("usage totals deduplicate turns and cumulative agent cost snapshots; separate sessions add",()=>{
  const a=base(),b=base({sessionId:a.sessionId,at:at+1,tokens:200,chargedCents:8}),c=base({tokens:30,chargedCents:0});
  assert.deepEqual(summarize([a,b,b,c],month),{month,turns:3,tokens:330,missing:0,chargedCents:8,unreportedSessions:0});
});
test("unknown cost and tokens do not become zero; earlier month conversations excluded from reported charges",()=>{
  const a=base({tokens:null,chargedCents:null}),b=base({sessionAt:new Date(2026,10,20).getTime(),tokens:50,chargedCents:90});
  assert.deepEqual(summarize([a,b],month),{month,turns:2,tokens:50,missing:1,chargedCents:null,unreportedSessions:2});
  assert.equal(summarize([base({chargedCents:0})],month).chargedCents,0);
  assert.equal(tokenCount(-1),null);assert.equal(tokenCount(0),0);assert.equal(tokenCount("300"),null);
});
test("provider billing is optional, bounded, and never inferred from raw token pricing",async()=>{
  assert.deepEqual(billingSnapshot({cost:{chargedCents:0,rawCostCents:7}}),{chargedCents:0});
  assert.equal(billingSnapshot({cost:{rawCostCents:7}}),null);
  assert.equal(await reportedBilling({getUsage:async()=>{throw Error("feature unavailable");}}),null);
  assert.equal(await reportedBilling({getUsage:()=>new Promise(()=>{})},10),null);
  assert.deepEqual(await reportedBilling({getUsage:async()=>({cost:{chargedCents:1.75}})}),{chargedCents:1.75});
});
test("ledger survives reread and separates accounts, months and concurrent records",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-usage-test-"));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const p=uuid(),q=uuid(),a=base(),b=base({tokens:200}),other=base({tokens:400}),last=base({at:new Date(2026,10,21).getTime(),sessionAt:new Date(2026,10,20).getTime()});
  await Promise.all([recordUsage(dir,p,a),recordUsage(dir,p,b),recordUsage(dir,q,other),recordUsage(dir,p,last)]);
  await recordUsage(dir,p,a);
  assert.equal((await readUsage(dir,p,month)).tokens,300);assert.equal((await readUsage(dir,p,month)).turns,2);
  assert.equal((await readUsage(dir,q,month)).tokens,400);assert.equal((await readUsage(dir,p,"2026-11")).tokens,100);
  assert.equal((await readUsage(dir,uuid(),month)).turns,0);await assert.rejects(readUsage(dir,"../escape",month));
  await fs.writeFile(path.join(dir,"usage-v1",p,month,uuid()+".json"),"{bad");
  assert.equal((await readUsage(dir,p,month)).unreadable,1);
});
