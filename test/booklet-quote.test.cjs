'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {PDFDocument}=require('pdf-lib');
const {quoteBooklets,draftFromChat}=require('../src/core/booklet-quote.cjs');

test('250 páginas P&B frente e verso, um volume: R$ 43,50',()=>{
 const q=quoteBooklets([250],1,'together');
 assert.deepEqual(q.sheetsPerVolume,[125]);
 assert.deepEqual([q.rate,q.print,q.binding,q.total],[15,3750,600,4350]);
});

test('faixas de impressão são inclusivas, aplicadas ao total de páginas',()=>{
 for(const [n,rate] of [[1,200],[20,200],[21,100],[50,100],[51,80],[99,80],[100,15],[999,15],[1000,10]]){
  const q=quoteBooklets([n],1,'together');
  assert.equal(q.rate,rate);
  assert.equal(q.print,n*rate);
 }
 assert.equal(quoteBooklets([1000,999],1,'separate').rate,10);
 assert.equal(quoteBooklets([1000],2,'together').rate,8);
 assert.match(quoteBooklets([99],1,'together').notes.join(' '),/faixa seguinte/);
});

test('arredondamento de folhas por volume e cópias; volumes acima de 500 ficam para revisão',()=>{
 const together=quoteBooklets([99,101],1,'together');
 const separate=quoteBooklets([99,101],1,'separate');
 assert.deepEqual([together.binding,separate.binding],[500,1000]);
 assert.deepEqual(separate.sheetsPerVolume,[50,51]);
 assert.equal(quoteBooklets([201],1,'together').total,3615);
 assert.equal(quoteBooklets([201],2,'together').binding,1200);
 assert.throws(()=>quoteBooklets([1001],1,'together'),/mais de 500 folhas/);
 assert.throws(()=>quoteBooklets([100],0,'together'),/cópias/);
 assert.throws(()=>quoteBooklets([100],1,''),/encadernar/);
});

test('lê PDF real salvo na conversa e não aceita anexo de outro contato ou PDF inválido',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sorriso-apostila-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const filename=path.join(dir,'apostila.pdf');
 const pdf=await PDFDocument.create();
 for(let i=0;i<250;i++)pdf.addPage();
 const bytes=await pdf.save();
 await fs.writeFile(filename,bytes);
 const id='e9233ccd-1210-4d9c-b28c-79131c44eff0';
 const args={jid:'contato-1',mediaIds:[id],copies:1,layout:'together',mediaPath:m=>m.filename,
  store:{messages:jid=>jid==='contato-1'?[{media_id:id,filename:'apostila.pdf',media_kind:'document'}]:[],
    getMedia:()=>({filename,size:bytes.length})}};
 const output=await draftFromChat(args);
 assert.deepEqual(output.files,[{name:'apostila.pdf',pages:250}]);
 assert.equal(output.total,4350);
 assert.match(output.preview,/43,50/);
 assert.match(output.preview,/250 páginas/);
 assert.doesNotMatch(output.preview,/apostila\.pdf/);
 assert.match(output.sources.binding,/folhas físicas/);
 await assert.rejects(draftFromChat({...args,jid:'contato-2'}),/nesta conversa/);
 await assert.rejects(draftFromChat({...args,mediaIds:[id,id]}),/diferentes/);
 await fs.writeFile(filename,'Não é um PDF');
 await assert.rejects(draftFromChat(args),/Não consegui contar/);
});
