"use strict";
// A tool round separates assistant narration from the next message. Never split ordinary token deltas.
class ResponseStream{
  constructor(){this.text="";this.boundary=false;}
  toolBoundary(){if(this.text.trim())this.boundary=true;}
  append(chunk){
    if(typeof chunk!=="string"||!chunk)return this.text;
    if(this.boundary){
      const trailing=this.text.match(/\n*$/)?.[0].length??0;
      const leading=chunk.match(/^\n*/)?.[0].length??0;
      this.text+="\n".repeat(Math.max(0,2-trailing-leading));this.boundary=false;
    }
    this.text+=chunk;return this.text;
  }
}
module.exports={ResponseStream};
