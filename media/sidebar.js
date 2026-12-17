"use strict";
const vscode=acquireVsCodeApi();const $=id=>document.getElementById(id);let state={},lastMessages="";
function post(type,extra={}){vscode.postMessage({type,...extra});}
let activityTimer=null;
function elapsedTime(activity,now=Date.now()){const seconds=Math.max(0,Math.floor(((activity.endedAt??now)-activity.startedAt)/1000));const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60;return h?h+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0"):m+":"+String(s).padStart(2,"0");}
function updateElapsed(){if(state.activity)$("activityTime").textContent=elapsedTime(state.activity);}
function setText(node,text){if(node.textContent!==text)node.textContent=text;}
function renderActivity(activity){
  const box=$("runActivity");box.hidden=!activity;
  const active=!!activity&&["running","stopping"].includes(activity.state);
  if(active&&!activityTimer)activityTimer=setInterval(updateElapsed,1000);
  if(!active&&activityTimer){clearInterval(activityTimer);activityTimer=null;}
  $("status").hidden=active;
  if(!activity)return;
  box.dataset.state=activity.state;
  $("activityDetail").hidden=!active;
  $("activityIcon").textContent=active?"":activity.state==="completed"?"✓":activity.state==="stopped"?"■":"!";
  setText($("activityLabel"),({running:activity.cancellable?"Working":"Finishing",stopping:"Stopping",completed:"Completed",stopped:"Stopped",failed:"Failed"})[activity.state]||"Working");
  setText($("activityPhase"),activity.phase||"");
  const counts=[activity.completed?activity.completed+" tool call"+(activity.completed===1?"":"s")+" completed":"",activity.errors?activity.errors+" error"+(activity.errors===1?"":"s"):""].filter(Boolean).join(" · ");
  setText($("activityCount"),counts);$("activityCount").hidden=!counts;updateElapsed();
}
const pendingCopies=new Map();let copySequence=0;
function copyFeedback(button,label,ok){button.disabled=false;button.classList.toggle("copy-success",ok);if(label)button.textContent=ok?"Copied":"Copy failed";else button.title=ok?"Copied last result":"Copy failed";setTimeout(()=>{button.classList.remove("copy-success");if(label)button.textContent=label;else button.title="Copy last result";},1500);}
function startCopy(button,label,payload){const requestId="copy-"+(++copySequence);pendingCopies.set(requestId,{button,label});button.disabled=true;post(payload.type,{...payload,requestId});setTimeout(()=>{if(pendingCopies.delete(requestId))copyFeedback(button,label,false);},5000);}
function copyButton(label,title,payload){const button=document.createElement("button");button.type="button";button.className="quiet copy-button";button.textContent=label;button.title=title;button.setAttribute("aria-label",title);button.onclick=()=>startCopy(button,label,payload);return button;}
function options(node,items,value,empty){const sig=JSON.stringify(items)+"|"+(!items.some(a=>a.id===value));if(node.dataset.signature!==sig){node.dataset.signature=sig;node.replaceChildren();if(!items.some(a=>a.id===value)){const blank=document.createElement("option");blank.value="";blank.textContent=empty;blank.disabled=items.length>0;node.append(blank);}for(const a of items){const op=document.createElement("option");op.value=a.id;op.textContent=a.label;op.title=a.description||a.label;node.append(op);}}node.value=value||"";}
function inline(el,text){for(const t of CursorMarkdown.inline(text)){if(t.type==="text"){el.append(document.createTextNode(t.text));continue;}const node=document.createElement(t.type);node.textContent=t.text;el.append(node);}}
function renderBody(el,text){
  for(const block of CursorMarkdown.parse(text)){
    if(block.type==="code"){const container=document.createElement("div");container.className="code-block";const bar=document.createElement("div");bar.className="code-toolbar";const lang=document.createElement("span");lang.textContent=block.lang||"Code";const copy=copyButton("Copy","Copy code block",{type:"copy",text:block.text});bar.append(lang,copy);const pre=document.createElement("pre"),code=document.createElement("code");code.textContent=block.text;pre.append(code);container.append(bar,pre);el.append(container);continue;}
    if(block.type==="list"){const list=document.createElement(block.ordered?"ol":"ul");for(const value of block.items){const li=document.createElement("li");inline(li,value);list.append(li);}el.append(list);continue;}
    const node=document.createElement(block.type==="heading"?"h"+Math.min(4,block.level+1):block.type==="quote"?"blockquote":"p");inline(node,block.text);el.append(node);
  }
}
function renderChanges(body,m){
  const box=document.createElement("details");box.className="change-review";box.open=m.changes.length<=3;
  const summary=document.createElement("summary");summary.textContent=m.total+" source file"+(m.total===1?"":"s")+" changed during turn"+(m.partial?" · partial review":"");box.append(summary);
  for(const [index,c] of m.changes.entries()){
    const row=document.createElement("button");row.type="button";row.className="change-file checkpoint-action";row.title="Review "+c.rel;row.onclick=()=>post("reviewChange",{id:m.id,index});const type=document.createElement("span");type.className="change-kind "+c.kind;type.textContent=c.kind==="created"?"A":c.kind==="deleted"?"D":"M";const name=document.createElement("span");name.textContent=c.rel;row.append(type,name);box.append(row);
  }
  if(m.omitted){const note=document.createElement("small");note.textContent=m.omitted+" additional change(s) exceed review limits.";box.append(note);}
  body.append(box);
  if(m.undoable){const undo=document.createElement("button");undo.type="button";undo.className="quiet checkpoint-action undo-changes";undo.textContent="Undo tracked edits";undo.title="Restore only unchanged, recorded files to their pre-turn content";undo.onclick=()=>post("undoChanges",{id:m.id});body.append(undo);}
}
function renderUsage(s,p){
  const u=s.usage,available=!!p&&u&&!u.error;
  $("usageSummary").textContent="Usage";$("usageSummary").title="Usage and plan balance"+(available?" · "+u.tokens.toLocaleString()+" tokens reported this calendar month":"");
  $("usageAccount").textContent=p?p.label+" usage":"Usage";
  $("usageAccount").title=p?.email||"Connect an account";
  $("usagePeriod").textContent=available?u.month+" · this VS Code installation":"Local usage tracking";
  $("usageTokens").textContent=available&&(!u.turns||u.missing<u.turns)?u.tokens.toLocaleString():"Unavailable";
  $("usageCache").textContent=available&&Number.isSafeInteger(u.cacheReadTokens)?u.cacheReadTokens.toLocaleString():"Unavailable";
  $("usageTurns").textContent=available?u.turns.toLocaleString():"Unavailable";
  $("usageCharges").textContent=available&&Number.isFinite(u.chargedCents)?(u.chargedCents>0&&u.chargedCents<1?"< $0.01":"$"+(u.chargedCents/100).toFixed(2)):"Unavailable";
  const notes=available?["Local activity only, from this update onward. Not your billing cycle.",u.missing?u.missing+" turn(s) had no token report.":"",u.unreadable?"Some local records could not be read.":"",u.cacheReports&&u.cacheReports<u.turns?"Cache breakdown is partial.":"",u.unreportedSessions?"Some conversations have unreported or earlier-month charges.":"",u.turns?"Charges are provider-reported conversation totals, may lag, and exclude conversations started before this month.":"No tracked turns this month."]: [p?"Usage unavailable or not yet loaded.":"Connect an account to track local usage."];
  $("usageNotice").textContent=notes.filter(Boolean).join(" ");
  $("refreshUsage").disabled=!p;
}
function render(s){
  state=s;const p=s.profiles.find(a=>a.id===s.active);renderUsage(s,p);
  $("parallel").classList.toggle("enabled",!!s.parallel);$("parallel").setAttribute("aria-pressed",String(!!s.parallel));$("mcp").classList.toggle("enabled",!!s.mcp);$("mcp").title=s.mcp?"MCP: "+s.mcp:"Configure MCP server";$("skill").classList.toggle("enabled",!!s.skill);$("skill").title=s.skill?"Next prompt skill: "+s.skill:"Select workspace skill";
  options($("account"),s.profiles.map(a=>({id:a.id,label:a.label+" · "+a.email})),s.active,"Choose account");options($("model"),s.models.map(a=>({id:a.id,label:a.name,description:a.description})),s.modelId,"Choose model");
  const selected=s.models.find(a=>a.id===s.modelId);$("model").title=selected?.description||selected?.name||"Choose a model or automatic routing strategy";
  $("accountSummary").textContent=p?p.label:"Connect";
  $("accountSummary").title=p?p.email+" · Account settings":"Connect account";$("accountSummary").classList.toggle("connected",!!p&&s.models.length>0);
  if(!p&&s.status!=="Restoring account…")$("settings").open=true;
  $("workspace").textContent=s.workspace;$("workspace").title=s.workspace;
  $("editor").textContent=s.editor?s.editor.split("/").at(-1):"";$("editor").title=s.editor||"No active source file";$("editor").hidden=!s.editor;
  $("status").textContent=s.status||"";$("status").classList.toggle("working",s.busy);renderActivity(s.activity);$("mode").value=s.mode;
  $("ideContext").textContent=s.ideContext===false?"IDE Context off":"IDE Context";$("ideContext").setAttribute("aria-pressed",String(s.ideContext!==false));$("ideContext").classList.toggle("enabled",s.ideContext!==false);
  $("approval").value=s.approval||"auto";$("approval").title="Global approval: "+({ask:"Ask before changes and native runs",auto:"Auto-approve scoped routine actions",full:"Full access within selected scope"}[s.approval]||"Auto-approve");
  $("computerMode").value=s.computerMode||"off";$("computerMode").title=s.computerTarget?"Target: "+s.computerTarget:"Choose computer testing mode · "+(s.browserBackend==="companion"?"Chrome Cursor group":"Isolated browser");$("computerMode").classList.toggle("enabled",!!s.computerTarget);const desktopOption=Array.from($("computerMode").options??[]).find(o=>o.value==="desktop");const autoOption=Array.from($("computerMode").options??[]).find(o=>o.value==="auto");if(autoOption){autoOption.disabled=s.approval!=="full";autoOption.title="Full access: agent selects eligible apps and local or public HTTPS test sites";}if(desktopOption){desktopOption.disabled=s.desktopSupported===false;desktopOption.title=s.desktopSupported===false?"Native desktop control currently supports macOS only":"Control a selected local Mac application";}
  const transcript=$("transcript"),sig=JSON.stringify(s.messages);
  if(sig!==lastMessages){lastMessages=sig;const nearBottom=transcript.scrollHeight-transcript.scrollTop-transcript.clientHeight<70;transcript.replaceChildren();
    if(!s.messages.length){const empty=document.createElement("div");empty.className="empty";empty.textContent="Start a conversation about your workspace.";transcript.append(empty);}
    for(const m of s.messages){const item=document.createElement("article");item.className="message "+m.role;const body=document.createElement("div");body.className="message-body";if(m.role==="user"||m.role==="event"){body.textContent=m.text;}else if(m.role==="changes")renderChanges(body,m);else renderBody(body,m.text||"");item.append(body);if(m.role==="assistant"&&m.done&&m.text){const footer=document.createElement("div");footer.className="reply-footer";const meta=document.createElement("span");meta.className="reply-model";meta.textContent=[m.modelLabel,Number.isFinite(m.tokens)?m.tokens.toLocaleString()+" tokens":""].filter(Boolean).join(" · ");footer.append(meta,copyButton("Copy","Copy entire reply as Markdown",{type:"copyReply",id:m.id}));item.append(footer);}transcript.append(item);}if(nearBottom)transcript.scrollTop=transcript.scrollHeight;
  }
  for(const id of ["new","history","parallel","mcp","skill","setupSdk","account","model","mode","connect","disconnect","refresh","prompt","send","ideContext","approval","computerMode"])$(id).disabled=!!s.busy;
  $("send").disabled=s.busy||!s.active||!s.modelId;$("send").hidden=s.busy;$("cancel").hidden=!s.busy;$("cancel").disabled=!s.canCancel;$("cancel").textContent=s.activity?.state==="stopping"?"Stopping…":"■ Stop";
  for(const control of transcript.querySelectorAll(".checkpoint-action"))control.disabled=!!s.busy;
  $("copyLast").disabled=!s.messages.some(m=>m.role==="assistant"&&m.done&&m.text)||[...pendingCopies.values()].some(p=>p.button===$("copyLast"));
  $("disconnect").disabled=s.busy||!s.active;$("refresh").disabled=s.busy||!s.active;
}
window.addEventListener("message",e=>{if(e.data?.type==="state")render(e.data);if(e.data?.type==="copyResult"){const pending=pendingCopies.get(e.data.requestId);if(!pending)return;pendingCopies.delete(e.data.requestId);copyFeedback(pending.button,pending.label,!!e.data.ok);}});
$("usageMenu").addEventListener("toggle",()=>{if($("usageMenu").open){$("settings").open=false;post("usageRefresh");}});
$("settings").addEventListener("toggle",()=>{if($("settings").open)$("usageMenu").open=false;});
$("refreshUsage").onclick=()=>post("usageRefresh");$("usageDashboard").onclick=()=>post("usageDashboard");$("usageSpending").onclick=()=>post("usageSpending");
for(const id of ["new","history","parallel","mcp","skill","setupSdk","connect","disconnect","refresh","cancel"])$(id).onclick=()=>post(id);
$("copyLast").onclick=()=>startCopy($("copyLast"),"",{type:"copyLast"});
$("ideContext").onclick=()=>post("ideContext");$("approval").onchange=e=>post("approval",{level:e.target.value});$("computerMode").onchange=e=>post("computer",{mode:e.target.value});
$("account").onchange=e=>post("select",{id:e.target.value});$("model").onchange=e=>post("model",{id:e.target.value});$("mode").onchange=e=>post("mode",{mode:e.target.value});
function fit(){const p=$("prompt");p.rows=2;p.rows=Math.min(6,Math.max(2,p.value.split("\n").length));}
$("prompt").addEventListener("input",fit);
$("send").onclick=()=>{const prompt=$("prompt").value.trim();if(prompt&&!$("send").disabled){post("send",{prompt});$("prompt").value="";fit();$("settings").open=false;$("usageMenu").open=false;}};
$("prompt").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&!$("send").disabled){e.preventDefault();$("send").click();}};
document.addEventListener("pointerdown",e=>{if($("settings").open&&!$("settings").contains(e.target))$("settings").open=false;if($("usageMenu").open&&!$("usageMenu").contains(e.target))$("usageMenu").open=false;});
post("ready");
