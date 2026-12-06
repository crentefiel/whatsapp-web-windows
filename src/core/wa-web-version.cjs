'use strict';
const WA_METADATA_URL='https://web.whatsapp.com/sw.js';
const CACHE_MS=10*60*1000;
const FETCH_MS=4500;
const MAX_METADATA=512*1024;

function parseWebVersion(text){
 if(typeof text!=='string'||text.length>MAX_METADATA)return undefined;
 const m=/\\?"client_revision\\?"\s*:\s*([0-9]{6,12})(?=\s*[,}])/.exec(text);
 if(!m)return undefined;
 const n=Number(m[1]);
 return Number.isSafeInteger(n)&&n>0?[2,3000,n]:undefined;
}

async function readWebVersion(fetcher=globalThis.fetch){
 try{
  const response=await fetcher(WA_METADATA_URL,{redirect:'error',signal:AbortSignal.timeout(FETCH_MS)});
  if(!response.ok||!response.body)return undefined;
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let size=0,text='';
  try{
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>MAX_METADATA){void reader.cancel().catch(()=>{});return undefined;}
    text+=decoder.decode(value,{stream:true});
   }
   return parseWebVersion(text+decoder.decode());
  }finally{reader.releaseLock();}
 }catch{return undefined;}
}

class WhatsAppWebVersion {
 constructor({load=readWebVersion,now=Date.now}={}){
  this.load=load;this.now=now;this.cached=undefined;this.expires=0;
 }
 async get(){
  if(this.cached&&this.now()<this.expires)return [...this.cached];
  const found=await this.load();
  if(found){this.cached=[...found];this.expires=this.now()+CACHE_MS;}
  return found?[...found]:undefined;
 }
 invalidate(){this.cached=undefined;this.expires=0;}
}

module.exports={parseWebVersion,readWebVersion,WhatsAppWebVersion};
