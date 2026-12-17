"use strict";
const {BrowserControl,resolveTestURL}=require("./browser-control.cjs"),{testOrigin,verifyPublicOrigin}=require("./browser-target.cjs"),{randomUUID}=require("node:crypto");
class CompanionBrowser{
 constructor(origin,link,{verifyOrigin=verifyPublicOrigin}={}){if(testOrigin(origin)!==origin)throw Error("Invalid browser origin.");this.origin=origin;this.link=link;this.verify=verifyOrigin;this.session=randomUUID();this.turn=randomUUID();this.started=false;this.closed=false;}
 beginTurn(turn=randomUUID()){if(this.started)throw Error("Finish the previous browser task first.");this.turn=turn;this.session=randomUUID();}
 async start(){if(this.closed)throw Error("Computer session closed.");if(!this.started){await this.verify(this.origin);if(this.closed)throw Error("Computer session closed.");await this.link.request("begin",{session:this.session,origin:this.origin,turn:this.turn});this.started=true;}}
 async call(method,args={}){await this.start();if(this.closed)throw Error("Computer session closed.");return this.link.request(method,{session:this.session,...args});}
 open(url,reuse=true){return this.call("open",{url:resolveTestURL(url,this.origin),reuse:reuse!==false});}
 tabs(){return this.call("tabs");} select(tab){return this.call("select",{tab});} reload(){return this.call("reload");} inspect(){return this.call("inspect");} click(selector){return this.call("click",{selector});} fill(selector,value){return this.call("fill",{selector,value});} selectOption(selector,index){return this.call("option",{selector,index});} assertText(expected){return this.call("assert",{expected});} console(){return this.call("console");} screenshot(){return this.call("screenshot");}
 network(){return {origin:this.origin,dependencies:[],blockedOrigins:[],note:"Chrome companion uses the existing browser's normal network and authenticated session. It does not intercept subresources."};}
 allowDependency(){throw Error("Chrome companion uses normal Chrome networking; isolated-mode dependency authorizations are not applicable.");}
 async finishTurn(){try{for(let i=0;this.link.connected&&this.link.pending&&i<220;i++)await new Promise(resolve=>setTimeout(resolve,100));if(this.link.pending){await this.link.close();throw Error("Chrome companion was busy; tab cleanup could not be confirmed.");}if(!this.link.connected)throw Error("Chrome companion disconnected; tab cleanup could not be confirmed.");return await this.link.request("finish",{turn:this.turn});}finally{this.started=false;this.session=randomUUID();}}
 async close(){this.closed=true;if(this.started&&this.link.connected){if(this.link.pending){await this.link.close();return;}await this.link.request("release",{session:this.session},2500).catch(()=>{});}}
 tools(wrap){return BrowserControl.prototype.tools.call(this,wrap);}
}
module.exports={CompanionBrowser};
