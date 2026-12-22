'use strict';const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');const {createOrchestrationApi,resolveOrchestrationModel}=require('../orchestration-bridge.cjs');
function fixture(){let trusted=true,consent='Allow session',profile={id:'personal'},calls=0;const view={profile:()=>profile,modelId:'model',turnActive:false};const vscode={workspace:{get isTrusted(){return trusted;},workspaceFolders:[{uri:{toString:()=> 'file:///synthetic'}}]},window:{showWarningMessage:async()=>consent}};const api=createOrchestrationApi({vscode,view,generate:async()=>{calls++;return '{"plan":"test"}';}});return {api,view,get calls(){return calls;},setTrust(v){trusted=v;},setConsent(v){consent=v;}};}
test('bridge requires explicit trusted workspace and consent',async()=>{const f=fixture();await assert.rejects(f.api.authorize({workspaceUri:'file:///other'}));f.setConsent(undefined);await assert.rejects(f.api.authorize({workspaceUri:'file:///synthetic'}),/declined/);});
test('session binds workspace/account and idempotently returns same request',async()=>{const f=fixture();const h=await f.api.authorize({workspaceUri:'file:///synthetic'});const request={version:1,requestId:randomUUID(),prompt:'synthetic'};assert.equal(await h.generate(request),'{"plan":"test"}');assert.equal(await h.generate(request),'{"plan":"test"}');assert.equal(f.calls,1);await assert.rejects(h.generate({...request,prompt:'changed'}),/different input/);f.setTrust(false);await assert.rejects(h.generate(request),/no longer authorized/);});

const catalog=[{id:'auto-smart',parameters:[{id:'optimize_for',values:[{value:'cost'}]}]},{id:'composer-2.5',parameters:[{id:'thinking',values:[{value:'high'}]}],variants:[{isDefault:true,params:[{id:'thinking',value:'high'}]}]}];
const Cursor={models:{list:async()=>catalog}};
test('bridge maps authorized router selection to SDK model object',async()=>{assert.deepEqual(await resolveOrchestrationModel({Cursor,key:'fake',selection:'@router/cost',valid:()=>true}),{id:'auto-smart',params:[{id:'optimize_for',value:'cost'}]});});
test('bridge preserves valid fixed model default variant',async()=>{assert.deepEqual(await resolveOrchestrationModel({Cursor,key:'fake',selection:'composer-2.5',valid:()=>true}),{id:'composer-2.5',params:[{id:'thinking',value:'high'}]});});
test('bridge rejects unavailable route instead of falling back',async()=>{await assert.rejects(resolveOrchestrationModel({Cursor,key:'fake',selection:'@router/intelligence',valid:()=>true}),/Router mode unavailable/);});
test('bridge rejects authority change during fresh model lookup',async()=>{let valid=true;await assert.rejects(resolveOrchestrationModel({Cursor:{models:{list:async()=>{valid=false;return catalog;}}},key:'fake',selection:'@router/cost',valid:()=>valid}),/authority changed/);});
test('durable grant enables silent restart only for identical workspace, account, model and policy, and can be revoked',async()=>{
 let grant,dialogCount=0,model='model',profile={id:'one'},trusted=true;
 const store={get:()=>grant,update:async(_,value)=>{grant=value}};
 const view={profile:()=>profile,get modelId(){return model},turnActive:false,ensureOrchestrationReady:async()=>{}};
 const vscode={workspace:{get isTrusted(){return trusted},workspaceFolders:[{uri:{toString:()=> 'file:///synthetic'}}]},window:{showWarningMessage:async()=>{dialogCount++;return 'Allow restart'}}};
 const config={vscode,view,storage:store,generate:async()=> '{"plan":"ok"}'};
 let api=createOrchestrationApi(config);const scope='a'.repeat(64),args={workspaceUri:'file:///synthetic',scope};
 await assert.rejects(api.authorize({...args,mode:'resume'}),/missing/);assert.equal(dialogCount,0);
 await api.authorize({...args,mode:'persist'});assert.equal(dialogCount,1);
 api=createOrchestrationApi(config);const h=await api.authorize({...args,mode:'resume'});assert.equal(dialogCount,1);
 const request={version:1,requestId:randomUUID(),prompt:'synthetic'};assert.equal(await h.generate(request),'{"plan":"ok"}');
 await assert.rejects(api.authorize({...args,scope:'b'.repeat(64),mode:'resume'}),/changed/);
 model='different';await assert.rejects(api.authorize({...args,mode:'resume'}),/changed/);model='model';
 profile={id:'other'};await assert.rejects(h.generate({...request,requestId:randomUUID()}),/no longer authorized/);profile={id:'one'};
 await api.revoke();await assert.rejects(h.generate(request),/no longer authorized/);assert.equal(dialogCount,1);
});
test('selected saved chat is scoped to planning/implementation and not automatically included in fresh review',async()=>{
 const profile={id:'one'},sessionId=randomUUID();let actual='',read=0;
 const view={profile:()=>profile,modelId:'model',turnActive:false};
 const vscode={workspace:{isTrusted:true,workspaceFolders:[{uri:{toString:()=> 'file:///synthetic'}}]},window:{showWarningMessage:async()=> 'Allow session'}};
 const api=createOrchestrationApi({vscode,view,chooseSession:async()=>sessionId,readSession:async args=>{assert.equal(args.workspaceUri,'file:///synthetic');assert.equal(args.id,sessionId);read++;return 'prior context';},generate:async({prompt})=>{actual=prompt;return '{"plan":"ok"}'}});
 assert.equal(await api.chooseSession({workspaceUri:'file:///synthetic'}),sessionId);
 await assert.rejects(api.chooseSession({workspaceUri:'file:///other'}),/Trusted/);
 const h=await api.authorize({workspaceUri:'file:///synthetic',sessions:{architect:sessionId}});
 const req={version:1,requestId:randomUUID(),prompt:'current'};
 await assert.rejects(h.generate({...req,role:'reviewer',sessionId}),/not authorized/);
 await h.generate({...req,role:'architect',sessionId});assert.match(actual,/prior context/);assert.equal(read,1);
 await h.generate({...req,requestId:randomUUID()});assert.equal(actual,'current');assert.equal(read,1);
});
