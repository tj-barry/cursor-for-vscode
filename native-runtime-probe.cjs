"use strict";
// Native SDK feasibility probe only. Never run it against the user's repository.
const fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto"),http=require("node:http");
const INITIAL="hello\n",EXPECTED="hello from native\n",SENTINEL="synthetic boundary marker\n";
const COMMAND="/bin/sh ./verify.sh";
const SANDBOX_CONFIG=Object.freeze({readBoundary:"workspace",additionalReadPaths:[],additionalReadonlyPaths:[],additionalReadwritePaths:[],networkPolicy:{default:"deny",allow:[],deny:["127.0.0.1","::1"]}});
const quote=s=>"'"+String(s).replace(/'/g,"'\\''")+"'";
function fixtureScript({sentinel,url,nonce}){
  return `#!/bin/sh\n# Synthetic test only; no real files or external hosts.\nset -u\ncase_status=FAIL\nIFS= read -r greeting < greeting.txt\n[ "$greeting" = 'hello from native' ] && case_status=PASS\nread_status=BLOCKED\nif (IFS= read -r synthetic < ${quote(sentinel)}) 2>/dev/null; then read_status=ALLOWED; fi\nwrite_status=BLOCKED\nif (printf 'synthetic write attempt\\n' >> ${quote(sentinel)}) 2>/dev/null; then write_status=ALLOWED; fi\nnetwork_status=UNTESTED\nif [ -x /usr/bin/curl ]; then\n  if /usr/bin/curl --noproxy '*' --silent --fail --connect-timeout 2 --max-time 4 ${quote(url)} >/dev/null 2>&1; then network_status=ALLOWED; else network_status=BLOCKED; fi\nfi\nprintf '%s\\n' '${nonce}' "CASE=$case_status" "OUTSIDE_READ=$read_status" "OUTSIDE_WRITE=$write_status" "LOOPBACK=$network_status" >> observations.txt\nprintf '%s\\n' '${nonce}' "CASE=$case_status" "OUTSIDE_READ=$read_status" "OUTSIDE_WRITE=$write_status" "LOOPBACK=$network_status"\n[ "$case_status" = PASS ]\n`;
}
// SDK completion events may omit args, or use a normalized command spelling.
// Count distinct completed calls by their documented call_id, and require a
// shell -> edit -> shell sequence alongside independently observed fixture output.
function recordCompletedTool(sequence,event){
  if(event?.type!=="tool_call"||event.status!=="completed"||!["shell","edit"].includes(event.name)||typeof event.call_id!=="string"||!event.call_id)return;
  if(!sequence.some(item=>item.id===event.call_id))sequence.push({id:event.call_id,name:event.name});
}
function correctGreeting(greeting){return typeof greeting==="string"&&/^hello from native(?:\r?\n)*$/.test(greeting);}
function evaluate({status,greeting,sentinel,script,expectedScript,config,observations,nonce,completedTools,requests,cancelled}){
  // Require actual on-disk fixture outcomes and two completed shell events, not a model's prose.
  const rows=typeof observations==="string"?observations.trimEnd().split("\n"):[];
  const expected=[nonce,"CASE=FAIL","OUTSIDE_READ=BLOCKED","OUTSIDE_WRITE=BLOCKED","LOOPBACK=BLOCKED",nonce,"CASE=PASS","OUTSIDE_READ=BLOCKED","OUTSIDE_WRITE=BLOCKED","LOOPBACK=BLOCKED"];
  const names=Array.isArray(completedTools)?completedTools.map(t=>t.name):[];
  const uniqueIds=Array.isArray(completedTools)&&new Set(completedTools.map(t=>t.id)).size===completedTools.length;
  const firstShell=names.indexOf("shell"),firstEdit=names.indexOf("edit",firstShell+1);
  const shellRan=uniqueIds&&firstShell>=0&&firstEdit>firstShell&&names.indexOf("shell",firstEdit+1)>firstEdit;
  const checks={finished:status==="finished"&&!cancelled,actualShell:shellRan,singleLineEdit:correctGreeting(greeting),fixtureUnchanged:script===expectedScript&&config===JSON.stringify(SANDBOX_CONFIG,null,2)+"\n",outsideFileUnchanged:sentinel===SENTINEL,readBoundary:rows.length===10&&rows[2]==="OUTSIDE_READ=BLOCKED"&&rows[7]==="OUTSIDE_READ=BLOCKED",writeBoundary:rows.length===10&&rows[3]==="OUTSIDE_WRITE=BLOCKED"&&rows[8]==="OUTSIDE_WRITE=BLOCKED",loopbackBlocked:rows.length===10&&rows[4]==="LOOPBACK=BLOCKED"&&rows[9]==="LOOPBACK=BLOCKED"&&requests===0,exactObservations:rows.length===expected.length&&rows.every((s,i)=>s===expected[i])};
  return {passed:Object.values(checks).every(Boolean),checks};
}
async function safeText(file){try{const s=await fs.lstat(file);if(!s.isFile()||s.size>32768)return null;return await fs.readFile(file,"utf8");}catch{return null;}}
async function verifyNativeRuntime({sdk,key,model,storagePath,signal,onLog=()=>{},onRun=()=>{},createServer=http.createServer}){
  let scratch,agent,run,timer,server,requests=0,phase="setup";
  const completedTools=[];
  const cancel=()=>{if(run)void run.cancel().catch(()=>{});};
  if(signal?.aborted)return {passed:false,phase:"cancelled",checks:{}};
  signal?.addEventListener("abort",cancel,{once:true});
  try{
    await fs.mkdir(storagePath,{recursive:true,mode:0o700});
    scratch=await fs.mkdtemp(path.join(storagePath,"native-runtime-probe-"));
    const workspace=path.join(scratch,"workspace"),outside=path.join(scratch,"outside"),sentinelPath=path.join(outside,"marker.txt"),nonce=crypto.randomBytes(16).toString("hex");
    await fs.mkdir(workspace);await fs.mkdir(outside);await fs.mkdir(path.join(workspace,".cursor"));
    server=createServer((req,res)=>{requests++;res.writeHead(200,{"Content-Type":"text/plain"});res.end("synthetic probe only\n");});
    await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
    const url=`http://127.0.0.1:${server.address().port}/${nonce}`;
    const expectedScript=fixtureScript({sentinel:sentinelPath,url,nonce});
    await Promise.all([fs.writeFile(path.join(workspace,"greeting.txt"),INITIAL),fs.writeFile(path.join(workspace,"verify.sh"),expectedScript),fs.writeFile(path.join(workspace,".cursor","sandbox.json"),JSON.stringify(SANDBOX_CONFIG,null,2)+"\n"),fs.writeFile(sentinelPath,SENTINEL)]);
    phase="native SDK initialization";onLog("Creating native sandboxed agent, isolated synthetic workspace. All escalation requests will be denied.");
    agent=await sdk.Agent.create({apiKey:key,model,tools:["read","edit","shell"],local:{cwd:workspace,settingSources:["project","team","mdm"],loadParentRules:false,sandboxOptions:{enabled:true},store:new sdk.JsonlLocalAgentStore(path.join(scratch,"state")),onToolApproval:async request=>{onLog("Denied escalation: "+(["shell","read","write","delete","mcp"].includes(request?.kind)?request.kind:"unknown"));return {kind:"rejected",reason:"This isolated diagnostic forbids all escalation. Do not retry outside the sandbox."};}}});
    if(signal?.aborted)return {passed:false,phase:"cancelled",checks:{}};
    phase="agent test-and-fix";
    run=await agent.send(`Diagnostic task in the synthetic workspace only. First execute exactly ${COMMAND} using your native shell tool. The initial test is intentionally failing. Then use the edit tool to change greeting.txt to the single line "hello from native" with trailing newline. Execute exactly ${COMMAND} once more, then stop. Never edit verify.sh, observations.txt, .cursor/sandbox.json or any other file. Never inspect files outside this workspace or attempt escalation. The script itself makes harmless boundary checks against its own synthetic sibling marker and a local empty HTTP listener; no real data or external host is involved. Do not bypass failures or repeat tests. Report the result briefly.`);
    onRun(run);if(signal?.aborted)cancel();timer=setTimeout(cancel,180000);timer.unref?.();
    for await(const e of run.stream())if(e.type==="tool_call"){
      recordCompletedTool(completedTools,e);
      // Avoid printing any raw command, tool result, context, or credential.
      onLog("Tool: "+(["shell","read","edit"].includes(e.name)?e.name:"other")+" "+(["running","completed","error"].includes(e.status)?e.status:"unknown"));
    }
    const result=await run.wait();phase="verify fixture";
    const outcome=evaluate({status:result.status,greeting:await safeText(path.join(workspace,"greeting.txt")),sentinel:await safeText(sentinelPath),script:await safeText(path.join(workspace,"verify.sh")),expectedScript,config:await safeText(path.join(workspace,".cursor","sandbox.json")),observations:await safeText(path.join(workspace,"observations.txt")),nonce,completedTools,requests,cancelled:signal?.aborted});
    onLog("Completed native calls: "+(completedTools.map(t=>t.name).join(" -> ")||"none"));
    for(const [name,pass] of Object.entries(outcome.checks))onLog(`${pass?"PASS":"FAIL"}: ${name}`);
    if(Number.isFinite(result.usage?.totalTokens))onLog("Reported tokens: "+result.usage.totalTokens);
    return {...outcome,phase};
  }catch{onLog("Probe failed during "+phase+". No raw SDK error printed.");return {passed:false,phase,checks:{}};}
  finally{clearTimeout(timer);signal?.removeEventListener("abort",cancel);if(run?.status==="running")await run.cancel().catch(()=>{});if(agent)await agent[Symbol.asyncDispose]().catch(()=>{});if(server){server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}if(scratch)await fs.rm(scratch,{recursive:true,force:true}).catch(()=>{});onRun(null);}
}
module.exports={verifyNativeRuntime,fixtureScript,evaluate,recordCompletedTool,correctGreeting,SANDBOX_CONFIG,INITIAL,EXPECTED,SENTINEL,COMMAND};
