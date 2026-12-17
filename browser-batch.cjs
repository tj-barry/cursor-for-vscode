"use strict";
const NAMES={fill:"browser_fill",click:"browser_click",select:"browser_select_option",assert:"browser_assert_text"};
function withBrowserBatch(tools){
  if(!Object.values(NAMES).every(n=>typeof tools[n]?.execute==="function"))return tools;
  const execute=async(args,ctx)=>{
    const steps=args?.steps;if(!Array.isArray(steps)||!steps.length||steps.length>12)return{isError:true,content:[{type:"text",text:"Provide 1-12 observed browser steps."}]};
    // Validate *all* steps before operating; each actual action still goes through
    // the host's original permission, scope, cancellation and tool budget checks.
    const plan=[];for(const step of steps){const name=NAMES[step?.operation];if(!Object.hasOwn(NAMES,step?.operation)||!name)return{isError:true,content:[{type:"text",text:"Unknown browser batch operation."}]};
      const selector=step.selector;if(step.operation!=="assert"&&(typeof selector!=="string"||!selector.trim()||selector.length>300))return{isError:true,content:[{type:"text",text:"Each action needs an observed selector."}]};
      if(step.operation==="fill"&&(typeof step.value!=="string"||step.value.length>2000)||step.operation==="select"&&(!Number.isInteger(step.index)||step.index<0||step.index>=100)||step.operation==="assert"&&(typeof step.expected!=="string"||!step.expected.trim()||step.expected.length>1000))return{isError:true,content:[{type:"text",text:"Invalid browser batch argument."}]};
      plan.push({name,params:step.operation==="fill"?{selector,value:step.value}:step.operation==="select"?{selector,index:step.index}:step.operation==="assert"?{expected:step.expected}:{selector}});
    }
    const observations=[];let stopped=false;
    for(const {name,params} of plan){if(ctx?.signal?.aborted){stopped=true;break;}try{const result=await tools[name].execute(params,ctx);observations.push({operation:name,result});if(result?.isError||result?.passed===false||result?.filled===false){stopped=true;break;}}catch{observations.push({operation:name,error:"Action failed."});stopped=true;break;}}
    return{completed:observations.length,requested:plan.length,stopped,observations};
  };
  return{...tools,browser_batch:{description:"Efficiently execute sequential fill, click, native select and visible text assertions on the current managed tab using previously observed selectors. Each step uses the normal approval and scope checks. Stops at the first failure or cancellation. Do not repeat completed steps.",inputSchema:{type:"object",properties:{steps:{type:"array",minItems:1,maxItems:12,items:{type:"object",properties:{operation:{type:"string",enum:Object.keys(NAMES)},selector:{type:"string"},value:{type:"string"},index:{type:"integer"},expected:{type:"string"}},required:["operation"],additionalProperties:false}}},required:["steps"],additionalProperties:false},execute}};
}
module.exports={withBrowserBatch};
