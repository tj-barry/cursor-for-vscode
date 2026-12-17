"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path"),{createRequire}=require("node:module");
const {turnPolicy}=require("../core.cjs"),{AutonomousComputerControl}=require("../autonomous-computer.cjs");
const url="https://www.selenium.dev/selenium/web/web-form.html";
const prompt=`Navigate to ${url} and independently perform functional QA testing.
1. Open the website and inspect all available controls.
2. Test text inputs and text areas.
3. Test checkboxes and radio buttons.
4. Verify disabled and read-only controls.
5. Submit the form and verify the confirmation page.
6. Inspect browser console errors.
7. Open a second browser tab and verify the original page loads independently.
8. Capture screenshots of the results.
Use synthetic data. Autonomously select your tools without asking me to approve individual actions.
Provide a detailed QA report with actual pass, fail, and blocked results. Do not claim a test passed unless verified.`;
// Load the real host's callback wrapper with a minimal trusted local VS Code substitute.
// No live browser access, provider account or paid request is needed by this regression.
function setup(){
 const filename=path.resolve(__dirname,"../extension.cjs"),localRequire=createRequire(filename),vscode={workspace:{isTrusted:true},window:{showWarningMessage:async()=>{throw Error("Unexpected approval dialog in Full access");}}};
 const sandbox={require:id=>id==="vscode"?vscode:localRequire(id),module:{exports:{}},process,console,Buffer,setTimeout,clearTimeout};
 vm.runInNewContext(fs.readFileSync(filename,"utf8")+"\nmodule.exports.CursorView=CursorView;",sandbox,{filename});
 const root={uri:{toString:()=>"file:///demo"}},profile={id:"profile"};let opens=0;
 const control=new AutonomousComputerControl({mode:"browser",desktopSupported:false,makeBrowser:origin=>({origin,async open(target){opens++;return{url:target,tab:opens};},async tabs(){return[];},async close(){}})});
 const view=Object.create(sandbox.module.exports.CursorView.prototype);Object.assign(view,{computer:control,turnActive:true,cancelled:false,approval:"full",profile:()=>profile,workspaceRoot:()=>root,render:()=>{}});
 return{view,control,root,profile,vscode,opens:()=>opens,tools:(mode,text)=>view.computerTools(control,root,profile,turnPolicy(mode,text).computerReadOnly)};
}
test("the exact Selenium QA prompt permits browser actions while file policy remains read-only",()=>{
 const p=turnPolicy("auto",prompt);assert.equal(p.readOnly,true);assert.equal(p.computerReadOnly,false);
 for(const text of ["Test disabled and read-only inputs", "Test the form; do not edit the files", "Run QA with read-only workspace access", "Test the website; do not make changes to the workspace"]){assert.equal(turnPolicy("auto",text).computerReadOnly,false,text);}
});
test("explicit global or computer read-only constraints and Ask mode still block actions",()=>{
 for(const text of ["Read-only analysis please", "Do not make any changes", "No changes", "Do not click anything", "Never interact with the page", "Do not change anything", "Just explain the bug", "Only inspect the form"]){assert.equal(turnPolicy("auto",text).computerReadOnly,true,text);}
 assert.equal(turnPolicy("ask",prompt).computerReadOnly,true);
});
test("real host wrapper executes browser_open in Full access for original Selenium prompt (mock browser)",async t=>{
 const s=setup();t.after(()=>s.control.close());const tools=s.tools("auto",prompt);const reply=await tools.browser_open.execute({url});assert.equal(reply.url,url,JSON.stringify(reply));assert.equal(s.opens(),1);assert.equal(s.control.origin,"https://www.selenium.dev");
 // Workspace-only no-edit directives do not remove browser actions on follow-up.
 const followUp=s.tools("auto","Open the form again, but do not modify the workspace");assert.equal((await followUp.browser_open.execute({url})).url,url);assert.equal(s.opens(),2);
});
test("host wrapper emits precise denial reasons and still rejects invalid scope and private targets",async t=>{
 const s=setup();t.after(()=>s.control.close());const ask=await s.tools("ask",prompt).browser_open.execute({url});assert.equal(ask.isError,true);assert.match(ask.content[0].text,/Ask mode or an explicit read-only/);assert.equal(s.opens(),0);
 const tools=s.tools("auto",prompt);const denied=await tools.browser_open.execute({url:"https://169.254.169.254/"});assert.equal(denied.isError,true);assert.equal(s.opens(),0);
 s.vscode.workspace.isTrusted=false;const scope=await tools.browser_open.execute({url});assert.equal(scope.isError,true);assert.match(scope.content[0].text,/trust changed/);assert.equal(s.opens(),0);
});
