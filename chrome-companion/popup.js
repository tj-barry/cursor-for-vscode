"use strict";
const $=id=>document.getElementById(id);
async function send(type,extra={}){const r=await chrome.runtime.sendMessage({type,...extra});if(r?.error)throw Error(r.error);return r;}
async function refresh(){const s=await send("status");$("connection").textContent=s.connected?"Connected":s.paired?"Waiting for VS Code":"Not paired";$("summary").textContent=s.managed+" managed tab"+(s.managed===1?"":"s")+" in the Cursor group.";$("disconnect").disabled=!s.paired;}
async function act(id,fn){$(id).disabled=true;try{await fn();await refresh();}catch(e){$("status").textContent=e.message;}finally{$(id).disabled=false;}}
$("pair").onclick=()=>act("pair",async()=>{await send("pair",{token:$("code").value.trim()});$("code").value="";$("status").textContent="Pairing started. Connection can take a few seconds.";});
$("adopt").onclick=()=>act("adopt",async()=>{await send("adopt");$("status").textContent="Current tab added to the managed group.";});
$("disconnect").onclick=()=>act("disconnect",async()=>{await send("disconnect");$("status").textContent="Disconnected; existing tabs remain open.";});
void refresh();setInterval(()=>void refresh().catch(()=>{}),2000);
