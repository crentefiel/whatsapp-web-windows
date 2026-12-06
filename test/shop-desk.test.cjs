'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../src/core/database.cjs');
const {ShopDesk,outsideHours,quoteAsked}=require('../src/core/shop-desk.cjs');
const {LearningMemory}=require('../src/core/learning-memory.cjs');
const {AiSettings,AutoResponder}=require('../src/core/ai-replies.cjs');
const A='5511999999999@s.whatsapp.net';
const vault={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function open(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sorriso-loja-'));
 const store=new Store(dir);
 return{dir,store,desk:new ShopDesk(store),close(){store.close();fs.rmSync(dir,{recursive:true,force:true});}};
}
test('horário nasce desligado e a frase de orçamento é reconhecida',()=>{
 const row={enabled:true,days:'1,2,3,4,5',start:'08:00',end:'18:00'};
 assert.equal(outsideHours({...row,enabled:false},new Date(2026,11,7,19,0)),false);
 assert.equal(outsideHours(row,new Date(2026,11,6,10,0)),true,'domingo');
 assert.equal(outsideHours(row,new Date(2026,11,7,10,0)),false,'segunda de manhã');
 assert.equal(outsideHours(row,new Date(2026,11,7,18,0)),true,'no fechamento');
 assert.equal(quoteAsked('Quero um orçamento da apostila'),true);
 assert.equal(quoteAsked('Estou levando minha mãe'),false);
});
test('nota não sai do contato e frases prontas não passam de um texto guardado',()=>{
 const x=open();try{
  assert.equal(x.desk.hours().enabled,false);
  assert.equal(x.desk.phrases().length,3);
  assert.equal(x.desk.saveNote(A,'espera o arquivo'),'espera o arquivo');
  assert.equal(x.desk.note(A),'espera o arquivo');
  assert.equal(x.desk.saveNote(A,'  '),'');
  assert.equal(x.desk.note(A),'');
  const added=x.desk.addPhrase('Manda em PDF');
  assert.equal(x.desk.phrases().some(item=>item.id===added.id),true);
  assert.equal(x.desk.deletePhrase(added.id).some(item=>item.id===added.id),false);
  const saved=x.desk.saveHours({enabled:true,start:'08:00',end:'18:00',days:'1,2,3,4,5',phrase:'Estamos fechados agora.'});
  assert.equal(saved.enabled,true);
  assert.equal(x.desk.phrase(),'Estamos fechados agora.');
 }finally{x.close();}
});
test('fora do horário não chama a API e deixa a frase para aprovar',async()=>{
 const x=open();try{
  const learning=new LearningMemory(x.store);
  learning.setMode('automatic');
  const settings=new AiSettings(x.dir,vault);
  settings.update({baseUrl:'http://localhost:11434/v1',model:'modelo',responseScope:'all',enabled:true});
  let calls=0;const sent=[];
  const desk={outside:()=>true,phrase:()=>'Estamos fechados agora.'};
  const ai=new AutoResponder({settings,client:{status:{state:'conectado'},sendText:async(...args)=>sent.push(args)},
   store:x.store,learning,desk,delayMs:1,fetchImpl:async()=>{calls++;return{ok:true,text:async()=>'{}'};}});
  ai.handleIncoming({jid:A,id:'fechado',fromMe:false,type:'text',text:'Quanto custa?',timestamp:Date.now()},'tempo_real');
  await wait(40);
  assert.equal(calls,0);
  assert.equal(sent.length,0);
  assert.equal(learning.suggestion(A).answer,'Estamos fechados agora.');
  learning.setMode('observation');
  ai.handleIncoming({jid:A,id:'obs',fromMe:false,type:'text',text:'Quanto custa?',timestamp:Date.now()},'tempo_real');
  await wait(20);
  assert.equal(learning.suggestion(A).question_id,'fechado');
  ai.stop();
 }finally{x.close();}
});
test('mensagens seguidas esperam e viram uma consulta só',async()=>{
 const x=open();try{
  const learning=new LearningMemory(x.store);
  learning.setMode('suggestion');
  const settings=new AiSettings(x.dir,vault);
  settings.update({baseUrl:'http://localhost:11434/v1',model:'modelo',responseScope:'all',enabled:true});
  let calls=0;
  const ai=new AutoResponder({settings,client:{status:{state:'conectado'},sendText:async()=>{}},
   store:x.store,learning,delayMs:80,fetchImpl:async()=>{calls++;return{ok:true,text:async()=>JSON.stringify({choices:[{message:{content:'Posso ajudar.'}}]})};}});
  const msg=(id,text)=>({jid:A,id,fromMe:false,participant:'',senderName:'',type:'text',text,quotedId:null,timestamp:Date.now()});
  x.store.save(msg('um','Quero um orçamento'));
  x.store.save(msg('dois','frente e verso'));
  ai.handleIncoming(msg('um','Quero um orçamento'),'tempo_real');
  ai.handleIncoming(msg('dois','frente e verso'),'tempo_real');
  await wait(30);
  assert.equal(calls,0);
  await wait(120);
  assert.equal(calls,1);
  ai.stop();
 }finally{x.close();}
});
