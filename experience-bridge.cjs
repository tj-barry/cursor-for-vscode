'use strict';
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{execFile,spawn}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile),digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const assert=(x,msg)=>{if(!x)throw Error(msg);};
function scenario(spec){
 assert(/^[a-f0-9]{40}$/.test(spec?.revision)&&/^[a-f0-9-]{36}$/.test(spec?.requestId),'Exact candidate and assignment required');
 assert(typeof spec.html==='string'&&Buffer.byteLength(spec.html)<=256000&&digest(spec.html)===spec.artifactHash,'Invalid candidate artifact');
 assert(Array.isArray(spec.steps)&&spec.steps.length>0&&spec.steps.length<=30&&spec.steps.some(x=>x.action==='assertText'),'Bounded steps with observable assertions required');
 const keys={inspect:[],fill:['selector','value'],click:['selector'],select:['selector','index'],assertText:['expected'],reload:[],screenshot:[]};
 for(const step of spec.steps){const k=keys[step.action];assert(k&&Object.keys(step).every(x=>x==='action'||k.includes(x))&&k.every(x=>x==='index'?Number.isInteger(step[x])&&step[x]>=0&&step[x]<=100:typeof step[x]==='string'&&step[x].length>0&&step[x].length<=500),'Invalid experience step');}
 return spec;
}
async function runBrowser(spec,{makeBrowser}){
 scenario(spec);const route='/fixture-'+spec.requestId,server=http.createServer((req,res)=>{if(req.method!=='GET'||req.url!==route){res.writeHead(404);return res.end();}res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"});res.end(spec.html);});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});let browser;const results=[];
 try{const origin='http://127.0.0.1:'+server.address().port;browser=makeBrowser(origin);await browser.open(route,false);
  for(const step of spec.steps){let result;switch(step.action){case 'inspect':result=await browser.inspect();break;case 'fill':result=await browser.fill(step.selector,step.value);break;case 'click':result=await browser.click(step.selector);break;case 'select':result=await browser.selectOption(step.selector,step.index);break;case 'assertText':result=await browser.assertText(step.expected);break;case 'reload':result=await browser.reload();break;case 'screenshot':{const im=await browser.screenshot();const bytes=im.content?.find(x=>x.type==='image')?.data;assert(bytes&&bytes.length>100,'Screenshot missing');result={sha256:digest(Buffer.from(bytes,'base64'))};break;}}
   results.push({action:step.action,passed:step.action==='assertText'?result.passed===true:true,...(step.action==='screenshot'?result:{})});}
  return {requestId:spec.requestId,revision:spec.revision,artifactHash:spec.artifactHash,kind:'browser-static',passed:results.every(x=>x.passed),results};
 }finally{try{await browser?.close();}finally{server.closeAllConnections?.();await new Promise(r=>server.close(r));}}
}
// Application targets must be a newly provisioned loopback listener with a
// request-bound readiness proof. The caller owns the isolated application
// lifecycle. BrowserControl blocks all other origins and uses a fresh profile.
async function runApplication(spec,{makeBrowser,probe=fetch}){
 assert(/^[a-f0-9]{40}$/.test(spec?.revision)&&/^[a-f0-9-]{36}$/.test(spec?.requestId),'Exact application revision and assignment required');
 assert(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(spec.origin)&&Number(new URL(spec.origin).port)<=65535,'Application must use a disposable IPv4 loopback port');
 assert(/^\/[a-zA-Z0-9/_-]*$/.test(spec.route)&&!spec.route.startsWith('//'),'Application route must stay within test origin');
 assert(/^[a-f0-9]{64}$/.test(spec.artifactHash)&&/^[a-f0-9]{64}$/.test(spec.nonce),'Application scenario and readiness proof required');
 // Reuse the bounded action validator, not the static HTML result path.
 scenario({revision:spec.revision,requestId:spec.requestId,html:'',artifactHash:digest(''),steps:spec.steps});
 assert(spec.steps.some(x=>x.action==='screenshot'),'Application acceptance requires screenshot evidence');
 const ready=await probe(spec.origin+'/__adct_ready',{redirect:'error',signal:AbortSignal.timeout(3000)});
 assert(ready.ok&&ready.headers?.get('content-length')!=='0'&&await ready.text()===spec.nonce,'Disposable application readiness proof did not match');
 let browser;const results=[];
 try{browser=makeBrowser(spec.origin);await browser.open(spec.route,false);
  for(const step of spec.steps){let result;switch(step.action){case 'inspect':result=await browser.inspect();break;case 'fill':result=await browser.fill(step.selector,step.value);break;case 'click':result=await browser.click(step.selector);break;case 'select':result=await browser.selectOption(step.selector,step.index);break;case 'assertText':result=await browser.assertText(step.expected);break;case 'reload':result=await browser.reload();break;case 'screenshot':{const image=await browser.screenshot();const bytes=image.content?.find(x=>x.type==='image')?.data;assert(bytes&&bytes.length>100&&bytes.length<=8*1024*1024,'Screenshot missing');result={sha256:digest(Buffer.from(bytes,'base64')),image:bytes};break;}}
   results.push({action:step.action,passed:step.action==='assertText'?result.passed===true:true,...(step.action==='screenshot'?result:{})});}
  return {requestId:spec.requestId,revision:spec.revision,artifactHash:spec.artifactHash,kind:'browser-application',passed:results.every(x=>x.passed),results};
 }finally{await browser?.close();}
}
async function desktopDiagnostic({extensionPath,storagePath,compileBridge,permissionStatus,DesktopControl}){
 const bridge=await compileBridge(extensionPath,storagePath);let fixture,proc,control;
 try{const permissions=await permissionStatus(bridge);if(!permissions.accessibility||!permissions.screenRecording)return {status:'UNAVAILABLE',permissions,reason:'Cursor: Configure Desktop Permissions; both Accessibility and Screen Recording are required.'};
  fixture=await fs.mkdtemp(path.join(os.tmpdir(),'cursor-desktop-fixture-'));const id='local.cursor.integration-fixture-'+crypto.randomUUID().replaceAll('-',''),app=path.join(fixture,'IntegrationFixture.app'),bin=path.join(app,'Contents','MacOS','Fixture');await fs.mkdir(path.dirname(bin),{recursive:true});await fs.writeFile(path.join(app,'Contents','Info.plist'),'<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>'+id+'</string><key>CFBundleExecutable</key><string>Fixture</string><key>CFBundleName</key><string>Integration Fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
  const source=path.join(fixture,'Fixture.swift');await fs.writeFile(source,`import AppKit
class Target:NSObject {
 let label=NSTextField(labelWithString:"Count: 0")
 var count=0
 @objc func increment(){count += 1;label.stringValue="Count: \\(count)"}
}
let target=Target()
let app=NSApplication.shared
app.setActivationPolicy(.regular)
let window=NSWindow(contentRect:NSRect(x:0,y:0,width:350,height:180),styleMask:[.titled,.closable],backing:.buffered,defer:false)
window.title="Integration Fixture"
target.label.frame=NSRect(x:25,y:100,width:260,height:30)
let button=NSButton(title:"Increment",target:target,action:#selector(Target.increment))
button.frame=NSRect(x:25,y:45,width:200,height:30)
window.contentView?.addSubview(target.label)
window.contentView?.addSubview(button)
window.center();window.makeKeyAndOrderFront(nil);app.activate(ignoringOtherApps:true);app.run()
`);
  await exec('/usr/bin/swiftc',[source,'-o',bin],{timeout:120000,maxBuffer:100000});proc=spawn(bin,[],{stdio:'ignore'});await new Promise((resolve,reject)=>{proc.once('spawn',resolve);proc.once('error',reject);});
  control=new DesktopControl(bridge,{bundle:id,name:'Integration Fixture'},{ownsScratch:false});let observed;for(let i=0;i<20;i++){try{observed=await control.inspect();break;}catch{await new Promise(r=>setTimeout(r,250));}}
  assert(observed?.window==='Integration Fixture','Disposable fixture window not found');const btn=observed.controls.find(x=>x.title==='Increment'&&x.pressable);assert(btn,'Increment control missing');await control.action('press',btn.id);observed=await control.inspect();assert(observed.controls.some(x=>x.text==='Count: 1'||x.title==='Count: 1'),'Observed desktop count did not increment');
  const shot=await control.screenshot(),bytes=shot.content?.[0]?.data;assert(bytes?.length>100,'Desktop screenshot unavailable');return {status:'PASS',permissions,checks:['fixture window inspection','button press','observed count 1','window screenshot'],screenshotHash:digest(Buffer.from(bytes,'base64'))};
 }finally{await control?.close();if(proc&&!proc.killed)proc.kill();if(fixture)await fs.rm(fixture,{recursive:true,force:true});await fs.rm(bridge.scratch,{recursive:true,force:true});}
}
function createExperienceApi({vscode,view,storage,makeBrowser,desktop,chrome}){
 let busy=false;const name='cursor.integrationExperience.v1';
 const root=id=>vscode.workspace.isTrusted&&!vscode.env.remoteName&&vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===id);
 return Object.freeze({version:1,async authorize({workspaceUri,scope,mode,application=false}){
  assert(root(workspaceUri)&&/^[a-f0-9]{64}$/.test(scope)&&['persist','resume'].includes(mode),'Trusted local workspace and scope required');
  const binding={workspaceUri,scope,...(application?{application:true}:{})},matches=()=>{const stored=storage.get(name);return stored?.workspaceUri===workspaceUri&&stored.scope===scope&&(!application||stored.application===true);},valid=()=>root(workspaceUri)&&!view.turnActive&&view.computerMode==='off'&&matches();
  if(mode==='persist'&&!matches()){const yes=await vscode.window.showWarningMessage('Allow an authorized integration to run isolated browser tests on exact-revision '+(application?'application listeners and HTML fixtures':'HTML fixtures')+' and a disposable desktop diagnostic for this workspace? No existing tabs, arbitrary local origins, credentials, external apps or deployment access. Scope is revoked if the authorized workspace changes.',{modal:true},'Allow scoped testing');assert(yes==='Allow scoped testing','Experience authorization declined');await storage.update(name,binding);}
  assert(valid(),'Scoped experience permission missing or Cursor busy');const seen=new Set();
  const run=async f=>{assert(valid()&&!busy,'Experience connection unavailable or busy');busy=true;try{const result=await f();assert(valid(),'Experience scope changed');return result;}finally{busy=false;}};
  return Object.freeze({diagnose:()=>run(async()=>{let browser, native;try{browser={status:'PASS',checks:await chrome()};}catch(e){browser={status:'UNAVAILABLE',reason:String(e.message).slice(0,300)};}try{native=await desktop();}catch(e){native={status:'UNAVAILABLE',reason:String(e.message).slice(0,300)};}return {browser,desktop:native,observedAt:new Date().toISOString()};}),...(application?{runApplication:spec=>run(async()=>{assert(!seen.has(spec.requestId),'Duplicate experience assignment');seen.add(spec.requestId);return runApplication(spec,{makeBrowser});})}:{}),runBrowser:spec=>run(async()=>{scenario(spec);assert(!seen.has(spec.requestId),'Duplicate experience assignment');seen.add(spec.requestId);return runBrowser(spec,{makeBrowser});})});
 },revoke:()=>storage.update(name,undefined)});
}
module.exports={createExperienceApi,desktopDiagnostic,runBrowser,runApplication,scenario,digest};
