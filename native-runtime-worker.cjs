"use strict";
// Separate native SDK process: credentials arrive over IPC, never shell environment.
const path=require("node:path");
const {reportedBilling}=require("./usage-ledger.cjs");
const {agentOptions,validateNativeWorkspace}=require("./native-workspace.cjs");
let agent=null,run=null,starting=false,cancelled=false,closing=false,activeId=null;
const emit=(message)=>{if(process.connected)try{process.send(message);}catch{}};
function eventForHost(e){
  if(e.type==="thinking")return{type:"thinking"}; // Activity only, never forward reasoning text.
  if(e.type==="status")return{type:"status",status:String(e.status).slice(0,30)};
  if(e.type==="assistant")return{type:"assistant",message:{content:(e.message?.content??[]).filter(b=>b.type==="text"&&typeof b.text==="string").map(b=>({type:"text",text:b.text.slice(0,65536)}))}};
  if(e.type==="tool_call")return{type:"tool_call",name:["shell","edit","read","grep","glob","ls"].includes(e.name)?e.name:"other",status:["running","completed","error"].includes(e.status)?e.status:"unknown",call_id:typeof e.call_id==="string"?e.call_id.slice(0,128):""};
  return null;
}
async function close(){if(closing)return;closing=true;cancelled=true;try{await run?.cancel();}catch{}try{await agent?.[Symbol.asyncDispose]();}catch{}if(process.connected)process.disconnect();process.exit(0);}
process.on("disconnect",()=>void close());
process.on("message",async m=>{
  if(!m||typeof m.type!=="string"||closing)return;
  if(m.type==="close"){void close();return;}
  if(m.type==="cancel"&&m.id===activeId){cancelled=true;try{await run?.cancel();}catch{}return;}
  if(m.type==="init"&&!agent&&!starting){starting=true;try{
    const {cwd}=await validateNativeWorkspace(m.cwd);const sdk=require("./sdk-loader.cjs").loadSDK(m.sdkStorage);
    agent=await sdk.Agent.create(agentOptions({key:m.key,model:m.model,cwd,store:new sdk.JsonlLocalAgentStore(path.join(m.scratch,"state")),onDenied:kind=>emit({type:"event",id:activeId,event:{type:"native_denied",kind}})}));
    emit({type:"ready"});
  }catch{emit({type:"initError"});}finally{starting=false;}return;}
  if(m.type!=="send"||!agent||starting||run||typeof m.id!=="string"||typeof m.prompt!=="string")return;
  starting=true;activeId=m.id;cancelled=false;
  try{
    // Policy is checked in the host before every turn and again in the worker.
    await validateNativeWorkspace(m.cwd);
    run=await agent.send(m.prompt,m.model?{model:m.model}:undefined);if(cancelled)await run.cancel();starting=false;
    for await(const e of run.stream()){const safe=eventForHost(e);if(safe)emit({type:"event",id:m.id,event:safe});}
    const result=await run.wait(),billing=await reportedBilling(agent);emit({type:"result",id:m.id,result:{status:result.status,billing,usage:{totalTokens:Number.isFinite(result.usage?.totalTokens)?result.usage.totalTokens:undefined,cacheReadTokens:Number.isSafeInteger(result.usage?.cacheReadTokens)?result.usage.cacheReadTokens:undefined}}});
  }catch{emit({type:"runError",id:m.id});}finally{run=null;starting=false;activeId=null;}
});
