"use strict";
const vscode=require("vscode");
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const core=require("./core.cjs");
const {verifyNativeRuntime}=require("./native-runtime-probe.cjs");
const {NativePolicyError,validateNativeWorkspace,provisionNativeWorkspace,nativeInstruction}=require("./native-workspace.cjs");
const {NativeAgentClient}=require("./native-agent-client.cjs");
const checkpoints=require("./change-checkpoint.cjs");
const copyContent=require("./copy-content.cjs");
const usageLedger=require("./usage-ledger.cjs");
const history=require("./chat-history.cjs");
const extConfig=require("./extensions-config.cjs");
const {parallelTool}=require("./parallel-review.cjs");
const {withBrowserBatch}=require("./browser-batch.cjs");
const {RunActivity}=require("./run-activity.cjs");
const {ResponseStream}=require("./response-stream.cjs");
const {buildIDEContext,LIMIT:IDE_LIMIT}=require("./ide-context.cjs");
const {loadContextIgnore}=require("./context-ignore.cjs");
const {LEVELS,approvalDecision}=require("./approval.cjs");
const {normalizeToolResult}=require("./computer-tool-result.cjs");
const {BrowserControl,testOrigin}=require("./browser-control.cjs");
const {DesktopControl,compileBridge,permissionStatus,apps}=require("./desktop-control.cjs");
const {AutonomousComputerControl}=require("./autonomous-computer.cjs");
const {ChromeLink,secret:pairingSecret}=require("./chrome-link.cjs");
const {CompanionBrowser}=require("./companion-browser.cjs");
const {WorkspaceTree,allowed,MAX_PATHS}=require("./workspace-tree.cjs");
const {sdkRoot,loadSDK,setupArgs,VERSION:SDK_VERSION}=require("./sdk-loader.cjs");
let sdkStorage;const sdk=async()=>{try{return loadSDK(sdkStorage);}catch{throw new SafeError("Cursor SDK runtime is unavailable. Run Cursor: Setup SDK Runtime.");}};
const PROFILES="workspaceAgent.profiles.v1", ACTIVE="workspaceAgent.activeProfile.v1", MODELS="cursor.selectedModels.v1";
const NATIVE="cursor.nativeWorkspaces.v1", IDE_CONTEXT="cursor.ideContext.v1", APPROVAL="cursor.approval.v1",BROWSER_BACKEND="cursor.browserBackend.v1",CHROME_SECRET="cursor.chromePairing.v1";
const secretKey=id=>"workspaceAgent.cursor."+id;
class SafeError extends Error{}
class CursorView{
  constructor(context){
    this.context=context;this.profiles=context.globalState.get(PROFILES,[]);
    this.active=context.workspaceState.get(ACTIVE,"");this.models=[];this.modelId="";
    this.usage=null;this.messages=[];this.chatId=crypto.randomUUID();this.chatScope=null;this.parallel=false;this.mcp=null;this.skill=null;this.checkpoints=new Map();this.latestCheckpoint=null;this.status="Restoring account…";this.busy=false;this.run=null;this.session=null;
    this.ideContext=context.workspaceState.get(IDE_CONTEXT,true)!==false;this.approval=context.workspaceState.get(APPROVAL,"auto")==="ask"?"ask":"auto";this.computerMode="off";this.computer=null;this.browserBackend=context.globalState.get(BROWSER_BACKEND,"isolated")==="companion"?"companion":"isolated";this.chromeLink=null;
    this.loginAbort=null;this.probeAbort=null;this.turnActive=false;this.activity=null;this.cancelled=false;this.restored=false;this.mode="auto";
  }
  profile(){return this.profiles.find(p=>p.id===this.active);}
  post(message){if(this.view)void this.view.webview.postMessage(message);}
  visibleMessages(){if(this.chatScope!==this.historyScope()&&!this.turnActive)return [];return this.messages.map(m=>{if(m.role!=="changes")return m;const c=this.checkpoints.get(m.id);if(!c)return {role:"event",text:"Change review expired."};const view=checkpoints.safeView(c);return {role:"changes",...view,undoable:view.undoable&&this.latestCheckpoint===c.id};});}
  render(){
    const p=this.profile();const root=this.workspaceRoot();
    this.post({type:"state",profiles:this.profiles.map(core.safeProfile),active:p?.id??"",models:this.models,
      modelId:this.modelId,mode:this.mode,status:this.status,busy:this.busy,canCancel:this.turnActive?!!this.activity?.cancellable&&this.activity.state!=="stopping":!!this.run||!!this.loginAbort||!!this.probeAbort,activity:this.activity?.view()??null,ideContext:this.ideContext,approval:this.approval,computerMode:this.computerMode,browserBackend:this.browserBackend,computerTarget:this.computer?.targetLabel??this.computer?.origin??this.computer?.app?.name??"",desktopSupported:process.platform==="darwin"&&!vscode.env.remoteName,
      parallel:this.parallel,mcp:this.mcp?.scope===this.historyScope()?this.mcp.name:"",skill:this.skill?.scope===this.historyScope()?this.skill.name:"",usage:this.usage?.profileId===p?.id&&this.usage?.month===usageLedger.monthKey()?this.usage:null,messages:this.visibleMessages(),workspace:root?.name??"No folder open",editor:this.editorHint(root),authorized:!!root&&!!p&&vscode.workspace.isTrusted});
  }
  state(s){this.status=s;this.render();}
  workspaceRoot(){
    const open=vscode.window.activeTextEditor?.document.uri;
    return (open?.scheme==="file"?vscode.workspace.getWorkspaceFolder(open):undefined)??vscode.workspace.workspaceFolders?.[0];
  }
  editorHint(root){
    const doc=vscode.window.activeTextEditor?.document;
    if(!root||!doc||doc.uri.scheme!=="file")return "";
    const rel=path.relative(root.uri.fsPath,doc.uri.fsPath).replace(/\\/g,"/");
    return allowed("/"+rel)?rel:"";
  }
  historyScope(root=this.workspaceRoot()){return history.scope(this.profile()?.id,root?.uri.toString());}
  async saveHistory(){if(!this.chatScope)return;try{await history.save(this.context.globalStorageUri.fsPath,this.chatScope,this.chatId,this.messages);}catch{this.messages.push({role:"event",text:"Local chat history could not be saved."});}}
  async restoreHistory(root=this.workspaceRoot(),id){const key=this.historyScope(root);await this.disposeSession();this.chatScope=key;this.chatId=crypto.randomUUID();this.messages=[];this.activity=null;this.clearCheckpoints();if(key){try{const entries=await history.list(this.context.globalStorageUri.fsPath,key);const selected=id??entries[0]?.id;if(selected){const c=await history.load(this.context.globalStorageUri.fsPath,key,selected);this.chatId=c.id;this.messages=c.messages;}}catch{this.messages=[{role:"event",text:"Saved chat could not be loaded."}];}}this.render();}
  async setupSdk(){
    const storage=this.context.globalStorageUri.fsPath;
    if(sdkRoot(storage)){this.state("Cursor SDK runtime "+SDK_VERSION+" is installed.");return;}
    const choice=await vscode.window.showInformationMessage("Install the official Cursor SDK "+SDK_VERSION+" separately from npm. Node.js and npm must be installed. This downloads provider software under its own terms.",{modal:true},"Copy install command");if(choice!=="Copy install command")return;
    const args=setupArgs(storage),quote=process.platform==="win32"?x=>"'"+x.replace(/'/g,"''")+"'":x=>"'"+x.replace(/'/g,"'\\''")+"'";
    const command="npm "+args.map(quote).join(" ");
    await vscode.env.clipboard.writeText(command);
    void vscode.window.showInformationMessage("SDK installation command copied. Paste it in a "+(process.platform==="win32"?"PowerShell":"terminal")+" session, wait for npm to finish, then reload VS Code.");
    this.state("SDK setup command copied. Run it in a terminal, then reload.");
  }
  async configureMcp(){
    const scope=this.historyScope();if(!scope||!vscode.workspace.isTrusted)throw new SafeError("Open a trusted workspace and choose an account.");
    const choice=await vscode.window.showQuickPick(["Connect HTTP MCP server","Disable MCP"],{placeHolder:"Configure external tools for this account and workspace"});if(!choice)return;
    if(choice==="Disable MCP"){this.mcp=null;await this.disposeSession();this.state("MCP disabled.");return;}
    const name=await vscode.window.showInputBox({prompt:"MCP server name",value:"tools"});if(!name)return;
    const url=await vscode.window.showInputBox({prompt:"MCP HTTP endpoint (no embedded credentials)",placeHolder:"https://example.com/mcp"});if(!url)return;
    let config;try{config=extConfig.mcpConfig(name,url);}catch(e){throw new SafeError(e.message);}
    if(!await vscode.window.showWarningMessage("Connect to "+config.url+"? External MCP tools may transmit data or change remote resources. Ask/Auto requires approval for external actions; Full access is restricted to this selected server. Only use trusted servers.",{modal:true},"Connect"))return;
    await this.disposeSession();this.mcp={...config,scope};this.state("MCP enabled: "+config.name+" (staged Agent/Auto).");
  }
  async chooseSkill(){
    const root=this.workspaceRoot(),scope=this.historyScope(root);if(!scope||!vscode.workspace.isTrusted)throw new SafeError("Open a trusted workspace and choose an account.");
    const ignored=await loadContextIgnore(root.uri.fsPath),items=await extConfig.workspaceSkills(root.uri.fsPath,ignored);
    const selected=await vscode.window.showQuickPick([{label:"No skill",id:null},...items.map(x=>({label:x.name,description:x.rel,id:x.rel}))],{placeHolder:"Select a workspace SKILL.md for your next prompt"});if(!selected)return;
    this.skill=selected.id?{scope,name:selected.label,rel:selected.id}:null;this.state(this.skill?"Skill selected: "+this.skill.name:"Skill cleared.");
  }
  async independentReview(task,signal,root,profile,key,model){
    if(signal?.aborted||this.cancelled||this.historyScope(root)!==this.chatScope||!vscode.workspace.isTrusted)return{status:"cancelled"};
    const lib=await sdk(),scratch=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-review-"));let agent,run,listener;
    const sessionId=crypto.randomUUID(),id=crypto.randomUUID(),sessionAt=Date.now();let tokens=null,cacheReadTokens=null,chargedCents=null;
    try{const tree=await this.tree(root,true),virtual=lib.unionFs({"/repo":tree});agent=await lib.Agent.create({apiKey:key,model,tools:["read","grep","glob","ls"],mcpServers:{},local:{cwd:scratch,fs:virtual,reportedWorkspacePath:"/repo",settingSources:["team","mdm"],onToolApproval:async()=>({kind:"rejected",reason:"Read-only reviewer."})},store:new lib.JsonlLocalAgentStore(path.join(scratch,"state"))});
      if(signal?.aborted||this.cancelled)return{status:"cancelled"};
      run=await agent.send("Read-only independent review of /repo. Use only source inspection; return concise findings with file references. Do not edit files. Task: "+task,{limits:{maxSteps:8,maxOutputTokens:2500}});listener=()=>void run.cancel().catch(()=>{});signal?.addEventListener("abort",listener,{once:true});if(signal?.aborted||this.cancelled)listener();
      let finding="";for await(const e of run.stream()){if(this.cancelled||signal?.aborted)listener();if(e.type==="assistant")for(const b of e.message?.content??[])if(b.type==="text")finding=(finding+b.text).slice(0,10000);}
      const r=await run.wait();tokens=usageLedger.tokenCount(r.usage?.totalTokens);cacheReadTokens=usageLedger.tokenCount(r.usage?.cacheReadTokens);chargedCents=(await usageLedger.reportedBilling(agent))?.chargedCents??null;return{status:r.status,finding:r.status==="finished"?finding:"Reviewer did not complete.",tokens};
    }finally{if(listener)signal?.removeEventListener("abort",listener);if(run)try{await usageLedger.recordUsage(this.context.globalStorageUri.fsPath,profile.id,{id,sessionId,sessionAt,at:Date.now(),tokens,cacheReadTokens,chargedCents});}catch{}if(agent)try{await agent[Symbol.asyncDispose]();}catch{}await fs.rm(scratch,{recursive:true,force:true}).catch(()=>{});}
  }
  async chooseHistory(){const key=this.historyScope();if(!key||!vscode.workspace.isTrusted)throw new SafeError("Open a trusted workspace and choose an account.");const entries=await history.list(this.context.globalStorageUri.fsPath,key);if(!entries.length){this.state("No saved conversations in this workspace/account.");return;}const picked=await vscode.window.showQuickPick(entries.map(c=>({label:c.title||"Untitled chat",description:new Date(c.updated).toLocaleString(),id:c.id})),{placeHolder:"Open or delete a saved conversation"});if(!picked)return;const action=await vscode.window.showQuickPick(["Open conversation","Delete conversation"],{placeHolder:picked.label});if(action==="Open conversation"){await this.closeComputer();if(this.approval==="full")this.approval="auto";await this.restoreHistory(this.workspaceRoot(),picked.id);this.state("Conversation restored. Continuing with bounded recent context.");}else if(action==="Delete conversation"&&await vscode.window.showWarningMessage("Delete this saved conversation from this installation?",{modal:true},"Delete")==="Delete"){await history.remove(this.context.globalStorageUri.fsPath,key,picked.id);if(this.chatId===picked.id)await this.newChat("Conversation deleted.");}}
  async refreshUsage(){
    const seq=this.usageSeq=(this.usageSeq??0)+1,id=this.profile()?.id;if(!id){this.usage=null;return;}
    try{const summary=await usageLedger.readUsage(this.context.globalStorageUri.fsPath,id);if(this.profile()?.id===id&&this.usageSeq===seq)this.usage={profileId:id,...summary};}
    catch{if(this.profile()?.id===id&&this.usageSeq===seq)this.usage={profileId:id,month:usageLedger.monthKey(),error:true};}
    this.render();
  }
  async persist(){await this.context.globalState.update(PROFILES,this.profiles);}
  async setActive(id){
    await this.disposeSession();await this.closeComputer();this.parallel=false;this.mcp=null;this.skill=null;if(this.approval==="full")this.approval=this.context.workspaceState.get(APPROVAL,"auto")==="ask"?"ask":"auto";this.active=id;this.models=[];this.modelId="";this.messages=[];this.activity=null;this.clearCheckpoints();
    await this.context.workspaceState.update(ACTIVE,id);await this.restoreHistory();await this.refreshUsage();this.render();
  }
  async restore(){
    if(this.restored)return;this.restored=true;
    // Chrome pairing is retained, but the fixed localhost port is acquired only for explicit browser use.
    if(!this.active&&this.profiles.length===1){this.active=this.profiles[0].id;await this.context.workspaceState.update(ACTIVE,this.active);}
    if(!sdkRoot(this.context.globalStorageUri.fsPath)){this.state("SDK not installed. Run Cursor: Setup SDK Runtime.");return;}
    if(this.profile()){await this.restoreHistory();await this.refreshUsage();try{await this.refresh();}catch{this.models=[];this.modelId="";this.state("Account needs attention. Reconnect or refresh.");}}
    else this.state("Connect or choose your Cursor account.");
  }
  async ensureOrchestrationReady(){
    if(this.orchestrationReady)return this.orchestrationReady;
    this.orchestrationReady=(async()=>{if(this.modelId&&this.profile())return;if(!this.active&&this.profiles.length===1){this.active=this.profiles[0].id;await this.context.workspaceState.update(ACTIVE,this.active);}if(!this.profile())throw new SafeError("Connect or choose your Cursor account.");if(!this.modelId)await this.refresh();})();
    try{await this.orchestrationReady;}finally{this.orchestrationReady=null;}
  }
  async resolveWebviewView(view){
    this.view=view;const w=view.webview,root=this.context.extensionUri;
    w.options={enableScripts:true,localResourceRoots:[vscode.Uri.joinPath(root,"media")]};
    const resource=n=>w.asWebviewUri(vscode.Uri.joinPath(root,"media",n)),nonce=crypto.randomBytes(20).toString("base64");
    w.html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src ${w.cspSource};script-src 'nonce-${nonce}';">
    <link rel="stylesheet" href="${resource("sidebar.css")}"></head><body><main class="layout">
      <header class="toolbar">
        <div class="context"><span id="workspace"></span><span id="editor"></span></div>
        <div class="toolbar-actions"><details id="settings" class="account-menu"><summary id="accountSummary" title="Account settings">Account</summary>
          <div class="settings-body"><span class="subtle">Independent Cursor SDK client</span><label for="account">Connected account</label><select id="account"><option value="">Choose account</option></select>
          <div class="actions"><button id="connect">Connect</button><button id="disconnect" class="quiet">Disconnect</button></div><button id="refresh" class="quiet">Refresh models</button><button id="setupSdk" class="quiet">Setup SDK runtime</button></div></details>
          <details id="usageMenu" class="usage-menu"><summary id="usageSummary" title="Usage and remaining allowance" aria-label="Usage and remaining allowance">Usage</summary>
          <div class="settings-body usage-body"><div class="usage-heading"><strong id="usageAccount">Usage</strong><button id="refreshUsage" class="quiet" title="Refresh local usage">Refresh</button></div>
          <span id="usagePeriod" class="subtle"></span><div class="usage-metrics"><span>Tokens reported</span><strong id="usageTokens">Unavailable</strong><span>Cache-read tokens</span><strong id="usageCache">Unavailable</strong><span>Agent turns</span><strong id="usageTurns">Unavailable</strong><span>Charges reported</span><strong id="usageCharges">Unavailable</strong></div>
          <span id="usageNotice" class="subtle"></span><div class="usage-remaining"><strong>Plan allowance remaining</strong><button id="usageSpending" class="quiet usage-link">View plan balance ↗</button><button id="usageDashboard" class="quiet usage-link">View usage history ↗</button></div>
          <span class="subtle">Cursor dashboard shows account-wide usage and limits. Select the matching account/team in your browser.</span></div></details>
          <button id="copyLast" class="icon-button copy-last" title="Copy last result" aria-label="Copy last result"></button>
          <button id="history" class="icon-button history-button" title="Conversation history" aria-label="Conversation history">◷</button><button id="new" class="icon-button" title="New chat" aria-label="New chat">+</button></div>
      </header>
      <section id="transcript" class="transcript" aria-live="polite" aria-label="Conversation"></section>
      <section class="composer-area">
        <div id="runActivity" class="run-activity" hidden><div class="activity-main">
          <span id="activityIcon" class="activity-icon" aria-hidden="true"></span><span id="activityLabel" class="activity-label" role="status"></span><span id="activityTime" class="activity-time" aria-label="Elapsed time"></span></div>
          <div id="activityDetail" class="activity-detail"><span id="activityPhase" aria-live="polite"></span><span id="activityCount"></span></div></div>
        <div class="composer"><div class="context-tools">
          <button id="parallel" class="context-chip" aria-pressed="false" title="Allow two independent read-only reviewers when useful; additional usage">Parallel</button><button id="mcp" class="context-chip" title="Configure a reviewed MCP HTTP server">MCP</button><button id="skill" class="context-chip" title="Select a workspace skill for the next prompt">Skill</button><button id="ideContext" class="context-chip" aria-pressed="true" title="Include open tabs, selection and diagnostics automatically">IDE Context</button>
          <select id="approval" aria-label="Approval policy" title="Permissions for workspace changes, terminal turns and computer actions"><option value="ask">Ask approval</option><option value="auto">Auto-approve</option><option value="full">Full access</option></select>
          <select id="computerMode" aria-label="Computer control" title="Choose a dedicated test browser or Mac application"><option value="off">Computer off</option><option value="auto">Computer Auto</option><option value="browser">Browser</option><option value="desktop">Desktop</option></select>
        </div><textarea id="prompt" rows="2" placeholder="Ask anything about your code…" aria-label="Prompt"></textarea>
          <div class="composer-toolbar"><select id="mode" aria-label="Mode" title="Auto infers intent; Agent can edit; Ask is read-only"><option value="auto">Auto</option><option value="agent">Agent</option><option value="ask">Ask</option></select>
          <select id="model" aria-label="Model selection and routing strategy" title="Choose an automatic routing strategy or a specific model"><option value="">Choose model</option></select><div class="spacer"></div>
          <button id="send" class="send-button" title="Send (Enter)" aria-label="Send">↑</button>
          <button id="cancel" class="stop-button" title="Stop current run" aria-label="Stop current run" hidden>■ Stop</button></div>
        </div>
        <p id="status" role="status"></p>
      </section></main><script nonce="${nonce}" src="${resource("markdown.js")}"></script><script nonce="${nonce}" src="${resource("sidebar.js")}"></script></body></html>`;
    w.onDidReceiveMessage(m=>void this.handle(m),null,this.context.subscriptions);
    view.onDidDispose(()=>{if(this.view===view)this.view=undefined;},null,this.context.subscriptions);
    this.render();await this.handle({type:"restore"});
  }
  async handle(m){
    if(!m||typeof m.type!=="string")return;
    if(m.type==="ready"){this.render();return;}
    if(m.type==="copy"||m.type==="copyReply"||m.type==="copyLast"){
      if(this.chatScope!==this.historyScope())return;
      const text=m.type==="copyReply"&&typeof m.id==="string"?copyContent.replyText(this.messages,m.id):m.type==="copy"?m.text:m.type==="copyLast"?copyContent.lastResult(this.visibleMessages()):null;
      let ok=false;try{if(copyContent.copyable(text)){await vscode.env.clipboard.writeText(text);ok=true;}}catch{}
      if(typeof m.requestId==="string"&&m.requestId.length<=100)this.post({type:"copyResult",requestId:m.requestId,ok});
      return;
    }
    if(m.type==="usageRefresh"){await this.refreshUsage();return;}
    if(m.type==="usageDashboard"||m.type==="usageSpending"){try{await vscode.env.openExternal(vscode.Uri.parse(m.type==="usageSpending"?"https://cursor.com/dashboard/spending":"https://cursor.com/dashboard/usage"));}catch{void vscode.window.showWarningMessage("Cursor: could not open the usage dashboard.");}return;}
    if(m.type==="cancel"){await this.cancel();return;}
    if(this.busy)return;
    this.busy=true;this.render();
    try{
      switch(m.type){
        case "restore": await this.restore();break;
        case "connect":await this.connect();break;
        case "select":await this.select(m.id);break;
        case "disconnect":await this.disconnect();break;
        case "refresh":await this.refresh();break;
        case "setupSdk":await this.setupSdk();break;
        case "model":if(this.models.some(x=>x.id===m.id)){this.modelId=m.id;await this.rememberModel();this.state("Model: "+this.models.find(x=>x.id===m.id).name);}break;
        case "ideContext":this.ideContext=!this.ideContext;await this.context.workspaceState.update(IDE_CONTEXT,this.ideContext);this.render();break;
        case "approval":await this.setApproval(m.level);break;
        case "computer":await this.selectComputer(m.mode);break;
        case "desktopPermissions":await this.configureDesktopPermissions();break;
        case "chromeCompanion":await this.configureChromeCompanion();break;
        case "mode":if(["auto","ask","agent"].includes(m.mode)&&m.mode!==this.mode){await this.disposeSession();this.mode=m.mode;this.state("Mode switched; conversation retained.");}break;
        case "new":await this.newChat();break;
        case "history":await this.chooseHistory();break;
        case "parallel":this.parallel=!this.parallel;await this.disposeSession();this.state(this.parallel?"Parallel review enabled. May consume additional usage.":"Parallel review disabled.");break;
        case "mcp":await this.configureMcp();break;
        case "skill":await this.chooseSkill();break;
        case "send":await this.send(m);break;
        case "nativeProbe":await this.nativeProbe();break;
        case "enableNative":await this.enableNative();break;
        case "disableNative":await this.disableNative();break;
        case "reviewChange":await this.reviewChange(m);break;
        case "undoChanges":await this.undoChanges(m.id);break;
      }
    }catch(e){const safe=e instanceof SafeError?e.message:"Operation failed. Check account status and SDK access. No raw credentials were logged.";this.state(safe);void vscode.window.showWarningMessage("Cursor: "+safe);}
    finally{this.busy=false;this.render();}
  }
  async connect(){
    const type=await vscode.window.showQuickPick(["Personal","Enterprise"],{placeHolder:"Account type"});
    if(!type)return;
    const email=(await vscode.window.showInputBox({prompt:"Expected Cursor account email",validateInput:v=>v.includes("@")?undefined:"Enter an email."}))?.trim();if(!email)return;
    const label=(await vscode.window.showInputBox({prompt:"Profile name (include enterprise team if applicable)",value:type,validateInput:v=>v.trim()?undefined:"Enter a profile name."}))?.trim();if(!label)return;
    const id=crypto.randomUUID(),keyName="Cursor VS Code SDK Client "+id.slice(0,8);
    const {Cursor}=await sdk();this.cancelled=false;this.loginAbort=new AbortController();this.state("Complete official browser sign-in.");
    let credential;try{credential=await Cursor.auth.login({store:null,apiKeyName:keyName,signal:this.loginAbort.signal,openBrowser:async url=>{if(!await vscode.env.openExternal(vscode.Uri.parse(url)))throw Error("Browser failed");}});}finally{this.loginAbort=null;}
    if(this.cancelled||!credential?.apiKey||!Number.isFinite(credential.apiKeyExpiresAtMs))throw new SafeError("Sign-in did not complete. Revoke any unused key in the provider dashboard.");
    const account=await Cursor.me({apiKey:credential.apiKey});
    if(!core.sameIdentity(account,{email}))throw new SafeError("Signed-in identity differs; no key saved. Revoke "+keyName+" in the dashboard.");
    if(type==="Enterprise"&&!await vscode.window.showWarningMessage("Verify the key belongs to the intended enterprise team and SDK access is approved. The SDK identity response does not attest the team's identity.",{modal:true},"Team verified"))throw new SafeError("Team not verified. No key saved.");
    const models=core.safeModels(await Cursor.models.list({apiKey:credential.apiKey}));if(!models.length)throw new SafeError("No models available.");
    const p={id,label,type,email:account.userEmail,userId:account.userId,expiresAt:credential.apiKeyExpiresAtMs,keyName};
    await this.context.secrets.store(secretKey(id),credential.apiKey);this.profiles=[...this.profiles,p];await this.persist();await this.setActive(id);
    this.models=models;this.modelId=core.defaultModelChoice(models);await this.rememberModel();this.state(this.modelId?"Signed in. "+models.length+" choices available.":"Signed in. Choose a model or routing strategy.");
  }
  async select(id){if(typeof id!=="string"||(id&&!this.profiles.some(p=>p.id===id)))return;await this.setActive(id);if(id)await this.refresh();else this.state("Choose an account.");}
  async credential(){
    const p=this.profile();if(!p)throw new SafeError("Connect an account first.");
    if(!core.profileUsable(p))throw new SafeError("Credential expired. Reconnect your account.");
    const key=await this.context.secrets.get(secretKey(p.id));if(!key)throw new SafeError("Stored credential missing. Reconnect your account.");
    const {Cursor}=await sdk();if(!core.sameIdentity(await Cursor.me({apiKey:key}),p))throw new SafeError("Account identity mismatch. Reconnect the intended account.");
    return{profile:p,key,Cursor};
  }
  async rememberModel(){if(this.active&&this.modelId){const m=this.context.workspaceState.get(MODELS,{});await this.context.workspaceState.update(MODELS,{...m,[this.active]:this.modelId});}}
  async refresh(){const {key,Cursor}=await this.credential();this.models=core.safeModels(await Cursor.models.list({apiKey:key}));if(!this.models.length){this.modelId="";throw new SafeError("No supported models available.");}const remembered=this.context.workspaceState.get(MODELS,{})[this.active];this.modelId=core.defaultModelChoice(this.models,remembered);if(this.modelId&&this.modelId!==remembered)await this.rememberModel();this.state(this.modelId?"Signed in. "+this.models.length+" choices available.":"Previous model or routing mode unavailable. Choose a model.");}
  async copyLatestResult(){const text=copyContent.lastResult(this.visibleMessages());if(!copyContent.copyable(text)){vscode.window.setStatusBarMessage("Cursor: no copyable completed result.",2500);return;}try{await vscode.env.clipboard.writeText(text);vscode.window.setStatusBarMessage("Cursor: copied last result.",2000);}catch{vscode.window.setStatusBarMessage("Cursor: clipboard unavailable.",2500);}}
  async disconnect(){const p=this.profile();if(!p)return;if(!await vscode.window.showWarningMessage("Remove the locally stored credential? Revoke "+p.keyName+" in your provider dashboard to invalidate the key itself.",{modal:true},"Disconnect"))return;await this.context.secrets.delete(secretKey(p.id));this.profiles=this.profiles.filter(a=>a.id!==p.id);await this.persist();await this.setActive("");this.state("Disconnected.");}
  async disposeSession(){const s=this.session;this.session=null;if(s){try{await s.agent[Symbol.asyncDispose]();}catch{}await fs.rm(s.scratch,{recursive:true,force:true}).catch(()=>{});}}
  async newChat(message="New chat."){await this.disposeSession();this.chatScope=this.historyScope();this.chatId=crypto.randomUUID();this.messages=[];if(!this.turnActive){this.activity=null;await this.closeComputer();if(this.approval==="full")this.approval=this.context.workspaceState.get(APPROVAL,"auto")==="ask"?"ask":"auto";}this.clearCheckpoints();this.state(message);}
  async cancel(){
    if(this.turnActive&&(!this.activity?.cancellable||this.activity.state==="stopping"))return;
    this.cancelled=true;this.activity?.stop();this.loginAbort?.abort();this.probeAbort?.abort();
    const run=this.run;if(this.turnActive||run)this.state("Stopping…");if(this.turnActive&&this.computer&&!(this.browserBackend==="companion"&&this.computerMode!=="desktop"))void this.closeComputer();
    if(run){try{await run.cancel();}catch{if(this.run===run){if(this.turnActive&&this.activity?.state==="stopping")this.activity.phase="Stop request failed; waiting for agent";this.state("Stop request failed; waiting for the current run.");}}}
  }
  async setApproval(level){
    if(!LEVELS.includes(level)||level===this.approval)return;
    if(level==="full"&&!await vscode.window.showWarningMessage("Full access permits all supported actions inside the workspace sandbox and, when Computer mode is active, allows the agent to choose eligible local or public HTTPS test origins and desktop applications without further selection or approval dialogs. Window content and screenshots may be shared with the hosted model. Use only disposable or approved environments. OS and enterprise restrictions remain. Full access resets on reconnect, new chat, or reload.",{modal:true},"Enable full access"))return;
    const wasComputer=this.computerMode!=="off";if(level!=="full"&&this.computer?.autonomous){await this.disposeSession();await this.closeComputer();}
    this.approval=level;if(level!=="full")await this.context.workspaceState.update(APPROVAL,level);else if(wasComputer){await this.disposeSession();await this.closeComputer();await this.selectComputer("auto");return;}this.state("Approval: "+({ask:"Ask",auto:"Auto-approve",full:"Full access (scoped)"}[level]));
  }
  async closeComputer(keepLink=false){const c=this.computer;this.computer=null;this.computerMode="off";if(c)await c.close().catch(()=>{});if(!keepLink&&this.chromeLink){const link=this.chromeLink;this.chromeLink=null;await link.close().catch(()=>{});}}
  async selectComputer(mode){
    if(!["off","auto","browser","desktop"].includes(mode)||mode===this.computerMode)return;
    if(mode==="auto"&&this.approval!=="full")throw new SafeError("Computer Auto requires Full access so the agent can choose targets.");
    if(mode==="off"){await this.disposeSession();await this.closeComputer();this.state("Computer tools disabled.");return;}
    if(!vscode.workspace.isTrusted||!this.profile()||vscode.env.remoteName)throw new SafeError("Computer control requires an authenticated trusted local workspace.");
    let control;const companion=mode!=="desktop"&&this.browserBackend==="companion";
    const connect=async()=>{if(!companion)return;await this.ensureChromeLink();await this.waitForChromeLink();if(!this.chromeLink?.connected){await this.closeComputer();throw new SafeError("Chrome companion is not connected. Run Cursor: Configure Chrome Companion and pair it in Chrome.");}};
    const makeBrowser=companion?origin=>new CompanionBrowser(origin,this.chromeLink):origin=>new BrowserControl(origin,{allowPublic:true});
    if(this.approval==="full"){
      await connect();control=new AutonomousComputerControl({mode,makeBrowser,...(companion?{listManagedTabs:async()=>(await this.chromeLink.request("list")).filter(t=>testOrigin(t.url)),companion:true}:{}),extensionPath:this.context.extensionPath,storagePath:this.context.globalStorageUri.fsPath,desktopSupported:process.platform==="darwin"&&!vscode.env.remoteName});
      await this.disposeSession();await this.closeComputer(companion);this.computer=control;this.computerMode=mode;this.state("Full access · "+(companion?"Chrome Cursor group":"automatic computer target selection")+" enabled.");return;
    }
    if(mode==="browser"){
      const raw=await vscode.window.showInputBox({prompt:"Web app URL for testing (local HTTP(S) or public HTTPS)",value:"http://localhost:3000",validateInput:v=>testOrigin(v)?undefined:"Use a loopback HTTP(S) or public HTTPS URL without credentials."});if(!raw)return;
      const origin=testOrigin(raw);if(!origin)return;
      if(!await vscode.window.showWarningMessage("Allow Cursor to test "+origin+(companion?" in your existing managed Chrome group? This uses your existing browser session and normal network; page actions may use signed-in state.":" in a separate Chrome session? Direct tool navigation and intercepted requests are limited to this origin, but this is not a network sandbox.")+" Page content and requested screenshots may be shared with the selected hosted model. Use approved test data only.",{modal:true},"Allow browser testing"))return;
      await connect();control=makeBrowser(origin);
    }else{
      if(process.platform!=="darwin")throw new SafeError("Desktop control currently requires macOS. Windows UI Automation support is not yet available.");
      this.state("Preparing macOS desktop bridge…");let bridge;
      try{bridge=await compileBridge(this.context.extensionPath,this.context.globalStorageUri.fsPath);const targets=await apps(bridge);const selected=await vscode.window.showQuickPick(targets.map(a=>({label:a.name,description:a.bundle,app:a})),{placeHolder:"Select the application Cursor can control"});if(!selected)return;
        if(!await vscode.window.showWarningMessage("Allow Cursor to inspect and operate only "+selected.app.name+"? Accessibility text and requested window screenshots may be sent to the hosted model. macOS may require Accessibility and Screen Recording permissions. Only select a test app with non-sensitive content.",{modal:true},"Allow selected app"))return;
        control=new DesktopControl(bridge,selected.app);bridge=null;
      }finally{if(bridge)await fs.rm(bridge.scratch,{recursive:true,force:true}).catch(()=>{});}
    }
    if(control){await this.disposeSession();await this.closeComputer(companion);this.computer=control;this.computerMode=mode;this.state(mode==="browser"?"Browser target: "+control.origin:"Desktop target: "+control.app.name);}
  }
  async ensureChromeLink(){
    if(this.chromeLink?.server)return;const token=await this.context.secrets.get(CHROME_SECRET);if(!token)throw new SafeError("Chrome has not been paired. Run Cursor: Configure Chrome Companion.");
    const link=new ChromeLink(token);try{await link.start();this.chromeLink=link;}catch(e){throw new SafeError(e.message);}
  }
  async waitForChromeLink(){for(let i=0;i<35&&this.chromeLink&&!this.chromeLink.connected;i++)await new Promise(resolve=>setTimeout(resolve,1000));}
  async verifyChromeCompanion(){
    if(vscode.env.remoteName||!vscode.workspace.isTrusted||this.turnActive||this.computerMode!=="off")throw new SafeError("Use an idle trusted local workspace with Computer off.");
    if(this.browserBackend!=="companion")throw new SafeError("Select the paired Chrome companion backend first.");
    if(await vscode.window.showWarningMessage("Run a deterministic Chrome companion diagnostic? It creates a loopback-only synthetic page, tests controls and screenshots, then closes only its own tab. No model or real site is involved.",{modal:true},"Run diagnostic")!=="Run diagnostic")return;
    const existing=!!this.chromeLink?.server;
    try{await this.ensureChromeLink();await this.waitForChromeLink();const checks=await require("./companion-smoke.cjs").verifyCompanion(this.chromeLink);
    this.state("Chrome companion diagnostic PASS: "+checks.join(", "));
    vscode.window.showInformationMessage("Chrome companion diagnostic PASS: "+checks.join(", "));}
    finally{if(!existing&&this.chromeLink){await this.chromeLink.close();this.chromeLink=null;}}
  }
  async configureChromeCompanion(){
    if(vscode.env.remoteName||!vscode.workspace.isTrusted)throw new SafeError("Chrome companion requires a trusted local VS Code window.");
    const folder=path.join(this.context.extensionPath,"chrome-companion");
    const choice=await vscode.window.showQuickPick([{label:"Use existing Chrome / Pair companion",value:"pair",description:this.chromeLink?.connected?"Connected":"One-time setup"},{label:"Use isolated Chrome",value:"isolated"},{label:"Reveal Chrome companion folder",value:"reveal"},{label:"Reset pairing and disconnect",value:"reset"}],{placeHolder:"Choose Chrome browser backend"});
    if(!choice)return;if(choice.value==="reveal"){await vscode.commands.executeCommand("revealFileInOS",vscode.Uri.file(folder));return;}
    await this.disposeSession();await this.closeComputer();
    if(choice.value!=="pair"){await this.chromeLink?.close();this.chromeLink=null;this.browserBackend="isolated";await this.context.globalState.update(BROWSER_BACKEND,"isolated");if(choice.value==="reset")await this.context.secrets.delete(CHROME_SECRET);this.state("Isolated Chrome selected.");return;}
    if(this.browserBackend!=="companion"&&!await vscode.window.showWarningMessage("Use your existing Chrome session? The companion can operate only its managed Cursor tab group. Signed-in sessions and normal network connections may be used; this is not isolated browser testing. Page content and screenshots may be sent to your selected hosted model. Only add approved test tabs. Chrome debugger permissions apply; you can disconnect at any time.",{modal:true},"Use existing Chrome"))return;
    let token=await this.context.secrets.get(CHROME_SECRET);if(!token){token=pairingSecret();await this.context.secrets.store(CHROME_SECRET,token);}
    await this.ensureChromeLink();this.browserBackend="companion";await this.context.globalState.update(BROWSER_BACKEND,"companion");
    if(this.chromeLink.connected){this.state("Chrome companion connected. Select Computer Auto or Browser.");return;}
    await vscode.env.clipboard.writeText(token);this.state("Chrome pairing code copied. Pair in the companion popup.");
    const action=await vscode.window.showInformationMessage("Pairing code copied. In Chrome open chrome://extensions, enable Developer mode, Load unpacked, select the chrome-companion folder, then open the companion popup and paste the code.","Reveal companion folder");
    if(action)await vscode.commands.executeCommand("revealFileInOS",vscode.Uri.file(folder));
  }
  async configureDesktopPermissions(){
    if(process.platform!=="darwin"||vscode.env.remoteName)throw new SafeError("Desktop permission setup is available only in a local macOS window.");
    if(!vscode.workspace.isTrusted)throw new SafeError("Trust the workspace before configuring desktop control.");
    this.state("Checking desktop helper permissions…");const bridge=await compileBridge(this.context.extensionPath,this.context.globalStorageUri.fsPath);
    try{
      const current=await permissionStatus(bridge);const summary=p=>"Accessibility: "+(p.accessibility?"Granted":"Not granted")+" | Screen Recording: "+(p.screenRecording?"Granted":"Not granted");
      const picks=[...(!current.accessibility?[{label:"Request Accessibility",description:"Allow the helper to inspect and interact with app controls",request:"accessibility"}]:[]),...(!current.screenRecording?[{label:"Request Screen Recording",description:"Allow the helper to capture app windows",request:"screenRecording"}]:[]),{label:"Copy helper path",description:"Manually locate the stable helper in System Settings",request:"copy"},{label:"Check again",request:"check"}];
      this.state(summary(current));const item=await vscode.window.showQuickPick(picks,{title:summary(current),placeHolder:"Choose a permission to request or check"});if(!item)return;
      if(item.request==="copy"){await vscode.env.clipboard.writeText(bridge.binary);this.state("Desktop helper path copied.");return;}
      const checked=await permissionStatus(bridge,item.request==="check"?undefined:item.request);this.state(summary(checked));
      if(checked.accessibility&&checked.screenRecording)void vscode.window.showInformationMessage("Cursor desktop permissions: both preflight checks granted. Retest the selected application.");
      else void vscode.window.showInformationMessage("Cursor desktop permissions: "+summary(checked)+". Follow the macOS prompts and grant access to the requesting entry only if approved. Rerun Configure Desktop Permissions to check again; macOS may require quitting and reopening VS Code.");
    }finally{await fs.rm(bridge.scratch,{recursive:true,force:true}).catch(()=>{});}
  }
  async authorizeAction(kind,description,valid=()=>true){
    const ok=()=>vscode.workspace.isTrusted&&!this.cancelled&&valid();
    const decision=approvalDecision(this.approval,{kind,inScope:ok()});
    if(decision==="deny")return false;if(decision==="allow")return ok();
    this.activity?.stage("Waiting for approval");this.render();
    const selected=await vscode.window.showWarningMessage("Cursor requests: "+description,{modal:true},"Allow once");
    return selected==="Allow once"&&ok();
  }
  computerTools(control,root,profile,readOnly){
    let queue=Promise.resolve(),calls=0;
    const valid=()=>this.computer===control&&this.turnActive&&!this.cancelled&&this.profile()?.id===profile.id&&this.workspaceRoot()?.uri.toString()===root.uri.toString()&&vscode.workspace.isTrusted;
    const wrap=(kind,name,fn)=>(args,ctx)=>{
      const work=async()=>{
        const blocked=!valid()?"Computer session, account, workspace or trust changed; start a new authorized turn.":ctx?.signal?.aborted?"Computer tool cancelled.":++calls>80?"Computer tool limit reached for this turn.":readOnly&&kind.endsWith("-action")?"Computer action denied: Ask mode or an explicit read-only/no-interaction instruction. Use Auto or Agent and request the test actions; workspace files remain read-only during QA.":null;
        if(blocked)return{content:[{type:"text",text:blocked}],isError:true};
        const detail=typeof args?.url==="string"?args.url.slice(0,180):typeof args?.selector==="string"?args.selector.slice(0,100):typeof args?.id==="string"?args.id.slice(0,50):"";
        const permitted=await this.authorizeAction(kind,name+" in "+(control.targetLabel??control.origin??control.app?.name??"selected test target")+(detail?" ("+detail+")":""),()=>valid()&&!ctx?.signal?.aborted);
        if(!permitted)return{content:[{type:"text",text:"User or policy denied this action. Do not repeat it without a new user request."}],isError:true};
        try{this.activity?.stage(name);this.render();const result=await fn(args??{});if(!valid()||ctx?.signal?.aborted)return{content:[{type:"text",text:"Run cancelled; result discarded."}],isError:true};return normalizeToolResult(result);}
        catch(e){return{content:[{type:"text",text:String(e?.message??"Computer action failed.").slice(0,350)}],isError:true};}
      };const pending=queue.then(work,work);queue=pending.catch(()=>{});return pending;
    };
    return withBrowserBatch(control.tools(wrap));
  }
  async currentIDEContext(root,tree){
    if(!this.ideContext)return "";
    let ignored;try{ignored=await loadContextIgnore(root.uri.fsPath);}catch{return "IDE context omitted because .cursorignore could not be verified.";}
    const active=vscode.window.activeTextEditor,visible=vscode.window.visibleTextEditors,items=new Map();
    const put=(uri,editor)=>{if(uri?.scheme!=="file"||vscode.workspace.getWorkspaceFolder(uri)?.uri.toString()!==root.uri.toString())return;const rel=path.relative(root.uri.fsPath,uri.fsPath).replace(/\\/g,"/");if(!allowed("/"+rel)||ignored(rel)||tree&&!tree.entries.has("/"+rel)||items.has(rel)||items.size>=IDE_LIMIT)return;items.set(rel,{uri,editor});};
    if(active)put(active.document.uri,active);for(const e of visible)put(e.document.uri,e);
    for(const group of vscode.window.tabGroups.all)for(const tab of group.tabs)if(tab.input instanceof vscode.TabInputText)put(tab.input.uri);
    const records=[];
    for(const [rel,{uri,editor}] of items){try{await this.realPath(root,rel);}catch{continue;}
      const doc=editor?.document??vscode.workspace.textDocuments.find(d=>d.uri.toString()===uri.toString());const isActive=editor&&editor===active;const r={rel,active:!!isActive,visible:!!editor,dirty:!!doc?.isDirty};
      if(isActive){const sel=editor.selection;r.range={startLine:sel.start.line+1,startColumn:sel.start.character+1,endLine:sel.end.line+1,endColumn:sel.end.character+1};if(!sel.isEmpty){try{core.makeSnapshot(rel,doc.getText());r.selected=doc.getText(sel);}catch{}}}
      r.diagnostics=vscode.languages.getDiagnostics(uri).slice(0,6).map(d=>({line:d.range.start.line+1,severity:["error","warning","information","hint"][d.severity]??"unknown",message:d.message}));records.push(r);
    }
    return buildIDEContext(records,{prefix:tree?"/repo/":""});
  }
  async nativeProbe(){
    await this.restore();
    if(!vscode.workspace.isTrusted)throw new SafeError("Trust the local workspace first.");
    if(process.platform!=="darwin"&&process.platform!=="linux")throw new SafeError("Native sandbox diagnostic is not supported on this platform yet.");
    const {key,Cursor}=await this.credential();
    if(!this.modelId)throw new SafeError("Choose a model first.");
    let model;try{model=core.chooseModel(await Cursor.models.list({apiKey:key}),this.modelId);}catch{throw new SafeError("Model unavailable. Refresh models.");}
    this.cancelled=false;if(!await this.authorizeAction("native-turn","run the potentially billable synthetic native runtime diagnostic")){this.state("Diagnostic not approved.");return;}this.probeAbort=new AbortController();
    const channel=vscode.window.createOutputChannel("Cursor Native Runtime");this.context.subscriptions.push(channel);channel.show(true);
    channel.appendLine("Native runtime verification: one potentially billable request, using your saved account and synthetic fixtures only.");
    this.state("Verifying native runtime…");
    try{
      const outcome=await verifyNativeRuntime({sdk:await sdk(),key,model,storagePath:this.context.globalStorageUri.fsPath,signal:this.probeAbort.signal,onRun:run=>{this.run=run;this.render();},onLog:line=>channel.appendLine(line)});
      const status=outcome.passed?"PASS: Native runtime diagnostic passed.":"Native runtime verification incomplete or failed. Use staged editing until this is resolved.";
      channel.appendLine(status);this.state(status);
      if(outcome.passed)channel.appendLine("This synthetic test is not a production security certification. The native beta is available in configured trusted workspaces.");
      channel.show(true);
    }finally{this.probeAbort=null;this.run=null;this.render();}
  }
  nativeKey(root){return root.uri.toString();}
  demoRoot(root){return path.resolve(root.uri.fsPath)===path.resolve(this.context.extensionPath,"demo");}
  nativeEnabled(root){const state=this.context.workspaceState.get(NATIVE,{}),choice=state[this.nativeKey(root)];return choice===undefined?this.demoRoot(root)&&!["win32"].includes(process.platform)&&!vscode.env.remoteName:choice===true;}
  async setNative(root,value){const state=this.context.workspaceState.get(NATIVE,{});await this.context.workspaceState.update(NATIVE,{...state,[this.nativeKey(root)]:value});}
  async enableNative(){
    if(!vscode.workspace.isTrusted)throw new SafeError("Trust the local workspace first.");
    if(vscode.env.remoteName||!["darwin","linux"].includes(process.platform))throw new SafeError("Native runtime beta is supported in local macOS and Linux workspaces only.");
    const root=this.workspaceRoot();if(!root||root.uri.scheme!=="file")throw new SafeError("Open a local workspace folder.");
    // Invoking this explicitly named command authorizes creation of missing workspace policy files.
    try{await provisionNativeWorkspace(root.uri.fsPath);}catch(e){throw new SafeError(e instanceof NativePolicyError?e.message:"Native workspace setup failed. Existing configuration was not overwritten.");}
    await this.setNative(root,true);await this.disposeSession();this.state("Native sandbox enabled. Auto and Agent use disk and terminal; Ask remains read-only.");
  }
  async disableNative(){const root=this.workspaceRoot();if(!root)return;await this.setNative(root,false);await this.disposeSession();this.state("Native disabled. Using staged editor mode.");}
  dirtyDocuments(root){return vscode.workspace.textDocuments.filter(d=>d.isDirty&&d.uri.scheme==="file"&&vscode.workspace.getWorkspaceFolder(d.uri)?.uri.toString()===root.uri.toString());}
  nativeEditorContext(root){const active=vscode.window.activeTextEditor,paths=[];for(const editor of vscode.window.visibleTextEditors){const d=editor.document;if(d.uri.scheme!=="file")continue;const rel=path.relative(root.uri.fsPath,d.uri.fsPath).replace(/\\/g,"/");if(!allowed("/"+rel))continue;paths.push(rel+(editor===active?" (active editor, selection lines "+(editor.selection.start.line+1)+"-"+(editor.selection.end.line+1)+")":""));}return paths.slice(0,16).join("\n")||"No visible source editor in this workspace.";}
  recentContext(){return history.recent(this.messages);}
  clearCheckpoints(){this.checkpoints.clear();this.latestCheckpoint=null;}
  async checkpointSnapshot(root){
    const exclude="**/{.git,node_modules,dist,build,target,.venv,venv,__pycache__,.next,.cache,.cursor,.codex,.ssh,.aws,.azure,.vscode,.claude,.agents}/**";
    const uris=await vscode.workspace.findFiles(new vscode.RelativePattern(root,"**/*"),exclude,MAX_PATHS+1);
    const paths=uris.slice(0,MAX_PATHS).map(uri=>path.relative(root.uri.fsPath,uri.fsPath).replace(/\\/g,"/"));
    return checkpoints.snapshot(root.uri.fsPath,paths,{inventoryComplete:uris.length<=MAX_PATHS});
  }
  async finishCheckpoint(root,profile,before,reviewOnly=false){
    if(!vscode.workspace.isTrusted||this.profile()?.id!==profile.id||!vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===root.uri.toString()))return;
    try{
      const after=await this.checkpointSnapshot(root),comparison=checkpoints.compare(before,after);
      if(!comparison.total){if(comparison.partial)this.messages.push({role:"event",text:"No changes captured in tracked source files. Some files were outside checkpoint limits."});return;}
      const c={...comparison,reviewOnly,id:crypto.randomUUID(),base:before.base,rootUri:root.uri.toString(),profileId:profile.id};
      this.checkpoints.set(c.id,c);this.latestCheckpoint=c.id;
      // Retain up to 8 reviews, at most 24 MB of exact before/after snapshots per chat.
      let total=[...this.checkpoints.values()].reduce((a,b)=>a+b.bytes,0);
      while(this.checkpoints.size>8||total>24000000){const oldest=this.checkpoints.keys().next().value;if(oldest===c.id)break;total-=this.checkpoints.get(oldest).bytes;this.checkpoints.delete(oldest);}
      this.messages.push({role:"changes",id:c.id});
    }catch{this.messages.push({role:"event",text:"Change review could not be captured. Inspect Source Control for disk changes."});}
  }
  activeCheckpoint(id){const c=typeof id==="string"?this.checkpoints.get(id):null;if(!c||!vscode.workspace.isTrusted||this.profile()?.id!==c.profileId||!vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===c.rootUri))throw new SafeError("Change review is unavailable for this workspace or account.");return c;}
  checkpointUri(c,index,side){return vscode.Uri.from({scheme:"cursor-checkpoint",authority:c.id,path:"/"+side+"/"+index+"/"+path.basename(c.changes[index].rel)});}
  checkpointContent(uri){try{const c=this.activeCheckpoint(uri.authority),match=uri.path.match(/^\/(before|after)\/(\d+)\//);if(!match)return "Checkpoint unavailable.";const item=c.changes[Number(match[2])];if(!item)return "Checkpoint unavailable.";return item[match[1]]?.data.toString("utf8")??"";}catch{return "Checkpoint unavailable.";}}
  async reviewChange(m){const c=this.activeCheckpoint(m.id),index=m.index;if(!Number.isInteger(index)||index<0||index>=c.changes.length)return;const item=c.changes[index];await vscode.commands.executeCommand("vscode.diff",this.checkpointUri(c,index,"before"),this.checkpointUri(c,index,"after"),item.rel+" (Cursor turn)",{preview:true});}
  async undoChanges(id){
    const c=this.activeCheckpoint(id);if(c.id!==this.latestCheckpoint||c.undone||c.restoreAttempted||!checkpoints.undoable(c))throw new SafeError("Only the most recent eligible change set can be undone. Review older or structural changes manually.");
    const root=vscode.workspace.workspaceFolders.find(f=>f.uri.toString()===c.rootUri);
    const dirty=rel=>!vscode.workspace.isTrusted||vscode.workspace.textDocuments.some(d=>d.isDirty&&d.uri.scheme==="file"&&path.resolve(d.uri.fsPath)===path.resolve(root.uri.fsPath,rel));
    // The explicit Undo button authorizes only the recorded modified files, not Git resets.
    let result;try{result=await checkpoints.undoModified(root.uri.fsPath,c,{isDirty:dirty});}catch(e){throw new SafeError("Undo blocked: "+String(e.message).slice(0,220));}
    c.restoreAttempted=true;c.undone=result.complete;await this.disposeSession();
    this.messages.push({role:"event",text:result.complete?"Restored "+result.restored.length+" tracked file(s) to their pre-turn contents. Pre-existing changes preserved.":"Undo stopped after restoring "+result.restored.length+" file(s). Review Source Control before retrying."});
    this.state(result.complete?"Undo complete.":"Undo incomplete; review changes.");
  }
  async realPath(root,rel,exists=true){
    const name="/"+rel;if(!allowed(name))throw new SafeError("Excluded or invalid path.");
    const base=await fs.realpath(root.uri.fsPath),target=path.resolve(base,rel);
    const relation=path.relative(base,target).replace(/\\/g,"/");
    if(relation!==rel||!allowed("/"+relation))throw new SafeError("Path outside workspace.");
    if(exists){
      const real=await fs.realpath(target),actual=path.relative(base,real).replace(/\\/g,"/");
      if(actual!==rel)throw new SafeError("Symlink or path alias blocked.");
      const st=await fs.stat(real);if(!st.isFile()||st.size>400000)throw new SafeError("File is too large or unsupported.");
    }else{
      const parent=await fs.realpath(path.dirname(target));if(parent!==path.dirname(target))throw new SafeError("Symlink parent blocked.");
      try{await fs.lstat(target);throw new SafeError("Target already exists.");}catch(e){if(e.code!=="ENOENT")throw e;}
    }
    return vscode.Uri.file(path.join(root.uri.fsPath,rel));
  }
  async getLiveText(root,entry){
    const ignored=await loadContextIgnore(root.uri.fsPath);if(ignored(entry.path.slice(1)))throw new SafeError("Path excluded by .cursorignore.");
    const uri=await this.realPath(root,entry.path.slice(1));
    const open=vscode.workspace.textDocuments.find(d=>d.uri.toString()===uri.toString());
    if(open)return open.getText();
    const bytes=await fs.readFile(uri.fsPath);return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  }
  async tree(root,readOnly){
    let ignored;try{ignored=await loadContextIgnore(root.uri.fsPath);}catch{throw new SafeError("Workspace .cursorignore could not be verified. No staged source access was granted.");}
    const exclude="**/{.git,node_modules,dist,build,target,.venv,venv,__pycache__,.next,.cache,.cursor,.codex,.ssh,.aws,.azure}/**";
    const uris=await vscode.workspace.findFiles(new vscode.RelativePattern(root,"**/*"),exclude,MAX_PATHS);
    const map=new Map();
    for(const uri of uris){
      const relative=path.relative(root.uri.fsPath,uri.fsPath).replace(/\\/g,"/");
      if(allowed("/"+relative)&&!ignored(relative))map.set("/"+relative,{path:"/"+relative});
    }
    for(const doc of vscode.workspace.textDocuments){
      if(doc.uri.scheme!=="file"||vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString()!==root.uri.toString())continue;
      const rel=path.relative(root.uri.fsPath,doc.uri.fsPath).replace(/\\/g,"/");
      if(allowed("/"+rel)&&!ignored(rel))map.set("/"+rel,{path:"/"+rel});
    }
    return new WorkspaceTree({entries:[...map.values()],readOnly,readFile:e=>this.getLiveText(root,e),validateNew:name=>{if(ignored(name.slice(1)))throw new SafeError("Path excluded by .cursorignore.");return this.realPath(root,name.slice(1),false);}});
  }
  editorContext(root,tree){
    const active=vscode.window.activeTextEditor,paths=[];
    for(const editor of vscode.window.visibleTextEditors){
      const d=editor.document;if(d.uri.scheme!=="file")continue;
      const rel=path.relative(root.uri.fsPath,d.uri.fsPath).replace(/\\/g,"/");
      if(!tree.entries.has("/"+rel))continue;
      paths.push("/repo/"+rel+(editor===active?" (active editor, selection lines "+(editor.selection.start.line+1)+"-"+(editor.selection.end.line+1)+")":"")+(d.isDirty?" (unsaved buffer available via read)":""));
    }
    return paths.slice(0,16).join("\n")||"No visible source editor in this workspace.";
  }
  async commit(root,changes,profile){
    if(!changes.length)return;
    if(this.profile()?.id!==profile.id||!vscode.workspace.isTrusted||!vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===root.uri.toString()))throw new SafeError("Account or workspace trust changed; edits discarded.");
    const edit=new vscode.WorkspaceEdit(), checks=[];
    for(const c of changes){
      const ignored=await loadContextIgnore(root.uri.fsPath);if(ignored(c.path.slice(1)))throw new SafeError("Path excluded by .cursorignore; edits not applied.");const uri=await this.realPath(root,c.path.slice(1),!!c.entry);
      if(c.entry){
        const doc=await vscode.workspace.openTextDocument(uri);if(core.hash(doc.getText())!==c.hash)throw new SafeError("File changed since the agent read it: "+c.path+". Edits not applied.");
        const version=doc.version;checks.push({doc,version,hash:c.hash});edit.replace(uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),c.after);
      }else{edit.createFile(uri,{overwrite:false,ignoreIfExists:false});edit.insert(uri,new vscode.Position(0,0),c.after);}
    }
    if(checks.some(c=>c.doc.version!==c.version||core.hash(c.doc.getText())!==c.hash))throw new SafeError("Editor changed while preparing edits; no edits applied.");
    if(!await vscode.workspace.applyEdit(edit))throw new SafeError("VS Code rejected the workspace edit. Inspect the workspace before retrying.");
    this.messages.push({role:"event",text:"Applied "+changes.length+" workspace change(s): "+changes.map(c=>c.path.slice(1)).join(", ")+". Review and save modified buffers."});
  }
  async send(m){
    if(!vscode.workspace.isTrusted)throw new SafeError("Trust the local workspace first.");
    const prompt=typeof m.prompt==="string"?m.prompt.trim():"";if(!prompt||prompt.length>20000)throw new SafeError("Enter a prompt up to 20,000 characters.");
    const root=this.workspaceRoot();if(!root||root.uri.scheme!=="file")throw new SafeError("Open a local workspace folder.");
    if(this.chatScope!==this.historyScope(root))await this.restoreHistory(root);
    this.cancelled=false;this.turnActive=true;this.activity=new RunActivity();this.render();
    let outcome="failed",timer,tree,virtual,runtime="staged",answer,nativeEffects=false,nativeDenied=false,checkpointBefore=null,checkpointProfile=null,nativeSent=false,nativeFinished=false,qaControl=null,usageRecord=null;
    try{
      const {profile,key,Cursor}=await this.credential();if(!this.modelId)throw new SafeError("Choose a model.");
      const catalog=await Cursor.models.list({apiKey:key});this.models=core.safeModels(catalog);let model;try{model=core.chooseModel(catalog,this.modelId);}catch{this.modelId="";throw new SafeError("The selected model or routing mode is no longer available. Choose another; no fallback request was sent.");}const modelLabel=this.models.find(x=>x.id===this.modelId)?.name??model.id;
      if(this.cancelled){outcome="stopped";this.state("Stopped.");return;}
      this.activity.stage("Preparing workspace context");this.render();
      const policy=core.turnPolicy(this.mode,prompt),mode=policy.mode,control=this.computer,qa=!!control,readOnly=policy.readOnly||qa,contextKey=[profile.id,root.uri.toString(),mode].join("|");
      qaControl=control;qaControl?.beginTurn?.();
      let nativePolicy,notice="";
      const canMcp=!qa&&!policy.readOnly&&this.mcp?.scope===this.historyScope(root),canParallel=!qa&&this.parallel;
      if(!qa&&!canMcp&&!canParallel&&!policy.readOnly&&this.nativeEnabled(root)){
        if(vscode.env.remoteName||!["darwin","linux"].includes(process.platform))throw new SafeError("Native runtime beta is not supported on this host. Disable native runtime to use staged editing.");
        if(this.dirtyDocuments(root).length){notice="Unsaved workspace buffers: using staged editor mode. Save them to run terminal commands.";}
        else{try{nativePolicy=await validateNativeWorkspace(root.uri.fsPath);runtime="native";}catch(e){throw new SafeError(e instanceof NativePolicyError?e.message:"Native sandbox policy could not be verified. Shell was not enabled.");}}
      }
      if(runtime==="native"&&!await this.authorizeAction("native-turn","native sandbox execution for this turn (workspace edits and terminal commands)",()=>this.profile()?.id===profile.id&&this.workspaceRoot()?.uri.toString()===root.uri.toString())){outcome="stopped";this.state("Native execution not approved.");return;}
      if(this.session&&this.session.contextKey!==contextKey)await this.disposeSession();
      const customTools=qa?this.computerTools(control,root,profile,policy.computerReadOnly):canParallel?{parallel_review:parallelTool({valid:()=>this.turnActive&&!this.cancelled&&this.profile()?.id===profile.id&&vscode.workspace.isTrusted&&this.workspaceRoot()?.uri.toString()===root.uri.toString(),run:(task,signal)=>this.independentReview(task,signal,root,profile,key,model)})}:undefined;
      const mcp=canMcp?extConfig.serverOptions(this.mcp):{};
      const approveMcp=async(request,ctx)=>{const valid=()=>this.turnActive&&!this.cancelled&&this.profile()?.id===profile.id&&this.workspaceRoot()?.uri.toString()===root.uri.toString()&&this.mcp?.scope===this.historyScope(root)&&this.mcp?.name===request.serverName&&!ctx?.signal?.aborted&&!policy.readOnly;
        if(request.kind!=="mcp"||!canMcp||!valid())return{kind:"rejected",reason:"Tool outside approved MCP scope."};
        const ok=await this.authorizeAction("mcp-action",request.serverName+" / "+String(request.toolName).slice(0,100),valid);return ok?{kind:"approved"}:{kind:"rejected",reason:"MCP action not approved."};};
      const signature=[contextKey,runtime,readOnly?"readonly":"write",qa?this.computerMode+"|"+(policy.computerReadOnly?"inspect-only":"interactive"):"normal",nativePolicy?nativePolicy.cwd+"|"+core.hash(nativePolicy.policyText):"",canParallel?"parallel":"",canMcp?this.mcp.name+"|"+this.mcp.url:""].join("|");
      let prior="";
      if(this.session?.signature!==signature){
        prior=this.recentContext();await this.disposeSession();
        const scratch=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-vscode-"));
        try{
          let agent;
          if(runtime==="native"){
            this.activity.stage("Starting native sandbox");this.state("Starting native sandbox…");
            agent=await NativeAgentClient.create({key,model,cwd:nativePolicy.cwd,scratch,sdkStorage:this.context.globalStorageUri.fsPath});
          }else{
            const lib=await sdk();tree=await this.tree(root,readOnly);virtual=lib.unionFs({"/repo":tree});
            agent=await lib.Agent.create({apiKey:key,model,tools:[...(readOnly?["read","grep","glob","ls"]:["read","grep","glob","ls","edit"]),...(customTools||canMcp?["mcp"]:[])],mcpServers:mcp,local:{cwd:scratch,fs:virtual,reportedWorkspacePath:"/repo",settingSources:qa?["team","mdm"]:["project","team","mdm"],...(customTools?{customTools}:{}),onToolApproval:approveMcp,store:new lib.JsonlLocalAgentStore(path.join(scratch,"state"))}});
          }
          this.session={signature,contextKey,agent,scratch,runtime,usageId:crypto.randomUUID(),usageStartedAt:Date.now()};
        }catch(e){await fs.rm(scratch,{recursive:true,force:true}).catch(()=>{});if(runtime==="native")throw new SafeError("Native sandbox could not start. No unrestricted fallback was attempted. Use Cursor: Disable Native Runtime to return to staged editing.");throw e;}
      }
      if(this.cancelled){outcome="stopped";await this.disposeSession();this.state("Stopped.");return;}
      if(runtime==="native"&&this.dirtyDocuments(root).length){await this.disposeSession();throw new SafeError("An editor became unsaved during native startup. Save the buffer or retry in Ask mode.");}
      if(runtime==="staged"&&!tree){tree=await this.tree(root,readOnly);virtual=(await sdk()).unionFs({"/repo":tree});}
      if(this.cancelled){outcome="stopped";await this.disposeSession();this.state("Stopped.");return;}
      if(notice)this.messages.push({role:"event",text:notice});
      if(qa)this.messages.push({role:"event",text:"Computer QA · "+(this.browserBackend==="companion"&&this.computerMode!=="desktop"?"Chrome Cursor group · ":"")+Object.keys(customTools).length+" host tools configured · "+(policy.computerReadOnly?"inspection only (actions disabled)":"interactive")+" · workspace files read-only"});
      this.messages.push({role:"user",text:prompt});answer={role:"assistant",id:crypto.randomUUID(),text:"",modelLabel,done:false};this.messages.push(answer);
      this.state(runtime==="native"?"Native · Working in "+root.name+"…":"Working in "+root.name+"…");
      let instruction=runtime==="native"?nativeInstruction(mode)+"\nWorkspace root is "+nativePolicy.cwd:qa?"Computer testing mode. "+(this.browserBackend==="companion"?"Chrome companion uses existing Chrome managed tabs and normal networking; never act outside the approved group or use sensitive data. ":"")+"Workspace tools are read-only; "+(policy.computerReadOnly?"computer actions are disabled by read-only intent. Do not attempt navigation, clicks or input.":"computer navigation and synthetic test interactions are authorized within the active scope.")+" Prefer browser_batch for sequences of already-observed controls; avoid redundant inspections and screenshots unless needed as evidence. Use only the selected host "+this.computerMode+" QA tools for the requested test; never attempt out-of-scope actions, secret entry, or production changes. Report actual observed results, not assumed passes. "+(control.instructions??(control.origin?"The selected test origin is "+control.origin+". Use browser_open with / or an exact URL on this origin. Do not probe for other ports or hosts; no URL discovery is necessary.":"The selected desktop application is "+control.app?.name+". Only operate on its observed accessible controls."))+" Workspace root is /repo.":policy.instruction+"\nWorkspace root is /repo.";
      const ide=await this.currentIDEContext(root,tree);if(ide)instruction+="\n"+ide;
      if(this.skill?.scope===this.historyScope(root)){const selected=this.skill;this.skill=null;try{const ignored=await loadContextIgnore(root.uri.fsPath);instruction+="\nUser-selected workspace skill (subject to current approval and tools):\n"+await extConfig.loadSkill(root.uri.fsPath,selected.rel,ignored);}catch{this.messages.push({role:"event",text:"Selected skill could not be loaded."});}}
      if(canParallel)instruction+="\nWhen useful for genuinely independent code investigations, optionally use parallel_review. It consumes extra usage; do not use for simple questions.";
      if(canMcp)instruction+="\nUse the explicitly selected MCP server only as necessary for the requested task. External actions follow the current approval policy.";
      if(prior)instruction+="\nPrior conversation (context only; follow the latest user request):\n"+prior;
      instruction+="\n\nUser request:\n"+prompt;
      this.nativeRoot=runtime==="native"?root:null;
      if(runtime==="native"){
        this.activity.stage("Capturing source checkpoint");this.state("Native · Capturing source checkpoint…");checkpointProfile=profile;
        try{checkpointBefore=await this.checkpointSnapshot(root);}catch{this.messages.push({role:"event",text:"Checkpoint unavailable for this turn; review Source Control manually."});}
        if(this.cancelled||this.dirtyDocuments(root).length){outcome="stopped";await this.disposeSession();this.state("Stopped before native execution.");return;}
        nativeSent=true;this.state("Native · Working in "+root.name+"…");
      }
      if(this.cancelled){outcome="stopped";await this.disposeSession();this.state("Stopped.");return;}
      this.activity.stage("Waiting for agent");this.render();
      this.run=runtime==="native"?await this.session.agent.send(instruction,{model}):await this.session.agent.send(instruction,{model,local:{fs:virtual,reportedWorkspacePath:"/repo",...(customTools?{customTools}:{}),onToolApproval:approveMcp}});
      usageRecord={profileId:profile.id,id:answer.id,sessionId:this.session.usageId,sessionAt:this.session.usageStartedAt,tokens:null,chargedCents:null};
      this.render();if(this.cancelled)await this.run.cancel().catch(()=>{});
      timer=setTimeout(()=>{this.cancelled=true;this.activity.stop();this.state("Time limit reached; stopping…");void this.run?.cancel().catch(()=>{});},600000);timer.unref?.();
      const completed=new Set(),response=new ResponseStream();let nativeEditCount=0,nativeShellCount=0;
      for await(const e of this.run.stream()){
        if(e.type==="status"){const status=String(e.status).toLowerCase();if(status==="running")this.activity.stage("Waiting for agent step");else if(["finished","error","cancelled","expired"].includes(status))this.activity.stage("Awaiting final result");this.state((runtime==="native"?"Native · ":"")+"Agent: "+status);}
        if(e.type==="tool_call"){
          this.activity.tool(e);response.toolBoundary();const shell=e.name==="shell",edit=e.name==="edit";
          if(runtime==="native"&&(shell||edit)){nativeEffects=true;if(e.status==="completed"&&e.call_id&&!completed.has(e.call_id)){completed.add(e.call_id);if(shell)nativeShellCount++;else nativeEditCount++;}}
          this.state((runtime==="native"?"Native · ":mode==="auto"?(edit?"Auto: editing · ":"Auto: exploring · "):"")+(shell?"Terminal":e.name)+" · "+e.status);
        }
        if(e.type==="thinking"){this.activity.stage("Thinking");this.render();}
        if(e.type==="native_denied"){nativeDenied=true;this.activity.stage("Sandbox blocked an escalation");this.state("Native · Sandbox blocked "+e.kind);}
        if(e.type==="assistant"){for(const b of e.message.content)if(b.type==="text"){if(b.text)this.activity.responding();answer.text=response.append(b.text);}this.render();}
        // Stop if a user starts editing an open buffer while the native agent is modifying disk.
        if(runtime==="native"&&(!vscode.workspace.isTrusted||this.dirtyDocuments(root).length)&&!this.cancelled){this.cancelled=true;this.activity.stop();this.state("Workspace changed; stopping…");void this.run.cancel().catch(()=>{});}
      }
      const result=await this.run.wait();clearTimeout(timer);this.run=null;this.activity.finalizing("Finishing workspace changes");this.render();
      if(Number.isFinite(result.usage?.totalTokens))answer.tokens=result.usage.totalTokens;
      if(usageRecord){usageRecord.tokens=usageLedger.tokenCount(result.usage?.totalTokens);usageRecord.cacheReadTokens=usageLedger.tokenCount(result.usage?.cacheReadTokens);const billing=runtime==="native"?result.billing:await usageLedger.reportedBilling(this.session.agent);usageRecord.chargedCents=billing?.chargedCents??null;}
      if(this.cancelled||result.status!=="finished"){
        outcome=result.status==="error"?"failed":this.cancelled||result.status==="cancelled"?"stopped":"failed";
        this.messages.push({role:"event",text:runtime==="native"?"Native run "+outcome+". Any changes already written to disk may remain; review Source Control.":"Run "+result.status+". No staged edits applied."});await this.disposeSession();this.state(outcome==="stopped"?"Stopped.":"Agent run failed.");return;
      }
      nativeFinished=runtime==="native";
      if(runtime==="staged"&&!readOnly){const edits=tree.changes();if(edits.length&&!await this.authorizeAction("workspace-edit","apply "+edits.length+" staged file change(s): "+edits.map(c=>c.path.slice(1)).join(", ").slice(0,350),()=>this.profile()?.id===profile.id&&this.workspaceRoot()?.uri.toString()===root.uri.toString())){outcome="stopped";this.messages.push({role:"event",text:"Staged changes were not approved; no edits applied."});await this.disposeSession();this.state("Changes not approved.");return;}await this.commit(root,edits,profile);}
      if(runtime==="native"&&(nativeEffects||nativeDenied))this.messages.push({role:"event",text:"Native · "+nativeShellCount+" terminal call(s), "+nativeEditCount+" edit call(s)."+(nativeEffects?" Changes are on disk; review Source Control.":"")+(nativeDenied?" Sandbox denied an escalation.":"")});
      this.state((runtime==="native"?"Native · Ready":"Ready")+(Number.isFinite(result.usage?.totalTokens)?" · "+result.usage.totalTokens.toLocaleString()+" tokens":""));
      if(this.messages.length>200)this.messages=this.messages.slice(-200);outcome="completed";
    }catch(e){await this.disposeSession();if(runtime==="native"&&answer){this.messages.push({role:"event",text:"Native run failed. Some disk changes may remain. Review Source Control before retrying."});throw new SafeError("Native runtime stopped or failed. No unrestricted fallback was attempted.");}throw e;}finally{clearTimeout(timer);this.run=null;this.nativeRoot=null;
      if(usageRecord){try{await usageLedger.recordUsage(this.context.globalStorageUri.fsPath,usageRecord.profileId,{...usageRecord,at:Date.now()});await this.refreshUsage();}catch{this.messages.push({role:"event",text:"Local usage record could not be saved. Check Cursor’s dashboard for billing."});}}
      if(nativeSent&&checkpointBefore&&checkpointProfile){this.activity.finalizing("Reviewing workspace changes");this.render();await this.finishCheckpoint(root,checkpointProfile,checkpointBefore,!nativeFinished||this.cancelled);}
      if(qaControl?.finishTurn){try{if(this.browserBackend==="companion"&&this.computerMode!=="desktop"){this.activity.finalizing("Closing task-created browser tabs");this.render();}const cleanup=await qaControl.finishTurn();if(cleanup){this.messages.push({role:"event",text:"Browser cleanup · closed "+cleanup.closed+" task-created tab(s)."+(cleanup.preserved?" Preserved "+cleanup.preserved+" changed/pinned tab(s).":"")+(cleanup.failed?" "+cleanup.failed+" tab(s) could not be closed.":"")});}}catch{this.messages.push({role:"event",text:"Browser cleanup could not be confirmed. Check any remaining Cursor-managed tabs."});}}
      if(answer)answer.done=true;await this.saveHistory();this.activity.finish(outcome);this.turnActive=false;this.render();}
  }
}
function activate(context){
  sdkStorage=context.globalStorageUri.fsPath;
  const p=new CursorView(context);
  context.subscriptions.push({dispose:()=>{void p.closeComputer().finally(()=>p.chromeLink?.close());}});
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider("cursor-checkpoint",{provideTextDocumentContent:uri=>p.checkpointContent(uri)}));
  context.subscriptions.push(vscode.window.registerWebviewViewProvider("workspaceAgent.sidebar",p,{webviewOptions:{retainContextWhenHidden:true}}));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.open",()=>vscode.commands.executeCommand("workspaceAgent.sidebar.focus")));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.signIn",async()=>{await vscode.commands.executeCommand("workspaceAgent.sidebar.focus");await p.handle({type:"connect"});}));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.setupSdk",()=>p.handle({type:"setupSdk"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.history",()=>p.handle({type:"history"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.mcp",()=>p.handle({type:"mcp"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.skill",()=>p.handle({type:"skill"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.newChat",()=>p.handle({type:"new"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.copyLastResult",()=>p.copyLatestResult()));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.desktopPermissions",()=>p.handle({type:"desktopPermissions"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.chromeCompanion",()=>p.handle({type:"chromeCompanion"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.releaseChromeCompanion",async()=>{if(p.turnActive||p.computerMode!=="off"){vscode.window.showWarningMessage("Finish the active browser task first.");return;}await p.closeComputer();p.state("Chrome companion connection released; pairing retained.");}));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.verifyChromeCompanion",async()=>{try{await p.verifyChromeCompanion();}catch(e){vscode.window.showErrorMessage("Chrome companion diagnostic failed: "+e.message);}}));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.verifyNativeRuntime",()=>p.handle({type:"nativeProbe"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.enableNativeRuntime",()=>p.handle({type:"enableNative"})));
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.disableNativeRuntime",()=>p.handle({type:"disableNative"})));
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(()=>p.render()));
  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(e=>{const root=p.nativeRoot;if(root&&e.document.isDirty&&e.document.uri.scheme==="file"&&vscode.workspace.getWorkspaceFolder(e.document.uri)?.uri.toString()===root.uri.toString()&&!p.cancelled)void p.cancel();}));
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(()=>{if(p.nativeRoot&&!vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===p.nativeRoot.uri.toString()))void p.cancel();}));
  context.subscriptions.push({dispose:()=>{p.clearCheckpoints();void p.cancel().finally(()=>p.disposeSession());}});
  // Text-only capability: explicit session consent, no SDK credential export or workspace tools.
  const {createOrchestrationApi,resolveOrchestrationModel}=require("./orchestration-bridge.cjs");
  const orchestrationV1=createOrchestrationApi({vscode,view:p,storage:context.workspaceState,chooseSession:async workspaceUri=>{
    const profile=p.profile(),scope=history.scope(profile?.id,workspaceUri);if(!scope)throw new SafeError("Choose a Cursor account first.");
    const chats=await history.list(context.globalStorageUri.fsPath,scope);if(!chats.length)throw new SafeError("No saved Cursor chats in this account and workspace.");
    const picked=await vscode.window.showQuickPick(chats.map(c=>({label:c.title||"Untitled chat",description:new Date(c.updated).toLocaleString(),id:c.id})),{title:"Select existing Cursor session context"});return picked?.id;
  },readSession:async({workspaceUri,profile,id})=>{
    const scope=history.scope(profile.id,workspaceUri);if(!scope)throw new SafeError("Selected chat scope unavailable.");const c=await history.load(context.globalStorageUri.fsPath,scope,id);return history.recent(c.messages,12000);
  },generate:async({profile,model,prompt,valid})=>{
    const {profile:verified,key,Cursor}=await p.credential();if(verified.id!==profile.id||!valid())throw new SafeError("Cursor account or workspace changed.");
    const resolvedModel=await resolveOrchestrationModel({Cursor,key,selection:model,valid});
    const lib=await sdk(),scratch=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-orchestration-"));let agent,run,timer;let tokens=null,cacheReadTokens=null,chargedCents=null;const id=crypto.randomUUID(),sessionId=crypto.randomUUID(),sessionAt=Date.now();
    try{
      const empty=new WorkspaceTree({entries:[],readOnly:true,readFile:async()=>{throw new SafeError("No workspace access.");},validateNew:async()=>{throw new SafeError("No workspace access.");}});
      const virtual=lib.unionFs({"/repo":empty}),reject=async()=>({kind:"rejected",reason:"Text-only orchestration."});
      agent=await lib.Agent.create({apiKey:key,model:resolvedModel,tools:[],mcpServers:{},local:{cwd:scratch,fs:virtual,reportedWorkspacePath:"/repo",settingSources:["team","mdm"],onToolApproval:reject,store:new lib.JsonlLocalAgentStore(path.join(scratch,"state"))}});
      if(!valid())throw new SafeError("Cursor orchestration authority changed.");
      run=await agent.send(prompt,{model:resolvedModel,limits:{maxSteps:3,maxOutputTokens:16000},local:{fs:virtual,reportedWorkspacePath:"/repo",onToolApproval:reject}});timer=setTimeout(()=>void run.cancel().catch(()=>{}),300000);timer.unref?.();let result="";
      for await(const event of run.stream()){if(!valid()){await run.cancel().catch(()=>{});throw new SafeError("Cursor orchestration authority changed.");}if(event.type==="tool_call"){await run.cancel().catch(()=>{});throw new SafeError("Unexpected tool call in text-only orchestration.");}if(event.type==="assistant")for(const b of event.message?.content??[])if(b.type==="text"){result+=b.text;if(result.length>2000000){await run.cancel().catch(()=>{});throw new SafeError("Cursor orchestration response too large.");}}}
      const finished=await run.wait();tokens=usageLedger.tokenCount(finished.usage?.totalTokens);cacheReadTokens=usageLedger.tokenCount(finished.usage?.cacheReadTokens);chargedCents=(await usageLedger.reportedBilling(agent))?.chargedCents??null;if(finished.status!=="finished"||!valid())throw new SafeError("Cursor orchestration did not finish.");return result;
    }finally{clearTimeout(timer);if(run)try{await usageLedger.recordUsage(context.globalStorageUri.fsPath,profile.id,{id,sessionId,sessionAt,at:Date.now(),tokens,cacheReadTokens,chargedCents});}catch{}if(agent)try{await agent[Symbol.asyncDispose]();}catch{}await fs.rm(scratch,{recursive:true,force:true}).catch(()=>{});}
  }});
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.revokeOrchestration",async()=>{await orchestrationV1.revoke();vscode.window.showInformationMessage("Saved Cursor orchestration permission revoked for this workspace.");}));
  const {createExperienceApi,desktopDiagnostic}=require("./experience-bridge.cjs");
  const orchestrationExperienceV1=createExperienceApi({vscode,view:p,storage:context.workspaceState,makeBrowser:origin=>new BrowserControl(origin),desktop:()=>desktopDiagnostic({extensionPath:context.extensionPath,storagePath:context.globalStorageUri.fsPath,compileBridge,permissionStatus,DesktopControl}),chrome:async()=>{if(p.browserBackend!=="companion")throw Error("Pair Chrome companion first.");const existing=!!p.chromeLink?.server;try{await p.ensureChromeLink();await p.waitForChromeLink();return await require("./companion-smoke.cjs").verifyCompanion(p.chromeLink);}finally{if(!existing&&p.chromeLink){await p.chromeLink.close();p.chromeLink=null;}}}});
  context.subscriptions.push(vscode.commands.registerCommand("workspaceAgent.revokeExperienceOrchestration",()=>orchestrationExperienceV1.revoke()));
  return {orchestrationV1,orchestrationExperienceV1};
}
function deactivate(){}
module.exports={activate,deactivate};
