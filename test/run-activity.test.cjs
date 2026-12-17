"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {RunActivity}=require("../run-activity.cjs");
const {ResponseStream}=require("../response-stream.cjs");
test("activity starts immediately before inference and records elapsed time on actual completion",()=>{
  const a=new RunActivity(100);assert.deepEqual(a.view(),{state:"running",startedAt:100,endedAt:null,cancellable:true,phase:"Checking account and available models",completed:0,errors:0});a.stage("Waiting for agent");a.finish("completed",4520);assert.equal(a.view().state,"completed");assert.equal(a.view().endedAt,4520);assert.equal(a.view().cancellable,false);a.finish("failed",6000);assert.equal(a.view().state,"completed");
});
test("parallel tools are shown until complete and counted only once per actual call id",()=>{
  const a=new RunActivity(0);a.tool({name:"read",status:"running",call_id:"r"});a.tool({name:"shell",status:"running",call_id:"s"});assert.equal(a.view().phase,"Running terminal command");a.responding();assert.equal(a.view().phase,"Running terminal command");a.tool({name:"shell",status:"completed",call_id:"s"});assert.equal(a.view().phase,"Reading files");a.tool({name:"shell",status:"completed",call_id:"s"});assert.equal(a.view().completed,1);a.tool({name:"read",status:"error",call_id:"r"});assert.equal(a.view().errors,1);assert.equal(a.view().phase,"Waiting for next agent step");a.responding();assert.equal(a.view().phase,"Receiving response");
});
test("unknown tooling never publishes arbitrary tool name or args and unidentifiable events are not counted as unique calls",()=>{
  const a=new RunActivity();a.tool({name:"secret name",status:"running",args:{secret:"private"}});assert.equal(a.view().phase,"Running a tool");a.tool({name:"secret name",status:"completed"});assert.equal(a.view().completed,0);assert.doesNotMatch(JSON.stringify(a.view()),/secret|private/);
});
test("stop stays visible despite incoming events and final review does not imply completion",()=>{
  const a=new RunActivity(0);a.tool({name:"shell",status:"running",call_id:"1"});a.stop();a.responding();a.tool({name:"shell",status:"completed",call_id:"1"});assert.equal(a.view().state,"stopping");assert.equal(a.view().phase,"Waiting for cancellation");a.finalizing("Reviewing workspace changes");assert.equal(a.view().state,"stopping");assert.equal(a.view().cancellable,false);assert.equal(a.view().endedAt,null);a.finish("stopped",40);assert.equal(a.view().state,"stopped");
});
test("review phase remains active, cannot be interrupted, and failed runs are distinct",()=>{
  const a=new RunActivity(0);a.finalizing("Reviewing workspace changes");a.stop();assert.equal(a.view().state,"running");assert.equal(a.view().phase,"Reviewing workspace changes");assert.equal(a.view().cancellable,false);assert.equal(a.view().endedAt,null);a.finish("failed",25);assert.equal(a.view().state,"failed");assert.equal(a.view().endedAt,25);
});
test("stream joins token fragments exactly but separates narration around tool calls",()=>{
  const r=new ResponseStream();r.append("I'll inspect");r.append(" the files.");r.toolBoundary();r.toolBoundary();r.append("Now I'm");r.append(" editing.");r.toolBoundary();r.append("\n\n### Result\n");r.append("```ts\nconst x");r.append(" = 1;\n```");assert.equal(r.text,"I'll inspect the files.\n\nNow I'm editing.\n\n### Result\n```ts\nconst x = 1;\n```");
});
