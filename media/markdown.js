"use strict";
(function(root){
  function inline(text){
    const parts=String(text).split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g);
    return parts.filter(Boolean).map(t=>t[0]==="`"&&t.endsWith("`")?{type:"code",text:t.slice(1,-1)}:t.startsWith("**")&&t.endsWith("**")?{type:"strong",text:t.slice(2,-2)}:t.startsWith("*")&&t.endsWith("*")?{type:"em",text:t.slice(1,-1)}:{type:"text",text:t});
  }
  function parse(text){
    const lines=String(text).replace(/\r\n/g,"\n").split("\n");const blocks=[];
    let i=0;
    const boundary=line=>!line.trim()||/^\s*```/.test(line)||/^#{1,4}\s/.test(line)||/^\s*(?:[-*+] |\d+\. )/.test(line)||/^>\s?/.test(line);
    while(i<lines.length){
      const line=lines[i];if(!line.trim()){i++;continue;}
      const fence=line.match(/^\s*```\s*([^\s`]*)/);
      if(fence){i++;const data=[];while(i<lines.length&&!/^\s*```\s*$/.test(lines[i]))data.push(lines[i++]);if(i<lines.length)i++;blocks.push({type:"code",lang:fence[1],text:data.join("\n")});continue;}
      const heading=line.match(/^(#{1,4})\s+(.+)/);if(heading){blocks.push({type:"heading",level:heading[1].length,text:heading[2]});i++;continue;}
      const bullet=line.match(/^\s*([-*+]|\d+\.)\s+(.*)/);
      if(bullet){const ordered=/^\d/.test(bullet[1]),items=[];while(i<lines.length){const entry=lines[i].match(/^\s*([-*+]|\d+\.)\s+(.*)/);if(!entry||/^\d/.test(entry[1])!==ordered)break;items.push(entry[2]);i++;}blocks.push({type:"list",ordered,items});continue;}
      if(/^>\s?/.test(line)){const quote=[];while(i<lines.length&&/^>\s?/.test(lines[i]))quote.push(lines[i++].replace(/^>\s?/,""));blocks.push({type:"quote",text:quote.join(" ")});continue;}
      const para=[line];i++;while(i<lines.length&&!boundary(lines[i]))para.push(lines[i++]);blocks.push({type:"paragraph",text:para.join(" ")});
    }return blocks;
  }
  const api={inline,parse};if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.CursorMarkdown=api;
})(typeof globalThis!=="undefined"?globalThis:this);
