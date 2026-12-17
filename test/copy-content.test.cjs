"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {replyText,lastResult,copyable,MAX_COPY_CHARS}=require("../copy-content.cjs");
const raw="**Answer**\n\n```sh\necho hi\n```\n";
test("copy exact Markdown reply by completed assistant id, no user prompt or other reply",()=>{
  const messages=[{role:"user",id:"user",text:"private question"},{role:"assistant",id:"a",done:true,text:raw},{role:"assistant",id:"b",done:false,text:"streaming"}];
  assert.equal(replyText(messages,"a"),raw);assert.equal(replyText(messages,"user"),null);assert.equal(replyText(messages,"b"),null);assert.equal(replyText(messages,"missing"),null);
});
test("copy last result includes associated activity and safe changed-file names, not raw checkpoint contents or next prompt",()=>{
  const messages=[{role:"assistant",id:"old",done:true,text:"old"},{role:"user",text:"question"},{role:"assistant",id:"current",done:true,text:raw},{role:"event",text:"Native · 1 terminal call"},{role:"changes",partial:true,changes:[{rel:"greet.ts",kind:"modified",before:"not copied"}]},{role:"user",text:"next prompt"},{role:"assistant",done:false,text:"later partial"}];
  const result=lastResult(messages);assert.ok(result.startsWith(raw));assert.match(result,/Native · 1 terminal call/);assert.match(result,/partial review/);assert.match(result,/modified: greet.ts/);for(const x of ["not copied","next prompt","later partial","question"])assert.equal(result.includes(x),false);
});
test("copy limits and empty/unsupported results handled without pretending success",()=>{assert.equal(lastResult([]),null);assert.equal(lastResult([{role:"assistant",done:false,text:"running"}]),null);assert.equal(copyable(null),false);assert.equal(copyable(""),false);assert.equal(copyable("x".repeat(MAX_COPY_CHARS)),true);assert.equal(copyable("x".repeat(MAX_COPY_CHARS+1)),false);});
