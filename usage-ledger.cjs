"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const monthKey=(date=new Date())=>date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0");
const tokenCount=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const cents=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n:null;
function billingSnapshot(result){
  const chargedCents=cents(result?.cost?.chargedCents);
  return chargedCents===null?null:{chargedCents};
}
// Local-agent billing availability varies by account and may lag a completed run.
async function reportedBilling(agent,timeoutMs=2000){
  if(typeof agent?.getUsage!=="function")return null;
  let timer;try{return await Promise.race([Promise.resolve().then(()=>agent.getUsage()).then(billingSnapshot,()=>null),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs);})]);}
  catch{return null;}finally{clearTimeout(timer);}
}
function normalize(record){
  if(!record||!UUID.test(record.id??"")||!UUID.test(record.sessionId??"")||!Number.isSafeInteger(record.at)||!Number.isSafeInteger(record.sessionAt)||record.sessionAt>record.at)return null;
  return{ id:record.id,sessionId:record.sessionId,at:record.at,sessionAt:record.sessionAt,tokens:tokenCount(record.tokens),cacheReadTokens:tokenCount(record.cacheReadTokens),chargedCents:cents(record.chargedCents) };
}
function summarize(records,month=monthKey()){
  const runs=new Map(),sessions=new Map();
  for(const raw of records){const r=normalize(raw);if(!r||monthKey(new Date(r.at))!==month)continue;
    runs.set(r.id,r);
  }
  let tokens=0,missing=0,cacheReadTokens=0,cacheReports=0;
  for(const r of runs.values()){
    if(r.tokens===null)missing++;else tokens+=r.tokens;
    if(r.cacheReadTokens!==null){cacheReadTokens+=r.cacheReadTokens;cacheReports++;}
    const prev=sessions.get(r.sessionId);
    if(!prev||r.at>=prev.at)sessions.set(r.sessionId,r);
  }
  let chargedCents=0,known=0;
  for(const r of sessions.values()){
    // An agent's billed cost is cumulative; never add successive snapshots of
    // one conversation. Exclude sessions crossing a month boundary rather than
    // mixing earlier-month charges into a current-month total.
    if(monthKey(new Date(r.sessionAt))===month&&r.chargedCents!==null){chargedCents+=r.chargedCents;known++;}
  }
  return{month,turns:runs.size,tokens,missing,...(cacheReports?{cacheReadTokens,cacheReports}:{}),chargedCents:known?chargedCents:null,unreportedSessions:sessions.size-known};
}
function directory(storage,profileId,month){
  if(!UUID.test(profileId??"")||!/^\d{4}-\d{2}$/.test(month))throw Error("Invalid usage ledger scope");
  return path.join(storage,"usage-v1",profileId,month);
}
async function recordUsage(storage,profileId,raw){
  const record=normalize(raw);if(!record)throw Error("Invalid usage record");
  const dir=directory(storage,profileId,monthKey(new Date(record.at)));await fs.mkdir(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,record.id+".json"),tmp=path.join(dir,"."+crypto.randomUUID()+".tmp");
  // One atomic record per unique turn, separate across windows and accounts.
  try{await fs.writeFile(tmp,JSON.stringify(record),{flag:"wx",mode:0o600});await fs.rename(tmp,file);}
  finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
}
async function readUsage(storage,profileId,month=monthKey()){
  const dir=directory(storage,profileId,month);let files;
  try{files=await fs.readdir(dir);}catch(e){if(e.code==="ENOENT")return summarize([],month);throw e;}
  const records=[];let unreadable=0;
  const names=files.filter(f=>UUID.test(f.replace(/\.json$/,""))&&f.endsWith(".json"));
  for(let i=0;i<names.length;i+=64){
    const batch=await Promise.all(names.slice(i,i+64).map(async name=>{try{const r=normalize(JSON.parse(await fs.readFile(path.join(dir,name),"utf8")));if(!r||r.id+".json"!==name)throw Error("Invalid usage record");return r;}catch{unreadable++;return null;}}));
    records.push(...batch);
  }
  return{...summarize(records,month),unreadable};
}
module.exports={monthKey,tokenCount,billingSnapshot,reportedBilling,summarize,recordUsage,readUsage};
