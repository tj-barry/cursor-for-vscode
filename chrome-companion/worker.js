"use strict";
importScripts("page-ops.js");
const ENDPOINT="http://127.0.0.1:49387",ALARM="cursor-companion-poll";
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let polling=false,paired=null,group=null,managed=new Set(),active=null,selected=null,attached=new Set(),logs=new Map(),owned=new Map(),initialized=false;
function originOf(value){try{const u=new URL(value);if(u.username||u.password||!(u.protocol==="https:"||(u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname))))return null;return u.origin;}catch{return null;}}
function displayURL(value){try{const u=new URL(value);return u.origin+u.pathname;}catch{return "";}}
async function init(){if(initialized)return;const s=await chrome.storage.session.get(["group","managed"]);group=Number.isInteger(s.group)?s.group:null;managed=new Set(Array.isArray(s.managed)?s.managed.filter(Number.isInteger):[]);initialized=true;}
async function save(){await chrome.storage.session.set({group,managed:[...managed]});}
async function groupTabs(){await init();if(group===null)return[];try{await chrome.tabGroups.get(group);}catch{group=null;managed.clear();owned.clear();await save();return[];}const tabs=await chrome.tabs.query({groupId:group});const keep=new Set(tabs.filter(t=>managed.has(t.id)).map(t=>t.id));if(keep.size!==managed.size){for(const id of owned.keys())if(!keep.has(id))owned.delete(id);managed=keep;await save();}return tabs.filter(t=>managed.has(t.id));}
async function addTab(tab,owner=null){const list=await groupTabs();let targetGroup=group;if(targetGroup!==null){const g=await chrome.tabGroups.get(targetGroup);if(g.windowId!==tab.windowId){if(!list.length){group=null;targetGroup=null;}else throw Error("Cursor group is in another Chrome window. Add a tab from that window.");}}group=await chrome.tabs.group(targetGroup===null?{tabIds:[tab.id],createProperties:{windowId:tab.windowId}}:{tabIds:[tab.id],groupId:targetGroup});await chrome.tabGroups.update(group,{title:"Cursor",color:"blue",collapsed:false});managed.add(tab.id);if(owner)owned.set(tab.id,owner);else owned.delete(tab.id);await save();return group;}
async function guarded(tabId,{blank=false}={}){if(!active)throw Error("No active Cursor browser scope.");const tab=(await groupTabs()).find(t=>t.id===tabId);if(!tab)throw Error("Tab is not in the Cursor-managed group.");if(!(blank&&(tab.url==="about:blank"||(!tab.url&&tab.pendingUrl==="about:blank")))&&originOf(tab.url)!==active.origin)throw Error("Tab is outside the authorized origin.");return tab;}
async function command(tab,method,args={}){await guarded(tab,{blank:method==="Page.enable"||method==="Runtime.enable"||method==="Log.enable"||method==="Page.navigate"});return chrome.debugger.sendCommand({tabId:tab},method,args);}
function log(tab,type,message,source){const d=logs.get(tab);if(d&&d.entries.length<30)d.entries.push({type,message:String(message||"").slice(0,300),at:new Date().toISOString(),sourceOrigin:originOf(source)});}
async function attach(tab,blank=false){await guarded(tab,{blank});if(attached.has(tab))return;await chrome.debugger.attach({tabId:tab},"1.3");attached.add(tab);logs.set(tab,{startedAt:new Date().toISOString(),entries:[]});try{for(const method of ["Page.enable","Runtime.enable","Log.enable"])await command(tab,method);}catch(e){await detach(tab);throw e;}}
async function detach(tab){if(attached.delete(tab))await chrome.debugger.detach({tabId:tab}).catch(()=>{});logs.delete(tab);}
async function release(){const tabs=[...attached];active=null;selected=null;await Promise.all(tabs.map(detach));}
// A task may close only its own newly created tabs; adopting a tab transfers
// ownership to the user. Never infer ownership from group membership.
async function cleanupOwned(turn=null){let closed=0,preserved=0,failed=0;for(const [id,owner] of [...owned]){if(turn!==null&&owner.turn!==turn)continue;
 const current=await chrome.tabs.get(id).catch(()=>null);if(owned.get(id)!==owner)continue;
 if(!current){owned.delete(id);continue;}
 if(!managed.has(id)||current.groupId!==group||current.pinned||!(current.url==="about:blank"||originOf(current.url)===owner.origin)){owned.delete(id);preserved++;continue;}
 try{await chrome.tabs.remove(id);owned.delete(id);managed.delete(id);closed++;}catch{failed++;}
 }await save();return{closed,preserved,failed};}
async function disconnectCleanup(){await release();return cleanupOwned();}
// tab update events can contain a pre-grouping or pre-navigation snapshot. Never
// revoke ownership using an old event: re-read the exact tab and confirm the
// ownership record still belongs to this task after the asynchronous read.
async function reconcileTabUpdate(id){
 const owner=owned.get(id),scope=active,wasAttached=attached.has(id);if(!owner&&!wasAttached)return;
 const current=await chrome.tabs.get(id).catch(()=>null);if(!current)return;
 const leftGroup=current.groupId!==group||!managed.has(id),url=current.url||current.pendingUrl;
 const outside=origin=>!!url&&url!=="about:blank"&&originOf(url)!==origin;
 if(owner&&owned.get(id)===owner&&(leftGroup||current.pinned||outside(owner.origin)))owned.delete(id);
 if(wasAttached&&active===scope&&attached.has(id)&&(leftGroup||outside(scope?.origin)))await detach(id);
}
chrome.tabs.onUpdated.addListener(id=>{void reconcileTabUpdate(id);});
chrome.tabs.onRemoved.addListener(id=>{void init().then(async()=>{owned.delete(id);if(managed.delete(id))await save();await detach(id);});});
chrome.debugger.onDetach.addListener(source=>{attached.delete(source.tabId);logs.delete(source.tabId);});
chrome.debugger.onEvent.addListener((source,method,p)=>{const tab=source.tabId;if(!attached.has(tab))return;if(method==="Page.frameNavigated"&&!p.frame.parentId){logs.set(tab,{startedAt:new Date().toISOString(),entries:[]});if(p.frame.url!=="about:blank"&&originOf(p.frame.url)!==active?.origin)void detach(tab);}
 if(method==="Runtime.consoleAPICalled"&&p.type==="error")log(tab,"console",p.args.map(a=>typeof a.value==="string"?a.value:a.description||a.type).join(" "),p.stackTrace?.callFrames?.[0]?.url);
 if(method==="Runtime.exceptionThrown")log(tab,"pageerror",p.exceptionDetails.exception?.description||p.exceptionDetails.text,p.exceptionDetails.url);
 if(method==="Log.entryAdded"&&p.entry.level==="error")log(tab,"log",p.entry.text,p.entry.url);
});
async function visibleTab(id){const t=await guarded(id);await chrome.windows.update(t.windowId,{focused:true});await chrome.tabs.update(id,{active:true});selected=id;await attach(id);return t;}
async function runPage(op,args){const id=selected;await guarded(id);await visibleTab(id);const tree=await command(id,"Page.getFrameTree"),world=await command(id,"Page.createIsolatedWorld",{frameId:tree.frameTree.frame.id,worldName:"CursorCompanion"});const expression="("+pageOperation.toString()+")("+JSON.stringify(op)+","+JSON.stringify(args)+","+JSON.stringify(active.origin)+")";const result=await command(id,"Runtime.evaluate",{expression,contextId:world.executionContextId,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description?.split("\n")[0]||"Page operation failed.");return result.result.value;}
async function waitReady(id,previous=null){for(let i=0;i<40;i++){const t=await chrome.tabs.get(id);if(t.status==="complete"&&t.url!=="about:blank"&&(!previous||logs.get(id)!==previous)){await guarded(id);return t;}if(t.url&&t.url!=="about:blank"&&originOf(t.url)!==active?.origin)throw Error("Navigation left the selected origin.");await delay(250);}throw Error("Page load timed out.");}
async function operate(method,a){await init();
 if(method==="list")return (await groupTabs()).filter(t=>originOf(t.url)).map(t=>({tab:t.id,url:displayURL(t.url),title:t.title?.slice(0,160)||"",selected:t.active}));
 if(method==="begin"){if(typeof a.session!=="string"||typeof a.turn!=="string"||!a.turn||originOf(a.origin)!==a.origin)throw Error("Invalid browser scope.");await release();active={session:a.session,origin:a.origin,turn:a.turn};return{origin:a.origin};}
 if(method==="finish"){if(typeof a.turn!=="string"||!a.turn)throw Error("Invalid task cleanup scope.");if(active?.turn===a.turn)await release();return cleanupOwned(a.turn);}
 if(!active||a.session!==active.session)throw Error("Cursor browser scope changed.");
 if(method==="release"){await release();return{released:true};}
 if(method==="tabs")return (await groupTabs()).filter(t=>originOf(t.url)===active.origin).map(t=>({tab:t.id,url:displayURL(t.url),selected:t.id===selected}));
 if(method==="open"){if(originOf(a.url)!==active.origin)throw Error("Navigation outside selected origin.");const existing=a.reuse!==false&&(await groupTabs()).find(t=>t.url===new URL(a.url).href);if(existing){await visibleTab(existing.id);return{tab:existing.id,url:displayURL(existing.url),title:existing.title||"",reused:true};}
  const g=group===null?null:await chrome.tabGroups.get(group).catch(()=>null);const tab=await chrome.tabs.create({...(g?{windowId:g.windowId}:{}),url:"about:blank",active:true});try{await addTab(tab,{turn:active.turn,origin:active.origin});selected=tab.id;await attach(tab.id,true);await command(tab.id,"Page.navigate",{url:a.url});const ready=await waitReady(tab.id);return{tab:tab.id,url:displayURL(ready.url),title:ready.title||"",reused:false};}catch(e){await detach(tab.id);const failed=await chrome.tabs.get(tab.id).catch(()=>null);if(failed?.url==="about:blank"&&managed.has(tab.id))await chrome.tabs.remove(tab.id).catch(()=>{});throw e;}}
 if(method==="select"){if(!Number.isInteger(a.tab))throw Error("Invalid tab id.");const t=await visibleTab(a.tab);return{tab:a.tab,url:displayURL(t.url)};}
 const id=selected;await guarded(id);if(method==="reload"){const previous=logs.get(id);await command(id,"Page.reload");const t=await waitReady(id,previous);return{tab:id,url:displayURL(t.url),title:t.title||""};}
 if(method==="console"){const d=logs.get(id);return{tab:id,startedAt:d?.startedAt??null,scope:"selected tab since attach or latest observed navigation",errors:d?.entries.map(e=>e.message)??[],entries:d?.entries??[]};}
 if(method==="screenshot"){await runPage("hide",{});const r=await command(id,"Page.captureScreenshot",{format:"jpeg",quality:60,fromSurface:true});if(r.data.length>2700000)throw Error("Screenshot too large.");return{content:[{type:"image",data:r.data,mimeType:"image/jpeg"}]};}
 if(method==="click"){const p=await runPage("point",a);for(const type of ["mouseMoved","mousePressed","mouseReleased"])await command(id,"Input.dispatchMouseEvent",{type,x:p.x,y:p.y,button:type==="mouseMoved"?"none":"left",clickCount:type==="mouseMoved"?0:1});await delay(250);const t=await guarded(id);return{url:displayURL(t.url)};}
 if(["inspect","fill","option","assert"].includes(method)){if(method==="assert"&&(typeof a.expected!=="string"||!a.expected||a.expected.length>1000))throw Error("Invalid text assertion.");return runPage(method,a);}
 throw Error("Unknown companion operation.");
}
function hex(bytes){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");}
function unhex(value){if(!/^[a-f0-9]{64}$/.test(value||""))throw Error("Invalid pairing proof.");return new Uint8Array(value.match(/../g).map(s=>parseInt(s,16)));}
async function post(path,body,credentials){const key=await crypto.subtle.importKey("raw",unhex(credentials.token),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);const nonce=crypto.randomUUID(),stamp=String(Date.now()),raw=JSON.stringify({client:credentials.client,...body}),encoder=new TextEncoder();const proof=hex(await crypto.subtle.sign("HMAC",key,encoder.encode(path+"\n"+stamp+"\n"+nonce+"\n"+raw)));const r=await fetch(ENDPOINT+path,{method:"POST",headers:{"X-Cursor-Companion":chrome.runtime.id,"X-Cursor-Nonce":nonce,"X-Cursor-Time":stamp,"X-Cursor-Proof":proof,"Content-Type":"application/json"},body:raw,cache:"no-store",signal:AbortSignal.timeout(15000)});const response=await r.text();if(!r.ok||response.length>4200000||!await crypto.subtle.verify("HMAC",key,unhex(r.headers.get("X-Cursor-Proof")),encoder.encode(nonce+"\n"+r.status+"\n"+response)))throw Error("VS Code pairing not connected or server proof invalid.");return JSON.parse(response);}
async function poll(){if(polling)return;polling=true;try{await init();const cfg=await chrome.storage.local.get(["token","client"]);paired=/^[a-f0-9]{64}$/.test(cfg.token||"")&&cfg.client?cfg:null;if(!paired)return;while(paired===cfg){let packet;try{packet=await post("/poll",{},cfg);await chrome.action.setBadgeText({text:"ON"});}catch{await disconnectCleanup();await chrome.action.setBadgeText({text:""});break;}if(packet.command){const c=packet.command;let response;try{const result=await operate(c.method,c.args??{});response={id:c.id,ok:true,result};}catch(e){response={id:c.id,ok:false,error:String(e?.message||"Browser action failed").slice(0,350)};}try{await post("/reply",response,cfg);}catch{await disconnectCleanup();break;}}}}finally{polling=false;}}
chrome.alarms.onAlarm.addListener(a=>{if(a.name===ALARM)void poll();});
async function wake(){await chrome.alarms.create(ALARM,{periodInMinutes:0.5});void poll();}
chrome.runtime.onStartup.addListener(()=>void wake());chrome.runtime.onInstalled.addListener(()=>void wake());
chrome.runtime.onMessage.addListener((message,sender,reply)=>{if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL("popup.html"))return false;void(async()=>{await init();if(message.type==="pair"){if(!/^[a-f0-9]{64}$/.test(message.token))throw Error("Invalid pairing code.");paired=null;await disconnectCleanup();await chrome.storage.local.set({token:message.token,client:crypto.randomUUID()});await wake();return{ok:true};}if(message.type==="disconnect"){paired=null;await disconnectCleanup();await chrome.storage.local.remove(["token","client"]);await chrome.action.setBadgeText({text:""});return{ok:true};}if(message.type==="adopt"){const [t]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!t||!originOf(t.url))throw Error("Select an ordinary web application tab first.");await addTab(t);return{ok:true};}if(message.type==="status"){const data=await chrome.storage.local.get("token");const tabs=await groupTabs();return{paired:!!data.token,managed:tabs.length,connected:await chrome.action.getBadgeText({})==="ON"};}throw Error("Unknown popup action.");})().then(reply,e=>reply({error:e.message}));return true;});
void wake();
