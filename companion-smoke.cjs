'use strict';
const http=require('node:http'),{randomUUID}=require('node:crypto');
const {CompanionBrowser}=require('./companion-browser.cjs');
const assert=(value,message)=>{if(!value)throw Error(message);};
async function verifyCompanion(link,{makeBrowser=origin=>new CompanionBrowser(origin,link)}={}){
 if(!link.connected||link.pending)throw Error('Pair an idle Chrome companion first.');
 const before=await link.request('list');assert(Array.isArray(before)&&!before.length,'For diagnostics, remove any existing tabs from the managed Cursor group first.');
 const id=randomUUID(),route='/control-tower-diagnostic-'+id;
 const server=http.createServer((req,res)=>{
  if(req.url!==route){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'"});
  res.end('<!doctype html><title>Cursor companion diagnostic</title><h1>Companion diagnostic ready</h1><label>Name <input id="name"></label><label>Choice <select id="choice"><option>One</option><option>Two</option></select></label><button id="submit">Submit</button><p id="result"></p><script>document.getElementById("submit").onclick=()=>{document.getElementById("result").textContent="Result: "+document.getElementById("name").value+" "+document.getElementById("choice").value;};</script>');
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port,checks=[];let browser,opened=false,cleanup;
 try{
  browser=makeBrowser(origin);const tab=await browser.open(route,false);opened=true;assert(tab.reused===false&&tab.url===origin+route,'New scoped tab was not verified');checks.push('managed tab creation');
  const page=await browser.inspect();assert(page.title==='Cursor companion diagnostic'&&['name','choice','submit'].every(id=>page.controls.some(c=>c.id===id)),'Expected synthetic controls missing');checks.push('DOM inspection');
  assert((await browser.fill('#name','Synthetic only')).filled,'Input not filled');assert((await browser.selectOption('#choice',1)).selected.label==='Two','Selection failed');await browser.click('#submit');assert((await browser.assertText('Result: Synthetic only Two')).passed,'Interactive assertion failed');checks.push('fill, select, click and assertion');
  const shot=await browser.screenshot();assert(shot.content?.[0]?.type==='image'&&shot.content[0].data?.length>100,'No screenshot evidence');checks.push('screenshot');
  let rejected=false;try{await browser.open('http://127.0.0.1:1/');}catch{rejected=true;}assert(rejected,'Out-of-origin navigation accepted');checks.push('origin guard');
  await browser.reload();assert((await browser.assertText('Companion diagnostic ready')).passed&&!(await browser.assertText('Result: Synthetic only Two')).passed,'Reload did not reset synthetic page');checks.push('reload');
 }finally{
  try{if(browser?.started||opened){cleanup=await browser.finishTurn();assert(cleanup.closed===1&&cleanup.failed===0&&cleanup.preserved===0,'Synthetic tab cleanup was not verified: '+JSON.stringify(cleanup));}if(browser)await browser.close();}finally{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
 }
 assert((await link.request('list')).length===0,'Unexpected managed tabs remain');checks.push('task-owned tab cleanup');
 return checks;
}
module.exports={verifyCompanion};
