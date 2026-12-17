"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http");
const {BrowserControl,loopbackOrigin,assertURL}=require("../browser-control.cjs");
test("browser test origin is explicit localhost, with exact host, scheme and port",()=>{
 assert.equal(loopbackOrigin("http://localhost:3000/home"),"http://localhost:3000");assert.equal(loopbackOrigin("https://[::1]:8443/"),"https://[::1]:8443");for(const s of ["https://example.com","file:///tmp/a","http://localhost.example.com","http://user:pw@localhost:3000","javascript:alert(1)"])assert.equal(loopbackOrigin(s),null);assert.throws(()=>assertURL("http://localhost:3001/","http://localhost:3000"),/selected local test origin/);assert.equal(assertURL("http://localhost:3000/home","http://localhost:3000"),"http://localhost:3000/home");
});
test("browser fails closed if its route policy cannot initialize",async()=>{let closed=false;const b=new BrowserControl("http://localhost:3000",{launch:async()=>({newContext:async()=>({setDefaultTimeout(){},setDefaultNavigationTimeout(){},route:async()=>{throw Error("policy failure")}}),close:async()=>{closed=true}})});await assert.rejects(b.start(),/policy failure/);assert.equal(closed,true);assert.equal(b.context,null);});
// No real browser/profile is used by the default unit tests. Set CURSOR_BROWSER_SMOKE=1 to run a local fixture in headless Chrome.
test("real isolated Chrome tests a local fixture, screenshot and denied external-origin request",{skip:process.env.CURSOR_BROWSER_SMOKE!=="1"},async t=>{
 const server=http.createServer((req,res)=>{res.setHeader("Content-Type","text/html");res.end('<html><title>QA fixture</title><input id="name"><input type="password" id="pw"><button id="go" onclick="document.querySelector(\'#output\').textContent=\'Hello, \'+document.querySelector(\'#name\').value">Greet</button><p id="output"></p><a id="external" href="http://127.0.0.1:1/">Outside</a></html>');});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});t.after(()=>server.close());const origin="http://127.0.0.1:"+server.address().port;
 const {chromium}=require("playwright-core");const b=new BrowserControl(origin,{launch:()=>chromium.launch({headless:true,executablePath:process.platform==="darwin"?"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome":undefined,channel:process.platform==="darwin"?undefined:"chrome",args:["--disable-background-networking"]})});t.after(()=>b.close());
 assert.equal((await b.open(origin)).title,"QA fixture");assert.match(JSON.stringify(await b.inspect()),/Greet/);await b.fill("#name","Ada");await b.click("#go");assert.equal((await b.assertText("Hello, Ada")).passed,true);assert.equal((await b.screenshot()).content[0].type,"image");await assert.rejects(b.fill("#pw","synthetic"),/Credential/);await assert.rejects(b.open("http://127.0.0.1:1/"),/selected local test origin/);await b.open(origin);assert.equal((await b.tabs()).length,2);
});

test("opening / and /about resolves against the selected origin without probing other ports",async()=>{
 const {resolveTestURL}=require("../browser-control.cjs");const origin="http://127.0.0.1:4173";
 assert.equal(resolveTestURL("/",origin),origin+"/");assert.equal(resolveTestURL("/about?test=1",origin),origin+"/about?test=1");assert.equal(resolveTestURL(origin+"/",origin),origin+"/");
 for(const url of ["//localhost:4173/","/\\example.com","http://127.0.0.1:4174/","https://example.com","about"])assert.throws(()=>resolveTestURL(url,origin));
 const b=new BrowserControl(origin);const tool=b.tools((_kind,_name,fn)=>fn).browser_open;assert.match(tool.description,/127\.0\.0\.1:4173/);assert.match(tool.description,/origin-relative/);
});
test("browser inspection returns valid nested JSON values even for controls without optional DOM attributes",async()=>{
 const vm=require("node:vm");const origin="http://127.0.0.1:4173";const b=new BrowserControl(origin);
 const make=(tag,attrs={},extra={})=>({tagName:tag.toUpperCase(),id:attrs.id||"",getAttribute:n=>attrs[n]??null,getBoundingClientRect:()=>({width:100,height:20}),...extra});
 const controls=[make("a",{}, {innerText:"About"}),make("input",{id:"name",name:"name",placeholder:"Name"},{type:"text",disabled:false}),make("button",{}, {innerText:"Greet",type:"submit"}),make("input",{id:"readonly"},{type:"text",readOnly:true,required:false}),make("input",{id:"checked"},{type:"checkbox",checked:true}),make("input",{id:"unchecked"},{type:"radio",checked:false}),make("input",{id:"disabled"},{type:"text",disabled:true})];
 b.selected=1;b.pages.set(1,{isClosed:()=>false,url:()=>origin+"/",evaluate:fn=>vm.runInNewContext("("+fn.toString()+")()",{document:{title:"QA",body:{innerText:"Greeting fixture"},querySelectorAll:()=>controls},getComputedStyle:()=>({visibility:"visible"})})});
 const result=await b.inspect();assert.equal(result.controls.length,7);assert.equal(result.controls[0].id,null);assert.equal(result.controls[0].type,null);assert.equal(result.controls[0].name,null);assert.equal(result.controls[1].id,"name");assert.equal(result.controls[2].label,"Greet");assert.equal(result.controls[3].readOnly,true);assert.equal(result.controls[4].checked,true);assert.equal(result.controls[5].checked,false);assert.equal(result.controls[6].disabled,true);assert.equal(result.controls[0].readOnly,null);assert.equal(result.controls[0].checked,null);assert.equal(JSON.stringify(result),JSON.stringify(require("../computer-tool-result.cjs").normalizeToolResult(result)));
});
test("SDK tool result boundary drops undefined object fields, converts sparse array values, and preserves image results",()=>{
 const {normalizeToolResult}=require("../computer-tool-result.cjs");assert.deepEqual(normalizeToolResult({controls:[{id:undefined,label:"About"}],items:[undefined,1]}),{controls:[{label:"About"}],items:[null,1]});const image={content:[{type:"image",data:"YWJj",mimeType:"image/jpeg"}]};assert.deepEqual(normalizeToolResult(image),image);assert.throws(()=>normalizeToolResult(undefined),/JSON-compatible/);assert.throws(()=>normalizeToolResult("x".repeat(4100000)),/response limit/);
});
