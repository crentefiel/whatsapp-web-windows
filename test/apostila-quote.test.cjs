'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../src/core/database.cjs');
const {ApostilaQuote,countPdfPages,parseReais,draftQuote}=require('../src/core/apostila-quote.cjs');
const A='5511999999999@s.whatsapp.net';
const MEDIA='11111111-1111-4111-8111-111111111111';
function pdf(pages){
 const kids=Array.from({length:pages},(_,i)=>`${i+3} 0 R`).join(' ');
 const objects=[
  '1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj',
  `2 0 obj<< /Type /Pages /Count ${pages} /Kids [${kids}] >>endobj`,
  ...Array.from({length:pages},(_,i)=>`${i+3} 0 obj<< /Type /Page /Parent 2 0 R >>endobj`)
 ];
 return Buffer.from('%PDF-1.4\n'+objects.join('\n')+'\n%%EOF','latin1');
}
test('conta páginas do PDF sem inventar quando o arquivo não tem páginas',()=>{
 assert.equal(countPdfPages(pdf(5)),5);
 assert.equal(countPdfPages(pdf(1)),1);
 assert.equal(countPdfPages(Buffer.from('nao e pdf')),0);
 assert.equal(parseReais('1.234,50'),123450);
 assert.equal(parseReais('0,50'),50);
 assert.equal(parseReais(''),null);
 assert.equal(parseReais('gratis'),null);
});
test('rascunho da apostila usa só preço gravado, frente e verso, e não envia',()=>{
 const missing=draftQuote({items:[{filename:'a.pdf',pages:4}],copies:1,bindId:'espiral',sheetCents:null,bindCents:100});
 assert.equal(missing.ok,false);
 assert.equal(missing.sent,false);
 assert.match(missing.message,/não inventa preço/);
 const quote=draftQuote({items:[{filename:'lingua_inglesa_.pdf',pages:5}],copies:2,bindId:'espiral',sheetCents:50,bindCents:200});
 assert.equal(quote.ok,true);
 assert.equal(quote.sent,false);
 assert.equal(quote.totalCents,3*2*50+2*200);
 assert.match(quote.message,/Nada foi enviado/);
 assert.match(quote.message,/3 folhas/);
 const unread=draftQuote({items:[{filename:'a.pdf',pages:0}],copies:1,bindId:'grampo',sheetCents:10,bindCents:10});
 assert.equal(unread.ok,false);
 assert.match(unread.message,/Não consegui contar/);
});
test('lista só PDF da conversa e calcula pelo arquivo local',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sorriso-apostila-'));
 const store=new Store(dir);
 try{
  const quote=new ApostilaQuote(store);
  const t=Date.now();
  store.saveMedia({id:MEDIA,filename:'lingua_inglesa_.pdf',mime:'application/pdf',kind:'document',relativePath:'x.pdf',size:20});
  store.save({jid:A,id:'pdf',fromMe:false,participant:'',senderName:'',type:'document',text:'',quotedId:null,timestamp:t},MEDIA);
  store.save({jid:A,id:'foto',fromMe:false,participant:'',senderName:'',type:'image',text:'foto',quotedId:null,timestamp:t+1});
  store.save({jid:A,id:'zip',fromMe:false,participant:'',senderName:'',type:'document',text:'arquivo.zip',quotedId:null,timestamp:t+2});
  const listed=quote.list(A);
  assert.equal(listed.length,1);
  assert.equal(listed[0].filename,'lingua_inglesa_.pdf');
  const before=store.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
  const result=quote.calculate(A,{mediaIds:[MEDIA],copies:'2',bindId:'espiral',sheet:'0,50',bindPrice:'2,00'},()=>pdf(5));
  assert.equal(result.totalCents,700);
  assert.equal(result.sent,false);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,before);
  assert.equal(quote.prices().sheet,'0,50');
  assert.equal(quote.prices().binds.espiral,'2,00');
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
