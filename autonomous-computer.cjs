"use strict";
const fs=require("node:fs/promises"),{randomUUID}=require("node:crypto");
const {BrowserControl,testOrigin,resolveTestURL,descriptor}=require("./browser-control.cjs");
const {DesktopControl,compileBridge,apps,safeApp}=require("./desktop-control.cjs");
const str={type:"string"},num={type:"integer"};
class AutonomousComputerControl{
 constructor({mode="auto",extensionPath,storagePath,desktopSupported=process.platform==="darwin",makeBrowser=origin=>new BrowserControl(origin,{allowPublic:true}),listManagedTabs=null,companion=false,makeBridge=compileBridge,listApps=apps,makeDesktop=(bridge,app)=>new DesktopControl(bridge,app,{ownsScratch:false})}={}){
  if(!["auto","browser","desktop"].includes(mode)||mode==="desktop"&&!desktopSupported)throw Error("Unsupported automatic computer mode.");
  this.mode=mode;this.extensionPath=extensionPath;this.storagePath=storagePath;this.desktopSupported=desktopSupported;this.makeBrowser=makeBrowser;this.listManagedTabs=listManagedTabs;this.companion=companion;this.makeBridge=makeBridge;this.listApps=listApps;this.makeDesktop=makeDesktop;this.browser=null;this.desktop=null;this.bridge=null;this.closed=false;this.autonomous=true;this.turn=randomUUID();
 }
 get origin(){return this.browser?.origin;}
 get app(){return this.desktop?.app;}
 get targetLabel(){return [this.origin,this.app?.name].filter(Boolean).join(" · ")||"Automatic target selection";}
 get instructions(){return "Full access computer QA. Select targets yourself with the available tools; never ask the user to select an app or test origin when discoverable from the request or workspace. Browser URLs can be HTTP(S) loopback or public HTTPS cloud/web endpoints with "+(this.companion?"the existing Chrome Cursor group and normal networking. List managed tabs and reuse matching tabs, or explicitly pass reuse false to create a separate tab. Dependencies are loaded by normal Chrome networking; do not invoke dependency admission.":"an isolated test profile.")+" Use browser_open with the requested or discovered app URL, then origin-relative paths. "+(this.companion?"Do not request access to cookies, credentials, unrelated tabs or private pages. Your approved group is not an isolated browser.":"If required public API/CDN requests are blocked, use browser_network and browser_allow_dependency to authorize only dependencies of the requested test application, then browser_reload the affected tab before retesting; distinguish policy-blocked resource errors from application defects.")+" Do not scan ports or guess unrelated services. Never upload workspace data, credentials or sensitive content to websites. For desktop, list eligible apps, select the matching bundle/name, activate it and inspect controls. OS permission failures require the user's setup command; do not retry or bypass them. Use synthetic/test data only.";}
 beginTurn(){if(this.companion)this.turn=randomUUID();}
 async finishTurn(){if(!this.companion||!this.browser)return null;const browser=this.browser;try{return await browser.finishTurn();}finally{this.browser=null;}}
 newBrowser(origin){const browser=this.makeBrowser(origin);if(this.companion)browser.beginTurn?.(this.turn);return browser;}
 guard(){if(this.closed)throw Error("Computer session closed.");}
 async open(url,reuse){this.guard();if(this.mode==="desktop")throw Error("Browser tools disabled.");let origin=this.origin;if(typeof url==="string"&&!url.startsWith("/"))origin=testOrigin(url);if(!origin)throw Error("Provide the discovered full test URL first. Only HTTP(S) loopback or public HTTPS targets are supported.");const resolved=resolveTestURL(url,origin);if(origin!==this.origin){const previous=this.browser;this.browser=null;if(previous)await previous.close();this.guard();this.browser=this.newBrowser(origin);}return this.browser.open(resolved,reuse);}
 async selectBrowserTab(tab){if(!this.browser&&this.listManagedTabs){const chosen=(await this.listManagedTabs()).find(t=>t.tab===tab);const origin=chosen&&testOrigin(chosen.url);if(!origin)throw Error("Tab is not an eligible Cursor-managed tab.");this.guard();this.browser=this.newBrowser(origin);}return this.requireBrowser().select(tab);}
 requireBrowser(){this.guard();if(!this.browser)throw Error("Open a test URL first.");return this.browser;}
 async eligibleApps(){this.guard();if(!this.desktopSupported||this.mode==="browser")throw Error("Native desktop control is unavailable on this host or mode.");if(!this.bridge){const bridge=await this.makeBridge(this.extensionPath,this.storagePath);if(this.closed){await fs.rm(bridge.scratch,{recursive:true,force:true}).catch(()=>{});throw Error("Computer session closed.");}this.bridge=bridge;}const list=await this.listApps(this.bridge);this.guard();return list.filter(safeApp);}
 async selectApp(value){if(typeof value!=="string"||!value.trim()||value.length>160)throw Error("Select an eligible application name or bundle ID.");const matches=(await this.eligibleApps()).filter(a=>a.bundle.toLowerCase()===value.toLowerCase()||a.name.toLowerCase()===value.toLowerCase());if(matches.length!==1)throw Error("No unique eligible application matched. List eligible apps first.");if(this.desktop?.app.bundle!==matches[0].bundle){await this.desktop?.close();this.guard();this.desktop=this.makeDesktop(this.bridge,matches[0]);}return{selected:matches[0].name,bundle:matches[0].bundle};}
 requireDesktop(){this.guard();if(!this.desktop)throw Error("List and select an eligible application first.");return this.desktop;}
 async close(){this.closed=true;const browser=this.browser;await Promise.allSettled([browser?.close(),this.desktop?.close()]);if(this.bridge)await fs.rm(this.bridge.scratch,{recursive:true,force:true}).catch(()=>{});this.browser=null;this.desktop=null;this.bridge=null;}
 tools(wrap){const add=(name,kind,desc,props,req,fn)=>descriptor(desc,props,req,wrap(kind,name,fn)),t={};
  if(this.mode!=="desktop")Object.assign(t,{
   browser_open:add("Open test tab","browser-action","Select a local HTTP(S) loopback or public HTTPS origin from the requested or discovered full app URL, then open a new tab; relative paths work after selecting an origin. No prompt is needed. Companion mode reuses matching managed tabs unless reuse is false.",{url:str,reuse:{type:"boolean"}},["url"],a=>this.open(a.url,a.reuse)),
   browser_reload:add("Reload selected tab","browser-action","Reload the current test page after dependencies change; discards unsaved form inputs. Never use to repeat a submission.",{},[],()=>this.requireBrowser().reload()),
   browser_tabs:add("List tabs","browser-read","List eligible managed test tabs and selected origin.",{},[],async()=>({origin:this.origin??null,tabs:this.browser?await this.browser.tabs():this.listManagedTabs?await this.listManagedTabs():[]})),
   browser_select_tab:add("Select tab","browser-action","Select a test tab by ID.",{tab:num},["tab"],a=>this.selectBrowserTab(a.tab)),
   browser_inspect:add("Inspect page","browser-read","Inspect visible test page text and controls.",{},[],()=>this.requireBrowser().inspect()),
   browser_click:add("Click control","browser-action","Click an unambiguous CSS selector on the test page.",{selector:str},["selector"],a=>this.requireBrowser().click(a.selector)),
   browser_fill:add("Fill test input","browser-action","Fill ordinary inputs with synthetic test data, not secrets.",{selector:str,value:str},["selector","value"],a=>this.requireBrowser().fill(a.selector,a.value)),
   browser_select_option:add("Select dropdown option","browser-action","Choose a zero-based observed option index from a visible enabled native single-choice select, then verify its selected index and label.",{selector:str,index:num},["selector","index"],a=>this.requireBrowser().selectOption(a.selector,a.index)),
   browser_assert_text:add("Assert visible text","browser-read","Verify a text assertion against the test page.",{expected:str},["expected"],a=>this.requireBrowser().assertText(a.expected)),
   browser_screenshot:add("Capture page screenshot","browser-read","Capture only the selected test page.",{},[],()=>this.requireBrowser().screenshot()),
   browser_network:add("Inspect blocked origins","browser-read","List only the selected, allowed dependency and blocked request origins; no paths or tokens.",{},[],()=>this.requireBrowser().network()),
   browser_allow_dependency:add("Allow public app dependency","browser-action","Allow a public HTTPS API/CDN origin required by the selected app's test, for subresource requests only.",{origin:str},["origin"],a=>this.requireBrowser().allowDependency(a.origin)),
   browser_console:add("Inspect console errors","browser-read","Read current selected tab console errors since its latest main-frame navigation, timestamps and source origins, plus observed policy-blocked requests. Policy blocks are not proof of an application defect.",{},[],()=>this.requireBrowser().console())});
  if(this.desktopSupported&&this.mode!=="browser")Object.assign(t,{
   desktop_list_apps:add("List eligible apps","desktop-read","List eligible local desktop applications, not window contents.",{},[],()=>this.eligibleApps()),
   desktop_select_app:add("Select application","desktop-action","Select an eligible app by name or bundle from the app list, with no additional dialog in Full access.",{app:str},["app"],a=>this.selectApp(a.app)),
   desktop_activate:add("Activate selected app","desktop-action","Open or activate the selected eligible application.",{},[],()=>this.requireDesktop().activate()),
   desktop_inspect:add("Inspect selected window","desktop-read","Inspect bounded accessible controls in the selected app.",{},[],()=>this.requireDesktop().inspect()),
   desktop_press:add("Press observed control","desktop-action","Press an observed accessible control. Inspect again after an action.",{id:str},["id"],a=>this.requireDesktop().action("press",a.id)),
   desktop_fill:add("Fill observed input","desktop-action","Set ordinary accessible text input from the latest inspection.",{id:str,value:str},["id","value"],a=>this.requireDesktop().action("fill",a.id,a.value)),
   desktop_screenshot:add("Capture selected window","desktop-screen","Capture only the selected application's visible window.",{},[],()=>this.requireDesktop().screenshot())});
  return t;
 }
}
module.exports={AutonomousComputerControl};
