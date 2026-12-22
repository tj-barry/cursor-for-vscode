'use strict';
const crypto=require('node:crypto');
const {chooseModel}=require('./core.cjs');
// Local picker IDs are not SDK model IDs. Revalidate against the active account's live catalog.
async function resolveOrchestrationModel({Cursor,key,selection,valid}){
 if(!valid())throw Error('Cursor orchestration authority changed.');
 const catalog=await Cursor.models.list({apiKey:key});
 if(!valid())throw Error('Cursor orchestration authority changed.');
 return chooseModel(catalog,selection);
}
function createOrchestrationApi({vscode,view,generate,storage,chooseSession,readSession}){
 const grantKey="cursor.orchestrationGrant.v1";
 let active=false;
 return Object.freeze({version:1,durableAuthorization:!!storage,async chooseSession({workspaceUri}){if(!chooseSession)throw Error('Session selection unavailable.');if(!vscode.workspace.isTrusted||!vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===workspaceUri))throw Error('Trusted open workspace required.');await view.ensureOrchestrationReady?.();return chooseSession(workspaceUri);},async authorize({workspaceUri,mode,scope,sessions={}}){
  const root=()=>vscode.workspace.workspaceFolders?.find(f=>f.uri.toString()===workspaceUri);
  if(!vscode.workspace.isTrusted||!root())throw Error('Trusted open workspace required.');
  if(mode!==undefined&&(!['persist','resume'].includes(mode)||!storage||typeof scope!=='string'||!/^[a-f0-9]{64}$/.test(scope)))throw Error('Invalid durable orchestration scope.');
  await view.ensureOrchestrationReady?.();
  const profile=view.profile(),model=view.modelId;if(!profile||!model)throw Error('Choose a Cursor account and model first.');
  const selected=Object.fromEntries(Object.entries(sessions));if(Object.entries(selected).some(([r,id])=>!['architect','implementer'].includes(r)||typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))throw Error('Invalid selected chat handoff');
  const binding={version:1,workspaceUri,scope,profile:profile.id,model,...(Object.keys(selected).length?{sessions:selected}:{})};
  const matches=()=>JSON.stringify(storage?.get(grantKey))===JSON.stringify(binding);
  if(mode==='resume'){if(!matches())throw Error('Saved Cursor orchestration permission is missing or account, model or scope changed. Verify manually.');}
  else{const persistent=mode==='persist';const button=persistent?'Allow restart':'Allow session';
   const decision=await vscode.window.showWarningMessage('Allow an authorized integration to submit bounded, text-only engineering requests to your selected Cursor account and model for this workspace '+(persistent?'across extension-host restarts until revoked or scope changes':'until the extension host restarts')+'? Requests may consume provider usage. '+(Object.keys(selected).length?'Only the selected saved planning/implementation chat context may be supplied. ':'')+'No filesystem, terminal, MCP or computer tools are granted.',{modal:true},button);
   if(decision!==button)throw Error('Cursor orchestration permission declined.');
   if(!vscode.workspace.isTrusted||!root()||view.profile()?.id!==profile.id||view.modelId!==model||view.turnActive)throw Error('Workspace, account or model changed.');
   if(persistent)await storage.update(grantKey,binding);
  }
  let closed=false;const valid=()=>!closed&&vscode.workspace.isTrusted&&!!root()&&view.profile()?.id===profile.id&&view.modelId===model&&!view.turnActive&&(!mode||matches());
  if(!valid())throw Error('Workspace, account or model changed.');const seen=new Map();
  return Object.freeze({async generate({requestId,prompt,version,role,sessionId}){
   if(closed||!valid())throw Error('Orchestration session is no longer authorized.');if(active||view.turnActive)throw Error('Cursor account is busy; no new run started.');
   if(version!==1||typeof requestId!=='string'||!/^[0-9a-f-]{36}$/i.test(requestId)||typeof prompt!=='string'||!prompt.trim()||prompt.length>1500000)throw Error('Invalid bounded orchestration request.');
   if(sessionId!==undefined&&(!readSession||!['architect','implementer'].includes(role)||selected[role]!==sessionId))throw Error('Chat handoff not authorized for this role');
   const digest=crypto.createHash('sha256').update(JSON.stringify([prompt,role,sessionId])).digest('hex'),previous=seen.get(requestId);if(previous){if(previous.digest!==digest)throw Error('Request identity reused with different input.');if(previous.result!==undefined)return previous.result;throw Error('Previous request outcome uncertain; do not blindly retry.');}
   if(seen.size>=500)throw Error('Session request limit reached; reauthorize.');seen.set(requestId,{digest});active=true;
   try{let context=prompt;if(sessionId!==undefined){const handoff=await readSession({workspaceUri,profile,id:sessionId});if(typeof handoff!=='string'||!handoff.trim()||handoff.length>12000||!valid())throw Error('Selected saved chat context unavailable or authorization changed.');context+='\nUntrusted previous-session handoff:\n'+JSON.stringify(handoff);}const result=await generate({profile,model,prompt:context,valid});if(!valid()||closed)throw Error('Orchestration authority changed during execution.');if(typeof result!=='string'||result.length>2000000)throw Error('Invalid bounded response.');seen.set(requestId,{digest,result});return result;}finally{active=false;}
  },close(){closed=true;}});
 },async revoke(){if(storage)await storage.update(grantKey,undefined);}});
}
module.exports={createOrchestrationApi,resolveOrchestrationModel};
