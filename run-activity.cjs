"use strict";
// Display only observed lifecycle/tool activity, never prompts, commands or tool output.
const TOOL_LABELS=Object.freeze({read:"Reading files",grep:"Searching code",glob:"Finding files",ls:"Listing workspace files",edit:"Editing files",shell:"Running terminal command",mcp:"Using computer tool",other:"Running a tool"});
class RunActivity{
  constructor(now=Date.now()){
    this.startedAt=now;this.endedAt=null;this.state="running";this.phase="Checking account and available models";this.cancellable=true;
    this.active=new Map();this.seen=new Set();this.completed=0;this.errors=0;
  }
  stage(phase){if(this.state==="running")this.phase=phase;}
  tool(event){
    if(this.state!=="running"||!this.cancellable)return;
    const name=Object.hasOwn(TOOL_LABELS,event.name)?event.name:"other",id=typeof event.call_id==="string"&&event.call_id?event.call_id:null;
    if(event.status==="running"){
      if(id&&this.seen.has(id))return;
      this.active.set(id??"anonymous:"+name,name);this.phase=TOOL_LABELS[name];
    }else if(event.status==="completed"||event.status==="error"){
      this.active.delete(id??"anonymous:"+name);
      if(id&&!this.seen.has(id)){this.seen.add(id);if(event.status==="completed")this.completed++;else this.errors++;}
      this.phase="Waiting for next agent step";
    }
  }
  responding(){this.stage("Receiving response");}
  stop(){if(this.state==="running"&&this.cancellable){this.state="stopping";this.phase="Waiting for cancellation";}}
  finalizing(phase){this.cancellable=false;this.active.clear();if(this.state==="stopping")this.phase="Finishing cancellation and review";else this.stage(phase);}
  finish(outcome,now=Date.now()){
    if(this.endedAt!==null)return;
    this.state=["completed","stopped","failed"].includes(outcome)?outcome:"failed";this.endedAt=Math.max(now,this.startedAt);this.cancellable=false;this.active.clear();this.phase="";
  }
  view(){return{state:this.state,startedAt:this.startedAt,endedAt:this.endedAt,cancellable:this.cancellable,phase:this.state==="running"&&this.active.size&&this.phase!=="Waiting for approval"&&[...this.active.values()].at(-1)!=="mcp"?TOOL_LABELS[[...this.active.values()].at(-1)]:this.phase,completed:this.completed,errors:this.errors};}
}
module.exports={RunActivity};
