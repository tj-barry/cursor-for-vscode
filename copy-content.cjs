"use strict";
const MAX_COPY_CHARS=1000000;
function replyText(messages,id){const m=Array.isArray(messages)?messages.find(m=>m?.role==="assistant"&&m.id===id&&m.done===true):null;return typeof m?.text==="string"&&m.text.trim()?m.text:null;}
function lastResult(messages){
  if(!Array.isArray(messages))return null;
  let index=-1;for(let i=messages.length-1;i>=0;i--){const m=messages[i];if(m?.role==="assistant"&&m.done===true&&typeof m.text==="string"&&m.text.trim()){index=i;break;}}
  if(index<0)return null;
  const parts=[messages[index].text];
  for(let i=index+1;i<messages.length;i++){
    const m=messages[i];if(m?.role==="user"||m?.role==="assistant")break;
    if(m?.role==="event"&&typeof m.text==="string"&&m.text.trim())parts.push(m.text);
    if(m?.role==="changes"&&Array.isArray(m.changes)){
      const lines=m.changes.filter(c=>typeof c.rel==="string"&&["modified","created","deleted"].includes(c.kind)).map(c=>`- ${c.kind}: ${c.rel}`);
      if(lines.length)parts.push("Files changed during turn"+(m.partial?" (partial review)":"")+":\n"+lines.join("\n"));
    }
  }
  return parts.join("\n\n");
}
function copyable(text){return typeof text==="string"&&text.length>0&&text.length<=MAX_COPY_CHARS;}
module.exports={MAX_COPY_CHARS,replyText,lastResult,copyable};
