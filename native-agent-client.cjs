"use strict";
const {fork}=require("node:child_process"),path=require("node:path"),crypto=require("node:crypto");
const {cleanWorkerEnv}=require("./native-workspace.cjs");
class EventQueue{
  constructor(){this.values=[];this.waiters=[];this.closed=false;this.error=null;}
  push(v){if(this.closed)return;if(this.waiters.length)this.waiters.shift().resolve({value:v,done:false});else this.values.push(v);}
  finish(error=null){if(this.closed)return;this.closed=true;this.error=error;for(const w of this.waiters.splice(0))error?w.reject(error):w.resolve({done:true});}
  next(){if(this.values.length)return Promise.resolve({value:this.values.shift(),done:false});if(this.closed)return this.error?Promise.reject(this.error):Promise.resolve({done:true});return new Promise((resolve,reject)=>this.waiters.push({resolve,reject}));}
  [Symbol.asyncIterator](){return this;}
}
const error=()=>new Error("Native SDK worker unavailable or failed; inspect workspace changes before retrying.");
class NativeAgentClient{
  constructor(child,cwd){this.child=child;this.cwd=cwd;this.current=null;this.closed=false;this.initialized=false;this.init=null;this.exited=new Promise(resolve=>child.once("exit",resolve));child.on("message",m=>this.message(m));child.on("error",()=>this.fail());child.on("exit",()=>this.fail());}
  static async create({key,model,cwd,scratch,sdkStorage,forkProcess=fork}){
    const child=forkProcess(path.join(__dirname,"native-runtime-worker.cjs"),[],{execArgv:[],env:cleanWorkerEnv(),stdio:["ignore","ignore","ignore","ipc"],cwd:__dirname});
    const client=new NativeAgentClient(child,cwd);
    try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{client.init=null;reject(error());},45000);client.init={resolve:()=>{clearTimeout(timer);resolve();},reject:e=>{clearTimeout(timer);reject(e);}};client.post({type:"init",key,model,cwd,scratch,sdkStorage});});return client;}
    catch(e){await client[Symbol.asyncDispose]();throw e;}
  }
  post(message){if(!this.child.connected){this.fail();return;}try{this.child.send(message,e=>{if(e)this.fail();});}catch{this.fail();}}
  message(m){if(!m||typeof m.type!=="string")return;if(m.type==="ready"&&this.init){this.initialized=true;this.init.resolve();this.init=null;return;}if(m.type==="initError"){this.fail();return;}
    const r=this.current;if(!r||m.id!==r.id)return;
    if(m.type==="event"&&m.event){if(r.queue.values.length>=2000){this.fail();void this[Symbol.asyncDispose]();return;}r.queue.push(m.event);}
    if(m.type==="result"){r.finished=true;clearTimeout(r.stopTimer);r.queue.finish();r.resolve(m.result);this.current=null;}
    if(m.type==="runError"){r.finished=true;clearTimeout(r.stopTimer);r.queue.finish(error());r.reject(error());this.current=null;}
  }
  fail(){if(this.init){this.init.reject(error());this.init=null;}if(this.current){const r=this.current;this.current=null;r.finished=true;clearTimeout(r.stopTimer);r.queue.finish(error());r.reject(error());}}
  async send(prompt,{model}={}){if(this.closed||!this.initialized||this.current||!this.child.connected)throw error();const queue=new EventQueue(),id=crypto.randomUUID();let resolve,reject;const result=new Promise((a,b)=>{resolve=a;reject=b;});result.catch(()=>{});const r={id,queue,resolve,reject,finished:false};this.current=r;this.post({type:"send",id,prompt,cwd:this.cwd,model});
    return{stream:()=>queue,wait:()=>result,cancel:async()=>{if(!r.finished){this.post({type:"cancel",id});clearTimeout(r.stopTimer);r.stopTimer=setTimeout(()=>{if(!r.finished)void this[Symbol.asyncDispose]();},10000);r.stopTimer.unref?.();}}};}
  async [Symbol.asyncDispose](){if(this.closed)return;this.closed=true;this.post({type:"close"});let timeout;await Promise.race([this.exited,new Promise(resolve=>{timeout=setTimeout(resolve,3000);})]);clearTimeout(timeout);if(this.child.exitCode===null&&this.child.signalCode===null)this.child.kill();this.fail();}
}
module.exports={NativeAgentClient,EventQueue};
