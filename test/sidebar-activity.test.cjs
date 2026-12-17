"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
// Exercise the real webview message listener with a minimal DOM and controllable clock.
test("sidebar pins spinner state, phase, elapsed time and stop controls until completion",()=>{
  const nodes=new Map(),events=new Map(),timers=new Map(),posts=[];let now=1000,timerId=0;
  const make=()=>({textContent:"",hidden:false,disabled:false,dataset:{},style:{},scrollHeight:0,scrollTop:0,clientHeight:0,classList:{toggle(){},remove(){}},replaceChildren(){},append(){},querySelectorAll(){return[];},addEventListener(){},setAttribute(){}});
  const document={getElementById(id){if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);},createElement:make,addEventListener(){}};
  const context=vm.createContext({document,window:{addEventListener:(type,cb)=>events.set(type,cb)},acquireVsCodeApi:()=>({postMessage:m=>posts.push(m)}),Date:{now:()=>now},setInterval:cb=>{const id=++timerId;timers.set(id,cb);return id;},clearInterval:id=>timers.delete(id),setTimeout(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../media/sidebar.js"),"utf8"),context);
  const node=id=>document.getElementById(id),base={type:"state",profiles:[{id:"a",label:"Enterprise"}],active:"a",models:[{id:"m",name:"Auto · Balance"}],modelId:"m",mode:"auto",status:"Working",workspace:"demo",editor:"greet.ts",messages:[],busy:true,canCancel:true};
  const send=(activity,overrides={})=>events.get("message")({data:{...base,activity,...overrides}});
  const ongoing={state:"running",startedAt:1000,endedAt:null,cancellable:true,phase:"Thinking",completed:0,errors:0};
  send(ongoing);assert.equal(node("runActivity").hidden,false);assert.equal(node("activityLabel").textContent,"Working");assert.equal(node("activityPhase").textContent,"Thinking");assert.equal(node("status").hidden,true);assert.equal(node("send").hidden,true);assert.equal(node("cancel").disabled,false);assert.equal(timers.size,1);
  now=66000;for(const tick of timers.values())tick();assert.equal(node("activityTime").textContent,"1:05");
  send({...ongoing,phase:"Running terminal command",completed:3});assert.equal(node("activityPhase").textContent,"Running terminal command");assert.equal(node("activityCount").textContent,"3 tool calls completed");assert.equal(timers.size,1);
  send({...ongoing,cancellable:false,phase:"Reviewing workspace changes"},{canCancel:false});assert.equal(node("activityLabel").textContent,"Finishing");assert.equal(node("cancel").disabled,true);
  send({...ongoing,state:"completed",endedAt:66000,cancellable:false,phase:""},{busy:false,canCancel:false,status:"Ready"});assert.equal(node("activityLabel").textContent,"Completed");assert.equal(node("activityTime").textContent,"1:05");assert.equal(timers.size,0);assert.equal(node("activityDetail").hidden,true);assert.equal(node("send").hidden,false);assert.equal(node("cancel").hidden,true);assert.equal(node("status").hidden,false);
  send({...ongoing,state:"stopping",phase:"Waiting for cancellation"},{canCancel:false});assert.equal(node("activityLabel").textContent,"Stopping");assert.equal(node("cancel").textContent,"Stopping…");send({...ongoing,state:"stopped",endedAt:66000,cancellable:false},{busy:false,canCancel:false});assert.equal(node("activityLabel").textContent,"Stopped");
  send({...ongoing,state:"failed",endedAt:66000,cancellable:false},{busy:false,canCancel:false});assert.equal(node("activityLabel").textContent,"Failed");send(null,{busy:false,canCancel:false});assert.equal(node("runActivity").hidden,true);assert.equal(posts[0].type,"ready");
});

test("usage menu renders scoped usage and opens authoritative plan balance without credentials",()=>{
  const nodes=new Map(),events=new Map(),posts=[];
  const make=()=>({textContent:"",hidden:false,disabled:false,dataset:{},style:{},scrollHeight:0,scrollTop:0,clientHeight:0,classList:{toggle(){},remove(){}},replaceChildren(){},append(){},querySelectorAll(){return[];},addEventListener(){},setAttribute(){}});
  const document={getElementById(id){if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);},createElement:make,addEventListener(){}};
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../media/sidebar.js"),"utf8"),vm.createContext({document,window:{addEventListener:(type,cb)=>events.set(type,cb)},acquireVsCodeApi:()=>({postMessage:m=>posts.push(m)}),setTimeout(){}}));
  const node=id=>document.getElementById(id),base={type:"state",profiles:[{id:"a",label:"Personal"},{id:"b",label:"Enterprise"}],active:"a",models:[],mode:"auto",messages:[]};
  const send=overrides=>events.get("message")({data:{...base,...overrides}});
  send({usage:{month:"2026-12",tokens:12345,turns:3,chargedCents:0,missing:0,unreportedSessions:1}});
  assert.equal(node("usageAccount").textContent,"Personal usage");assert.equal(node("usageTokens").textContent,(12345).toLocaleString());assert.equal(node("usageCharges").textContent,"$0.00");assert.match(node("usageNotice").textContent,/unreported/);
  node("usageSpending").onclick();node("usageDashboard").onclick();node("refreshUsage").onclick();
  assert.deepEqual(posts.slice(-3).map(m=>m.type),["usageSpending","usageDashboard","usageRefresh"]);
  send({active:"b",usage:{month:"2026-12",tokens:999,turns:1,chargedCents:null,missing:0,unreportedSessions:1}});
  assert.equal(node("usageAccount").textContent,"Enterprise usage");assert.equal(node("usageTokens").textContent,(999).toLocaleString());assert.equal(node("usageCharges").textContent,"Unavailable");
  send({active:"",usage:null});assert.equal(node("usageTokens").textContent,"Unavailable");assert.equal(node("refreshUsage").disabled,true);
});
