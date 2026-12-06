'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {quoteBooklets}=require('../src/core/booklet-quote.cjs');

function element(){
 return {value:'',textContent:'',hidden:false,disabled:false,children:[],handlers:{},style:{},
  addEventListener(key,fn){this.handlers[key]=fn;},focus(){},setAttribute(){},
  append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},
  querySelectorAll(){return this.children.flatMap(n=>n.children).filter(n=>n.type==='checkbox'&&n.checked);}};
}

test('painel prepara o rascunho do PDF recebido sem usar envio de mensagens',async()=>{
 const JID='5511999999999@s.whatsapp.net';
 const SECOND='5511888888888@s.whatsapp.net';
 const items=new Map(),$=id=>{if(!items.has(id))items.set(id,element());return items.get(id);};
 const calls=[],sent=[];
 const incoming={media_id:'pdf-recebido',mime:'application/pdf',filename:'apostila.pdf',media_kind:'document',kind:'document',timestamp:1700000000000};
 const outgoing={...incoming,media_id:'pdf-enviado',from_me:1};
 const window={whatsapp:{status:async()=>({state:'conectado'}),onChange:()=>{},
  conversations:async()=>[{jid:JID,name:'Teste'},{jid:SECOND,name:'Outro'}],
  messages:async jid=>jid===JID?[incoming,outgoing]:[],
  aiSettings:async()=>({enabled:false,allowedJids:[]}),
  bookletDraft:async(jid,ids,copies,layout)=>{
   calls.push([jid,[...ids],copies,layout]);
   return {...quoteBooklets([250],copies,layout),files:[{name:'apostila.pdf',pages:250}]};
  },
  sendText:async(...args)=>sent.push(args)
 }};
 const document={getElementById:$,addEventListener(){},createElement:element,createDocumentFragment:element};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/ui.js'),'utf8'),{window,document,Date,console});
 await new Promise(resolve=>setImmediate(resolve));
 await $('conversations').children[0].handlers.click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('bookletPanel').hidden,false);
 assert.equal($('bookletFiles').children.length,2);
 $('bookletFiles').children[1].children[0].checked=true;
 $('bookletLayout').value='together';
 await $('bookletForm').handlers.submit({preventDefault(){}});
 assert.deepEqual(calls,[[JID,['pdf-recebido'],1,'together']]);
 assert.match($('bookletResult').textContent,/Rascunho interno/);
 assert.match($('bookletResult').textContent,/125 folhas/);
 assert.match($('bookletResult').textContent,/43,50/);
 assert.deepEqual(sent,[]);
 await $('conversations').children[1].handlers.click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('bookletPanel').hidden,true);
 assert.equal($('bookletResult').textContent,'');
});
