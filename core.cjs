"use strict";
const path = require("node:path");
const crypto = require("node:crypto");
const MAX_CHARS = 100_000;

function sameIdentity(account, profile) {
  const email = account?.userEmail;
  if (typeof email !== "string" || email.trim().toLowerCase() !== profile.email.trim().toLowerCase()) return false;
  return profile.userId === undefined || account.userId === profile.userId;
}
function profileUsable(profile, now = Date.now()) {
  return !!profile && Number.isFinite(profile.expiresAt) && profile.expiresAt > now;
}
// Expose only optimization modes explicitly advertised by the account/team catalog.
// The synthetic picker ids are local UI keys, never SDK model ids.
const ROUTER_MODES=Object.freeze([
  {value:"cost",name:"Auto · Cost",description:"Prioritize economical token usage with the provider's Cost routing mode."},
  {value:"balanced",name:"Auto · Balance",description:"Choose a model based on task complexity, quality, speed and cost."},
  {value:"intelligence",name:"Auto · Intelligence",description:"Prioritize more capable models for difficult tasks; usage may be higher."},
]);
const routerChoice=value=>"@router/"+value;
function routerModes(models){
  if(!Array.isArray(models))return [];
  const router=models.find(m=>m?.id==="auto-smart"),parameter=Array.isArray(router?.parameters)?router.parameters.find(p=>p?.id==="optimize_for"):null;
  const values=Array.isArray(parameter?.values)?new Set(parameter.values.map(v=>v?.value)):new Set();
  return ROUTER_MODES.filter(m=>values.has(m.value));
}
function safeModels(models) {
  if(!Array.isArray(models))return [];
  const routed=routerModes(models).map(m=>({id:routerChoice(m.value),name:m.name,description:m.description}));
  const seen=new Set();const fixed=[];
  for(const m of models){
    if(typeof m?.id!=="string"||!m.id||m.id.length>200||m.id.startsWith("@router/")||["auto-smart","default"].includes(m.id)||seen.has(m.id))continue;
    seen.add(m.id);fixed.push(m.id==="auto"?{id:m.id,name:"Auto (provider)",description:"Provider-selected Auto; no explicit Cost, Balance or Intelligence optimization offered."}:{id:m.id,name:typeof m.displayName==="string"?m.displayName.slice(0,200):m.id});
  }
  return [...routed,...fixed];
}
function defaultModelChoice(options,remembered){
  const has=id=>options.some(m=>m.id===id);
  if(typeof remembered==="string"&&remembered){
    if(has(remembered))return remembered;
    // Prior releases exposed raw, ambiguous Auto IDs. Migrate only to an authorized Cost mode.
    if(["auto-smart","default"].includes(remembered)&&has(routerChoice("cost")))return routerChoice("cost");
    if(remembered==="default"&&has("auto"))return "auto";
    return ""; // Respect removal of a mode; do not silently select a more expensive model.
  }
  return [routerChoice("cost"),"composer-2.5","auto"].find(has)??options.find(m=>!m.id.startsWith("@router/"))?.id??"";
}
function chooseModel(models,id){
  if(!Array.isArray(models)||typeof id!=="string")throw new Error("Model unavailable");
  if(id.startsWith("@router/")){
    const mode=routerModes(models).find(m=>routerChoice(m.value)===id);if(!mode)throw new Error("Router mode unavailable");
    return {id:"auto-smart",params:[{id:"optimize_for",value:mode.value}]};
  }
  if(["auto-smart","default"].includes(id)||!safeModels(models).some(m=>m.id===id))throw new Error("Model unavailable");
  const model=models.find(m=>m?.id===id);
  const profile=model.variants?.find(v=>v.isDefault);
  const valid=Array.isArray(profile?.params)&&profile.params.every(p=>model.parameters?.some(def=>def.id===p.id&&def.values?.some(v=>v.value===p.value)));
  return {id,...(valid&&profile.params.length?{params:profile.params.map(p=>({id:p.id,value:p.value}))}:{})};
}
function hash(text) { return crypto.createHash("sha256").update(text, "utf8").digest("hex"); }
function attachmentAllowed(relative) {
  if (typeof relative !== "string" || !relative || path.isAbsolute(relative)) return false;
  const parts = relative.replace(/\\/g,"/").split("/");
  if (parts.some(p => p === ".." || p === "" || /^(\.git|\.aws|\.ssh|\.azure|node_modules|\.secrets?|\.cursor|\.codex)$/i.test(p))) return false;
  const base = parts.at(-1);
  if (/^\.env(?:\.|$)|(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?|private[_-]?key)(?:[._-]|$)|\.(?:pem|key|pfx|p12|kdbx|crt|cer)$/i.test(base)) return false;
  return true;
}
function makeSnapshot(relative, text) {
  if (!attachmentAllowed(relative)) throw new Error("Sensitive or unsupported attachment path");
  if (typeof text !== "string" || text.length > MAX_CHARS || text.includes("\0")) throw new Error("Attachment too large or binary");
  // Avoid accidentally sharing common credential values in otherwise ordinary files.
  if (/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{20,})\b/i.test(text)) throw new Error("Potential credential detected");
  return { virtualPath: "/repo/" + relative.replace(/\\/g,"/"), text, hash: hash(text) };
}
function canApply(draft, profileId, currentText) {
  return !!draft && draft.profileId === profileId && hash(currentText) === draft.originalHash;
}
function safeProfile(profile) {
  return { id: profile.id, label: profile.label, email: profile.email, type: profile.type, expiresAt: profile.expiresAt };
}
// Auto uses the model's own tool selection rather than a second paid routing call.
function turnPolicy(mode,prompt) {
  const selected=["auto","ask","agent"].includes(mode)?mode:"auto";
  const text=String(prompt);
  const explicitReadOnly=/\b(?:read[- ]only|no (?:file )?(?:edits|changes)|(?:do not|don't|never)\s+(?:edit|modify|change|write to|touch)\s+(?:any(?:thing| files?)?|(?:the|my|these|our) (?:files?|code|workspace|repository|repo))|(?:do not|don't)\s+make\s+(?:any\s+)?changes|without\s+(?:editing|modifying|changing)\s+(?:anything|(?:the\s+)?(?:files|code|workspace))|(?:just|only)\s+explain)\b/i.test(text);
  const readOnly=selected==="ask"||explicitReadOnly;
  // File access and GUI testing are separate capabilities. "Verify read-only controls"
  // describes the app under test, not a request to disable browser interaction.
  // Preserve conservative file policy and explicit global/GUI no-action instructions.
  const computerText=text.replace(/\bread[- ]only\s+(?:controls?|fields?|inputs?|textareas?|properties|property|attributes?|elements?|widgets?|buttons?|checkboxes|radio buttons?|form fields?|files?|workspace|repository|repo|code|filesystem)\b/gi,"");
  const computerReadOnly=selected==="ask"||/\b(?:read[- ]only|no (?:edits|changes)(?!\s+(?:to|in)\s+(?:(?:the|my|our)\s+)?(?:workspace|repository|repo|code|files?)\b)|(?:just|only)\s+(?:explain|inspect|observe)|(?:do not|don't|never)\s+(?:make\s+(?:any\s+)?changes(?!\s+(?:to|in)\s+(?:(?:the|my|our)\s+)?(?:workspace|repository|repo|code|files?)\b)|(?:edit|modify|change|touch)\s+(?:anything|(?:the\s+)?(?:application|app|website|site|page|browser|desktop))|(?:click|fill|submit|type|navigate|open|interact|operate)(?:\b))|(?:without)\s+(?:editing|modifying|changing)\s+anything)\b/i.test(computerText);

  const instruction=readOnly?"Read-only turn. Answer using the workspace tools. Do not make or attempt any file edits.":selected==="auto"?
    "Automatically infer intent from the current user request and this conversation. For explanations, questions, architecture, planning, options, analysis and code review, read relevant files and answer without modifying anything. When the user asks to implement, fix, refactor, update, create or otherwise change code, use the edit tools to accomplish the requested task. Interpret follow-ups in the context of earlier turns. Do not make unsolicited changes. If the requested outcome is materially ambiguous, answer or ask the user instead of modifying files. Staged edits are applied only after a successful run. Deletion and shell are unavailable.":
    "Use workspace tools to examine and modify relevant files when needed for the request. Edits are staged and applied only after a successful run. Deletion and shell are unavailable.";
  return {mode:selected,readOnly,computerReadOnly,instruction};
}
module.exports = { sameIdentity, profileUsable, safeModels, chooseModel, defaultModelChoice, routerModes, hash, attachmentAllowed, makeSnapshot, canApply, safeProfile, turnPolicy };
