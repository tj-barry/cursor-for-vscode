"use strict";
const LEVELS=Object.freeze(["ask","auto","full"]);
// Scope and trust admission are independent of approval preference. No escalation is implicitly granted.
function approvalDecision(level,action){
  if(!LEVELS.includes(level)||!action||!action.inScope)return "deny";
  if(action.kind==="workspace-read")return "allow";
  if(!["mcp-action","workspace-edit","native-turn","browser-read","browser-action","desktop-read","desktop-screen","desktop-action"].includes(action.kind))return "deny";
  if(level==="ask")return "ask";
  if(level==="full")return "allow";
  return ["mcp-action","desktop-screen","desktop-action"].includes(action.kind)?"ask":"allow";
}
module.exports={LEVELS,approvalDecision};
