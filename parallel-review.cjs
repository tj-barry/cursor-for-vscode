"use strict";
function parallelTool({run,valid=()=>true}){
  let used=false;
  return{description:"Optionally delegate two independent read-only code investigations in parallel. Use only when independent findings are genuinely useful. They share no edits or computer/MCP access. Each invokes the selected model and consumes additional usage. Once per user turn.",inputSchema:{type:"object",properties:{tasks:{type:"array",minItems:2,maxItems:2,items:{type:"string",maxLength:1000}}},required:["tasks"],additionalProperties:false},execute:async(args,ctx)=>{
    if(used||!valid()||ctx?.signal?.aborted)return{isError:true,content:[{type:"text",text:"Parallel review unavailable or already used."}]};
    if(!Array.isArray(args?.tasks)||args.tasks.length!==2||args.tasks.some(x=>typeof x!=="string"||!x.trim()||x.length>1000))return{isError:true,content:[{type:"text",text:"Provide two independent read-only investigations."}]};
    used=true;const results=await Promise.all(args.tasks.map(async(task,index)=>{try{const value=await run(task,ctx?.signal,index);return{index:index+1,...value};}catch{return{index:index+1,status:"error",finding:"Reviewer unavailable; no result inferred."};}}));return{results};
  }};
}
module.exports={parallelTool};
