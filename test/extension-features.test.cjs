"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {withBrowserBatch}=require("../browser-batch.cjs"),{parallelTool}=require("../parallel-review.cjs"),{mcpConfig,serverOptions,workspaceSkills,loadSkill}=require("../extensions-config.cjs"),{approvalDecision}=require("../approval.cjs");
test("browser batch validates whole plan and stops on first wrapper failure",async()=>{
 const calls=[],tools=Object.fromEntries(["fill","click","select_option","assert_text"].map(n=>["browser_"+n,{execute:async args=>{calls.push([n,args]);return n==="click"?{isError:true}:{passed:true};}}]));
 const batch=withBrowserBatch(tools).browser_batch;assert.ok(batch);const bad=await batch.execute({steps:[{operation:"fill",selector:"#name",value:"Ada"},{operation:"delete"}]});assert.equal(bad.isError,true);assert.equal(calls.length,0);
 const result=await batch.execute({steps:[{operation:"fill",selector:"#name",value:"Ada"},{operation:"click",selector:"#submit"},{operation:"assert",expected:"Done"}]});assert.equal(result.stopped,true);assert.equal(calls.length,2);assert.equal(result.requested,3);
});
test("parallel review invokes exactly two independent tasks concurrently once per turn",async()=>{
 let started=0,release;const gate=new Promise(r=>release=r);const tool=parallelTool({run:async task=>{started++;await gate;return{status:"finished",finding:task};}});
 const promise=tool.execute({tasks:["one","two"]});await new Promise(r=>setImmediate(r));assert.equal(started,2);release();assert.equal((await promise).results.length,2);assert.equal((await tool.execute({tasks:["three","four"]})).isError,true);
});
test("MCP endpoints validate scope and external actions ask unless explicitly full",()=>{
 assert.deepEqual(serverOptions(mcpConfig("qa","https://example.com/mcp")),{qa:{type:"http",url:"https://example.com/mcp",skills:"disabled"}});
 assert.throws(()=>mcpConfig("qa","http://example.com/mcp"));assert.throws(()=>mcpConfig("qa","https://example.com/mcp?secret=x"));assert.throws(()=>mcpConfig("custom-user-tools","https://example.com/mcp"));
 assert.equal(approvalDecision("auto",{kind:"mcp-action",inScope:true}),"ask");assert.equal(approvalDecision("full",{kind:"mcp-action",inScope:true}),"allow");assert.equal(approvalDecision("full",{kind:"mcp-action",inScope:false}),"deny");
});
test("only regular explicitly chosen workspace SKILL.md files are loaded",async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"cursor-skill-test-"));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,".cursor","skills","demo"),{recursive:true});await fs.writeFile(path.join(root,".cursor","skills","demo","SKILL.md"),"# Demo\nReview relevant code.");assert.equal((await workspaceSkills(root)).length,1);assert.match(await loadSkill(root,".cursor/skills/demo/SKILL.md"),/Review/);await assert.rejects(loadSkill(root,"../SKILL.md"));await assert.rejects(loadSkill(root,".cursor/skills/demo/SKILL.md",()=>true));
});
