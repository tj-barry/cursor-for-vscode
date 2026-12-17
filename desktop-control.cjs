"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto"),{execFile}=require("node:child_process"),{promisify}=require("node:util"),{descriptor}=require("./browser-control.cjs");
const exec=promisify(execFile),str={type:"string"};
const excluded=/terminal|iterm|warp|systempreferences|systemsettings|securityagent|keychain|1password|bitwarden|lastpass|password|vscode|cursor|codex|chatgpt|authenticator|com\.apple\.finder|safari|chrome|chromium|firefox|msedge|edge browser/i;
function safeApp(a){return typeof a?.bundle==="string"&&/^[A-Za-z0-9][A-Za-z0-9.-]{2,159}$/.test(a.bundle)&&typeof a.name==="string"&&a.name.length<=150&&!excluded.test(a.bundle+" "+a.name);}
const digest=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
// Keep a single executable identity for macOS permission grants. Capture files stay ephemeral.
async function prepareBridge(extensionPath,storagePath,{compile=async(source,out,cache)=>exec("/usr/bin/swiftc",["-module-cache-path",cache,source,"-o",out],{timeout:120000,maxBuffer:100000})}={}){
 const source=path.join(extensionPath,"desktop","DesktopBridge.swift"),sourceHash=digest(await fs.readFile(source));
 const dir=path.join(storagePath,"desktop-bridge"),binary=path.join(dir,"CursorDesktopBridge"),stamp=path.join(dir,"build.json");await fs.mkdir(dir,{recursive:true,mode:0o700});
 const cacheValid=async()=>{try{const stat=await fs.lstat(binary),metadata=await fs.lstat(stamp);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>20000000||!metadata.isFile()||metadata.isSymbolicLink()||metadata.size>2048)return false;const m=JSON.parse(await fs.readFile(stamp,"utf8"));return m.sourceHash===sourceHash&&m.binaryHash===digest(await fs.readFile(binary));}catch{return false;}};
 if(!await cacheValid()){
   const build=await fs.mkdtemp(path.join(dir,".build-"));try{const output=path.join(build,"CursorDesktopBridge");await compile(source,output,path.join(build,"cache"));const hash=digest(await fs.readFile(output));await fs.chmod(output,0o700);await fs.writeFile(path.join(build,"build.json"),JSON.stringify({sourceHash,binaryHash:hash}),{mode:0o600});await fs.rename(output,binary);await fs.rename(path.join(build,"build.json"),stamp);}finally{await fs.rm(build,{recursive:true,force:true}).catch(()=>{});}
 }
 if(!await cacheValid())throw Error("Desktop helper integrity verification failed.");return binary;
}
async function compileBridge(extensionPath,storagePath){if(process.platform!=="darwin")throw Error("Desktop control beta requires local macOS.");try{const binary=await prepareBridge(extensionPath,storagePath);const scratch=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-desktop-session-"));return{scratch,binary};}catch{throw Error("Desktop bridge could not compile or verify; macOS Swift command-line tools are required.");}}
async function bridgeCall(bridge,args){try{const {stdout}=await exec(bridge.binary,args,{timeout:args[0].startsWith("request-")?120000:12000,maxBuffer:400000});return JSON.parse(stdout);}catch(e){let msg="Desktop operation failed or permission was denied.";try{msg=JSON.parse(e.stdout).error||msg;}catch{}throw Error(String(msg).slice(0,200));}}
async function permissionStatus(bridge,request){const command=request==="accessibility"?"request-accessibility":request==="screenRecording"?"request-screen":"permissions";const result=await bridgeCall(bridge,[command]);return{accessibility:result?.accessibility===true,screenRecording:result?.screenRecording===true};}
async function apps(bridge){const list=await bridgeCall(bridge,["list"]);return Array.isArray(list)?list.filter(safeApp).map(a=>({bundle:a.bundle,name:a.name})):[];}
class DesktopControl{
 constructor(bridge,app,{ownsScratch=true}={}){if(!safeApp(app))throw Error("Unsupported desktop target.");this.bridge=bridge;this.app=app;this.ownsScratch=ownsScratch;this.last=null;this.closed=false;}
 guard(){if(this.closed)throw Error("Desktop session closed.");}
 async activate(){this.guard();await exec("/usr/bin/open",["-b",this.app.bundle],{timeout:10000});return "Opened or activated selected application: "+this.app.name;}
 async inspect(){this.guard();const result=await bridgeCall(this.bridge,["inspect",this.app.bundle]);this.last=result;return result;}
 getControl(id,method){this.guard();if(typeof id!=="string"||!/^0(?:\.\d{1,2}){0,9}$/.test(id))throw Error("Inspect the window and use an observed control ID.");const el=this.last?.controls?.find(c=>c.id===id);if(!el||!(method==="press"?el.pressable:el.editable))throw Error("Control is not available for that action. Inspect again.");return el;}
 async action(method,id,value){const el=this.getControl(id,method),window=this.last.window;this.last=null;const args=[method,this.app.bundle,window,id,el.role,el.title];if(method==="fill"){if(typeof value!=="string"||value.length>2000||value.includes("\0"))throw Error("Invalid test text.");args.push(value);}return bridgeCall(this.bridge,args);}
 async screenshot(){this.guard();const w=await bridgeCall(this.bridge,["window",this.app.bundle]);if(!Number.isInteger(w.windowId)||w.windowId<=0)throw Error("No target window available.");const file=path.join(this.bridge.scratch,"capture.jpg");try{await exec("/usr/sbin/screencapture",["-x","-l",String(w.windowId),"-t","jpg",file],{timeout:10000});await exec("/usr/bin/sips",["-Z","1280",file],{timeout:10000});const again=await bridgeCall(this.bridge,["window",this.app.bundle]);if(again.windowId!==w.windowId)throw Error("The selected window changed during capture; image discarded.");const bytes=await fs.readFile(file);if(bytes.length>2000000)throw Error("Window capture too large.");return{content:[{type:"image",data:bytes.toString("base64"),mimeType:"image/jpeg"}]};}finally{await fs.rm(file,{force:true}).catch(()=>{});}}
 async close(){this.closed=true;this.last=null;if(this.ownsScratch)await fs.rm(this.bridge.scratch,{recursive:true,force:true}).catch(()=>{});}
 tools(wrap){const add=(name,kind,desc,props,req,fn)=>descriptor(desc,props,req,wrap(kind,name,fn));return{
 desktop_activate:add("Activate selected app","desktop-action","Open or activate only the application selected by the user.",{},[],()=>this.activate()),
 desktop_inspect:add("Inspect selected window","desktop-read","Inspect bounded Accessibility controls in the selected application's window. No secure fields.",{},[],()=>this.inspect()),
 desktop_press:add("Press observed control","desktop-action","Invoke the Accessibility press action on a control from the most recent inspection. Reinspect after an action.",{id:str},["id"],a=>this.action("press",a.id)),
 desktop_fill:add("Fill observed input","desktop-action","Set ordinary visible accessible text input from latest inspection. Never fill secrets.",{id:str,value:str},["id","value"],a=>this.action("fill",a.id,a.value)),
 desktop_screenshot:add("Capture selected window","desktop-screen","Capture an image of the approved application's visible window, not the entire display.",{},[],()=>this.screenshot())};}
}
module.exports={DesktopControl,compileBridge,prepareBridge,permissionStatus,apps,safeApp,bridgeCall};
