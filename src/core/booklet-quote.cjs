'use strict';
const {Worker}=require('node:worker_threads');
const path=require('node:path');

const MAX_PDFS=10;
const MAX_PDF_BYTES=20*1024*1024;
const MAX_COPIES=100;
const RATE_TIERS=[[20,200],[50,100],[99,80],[999,15],[1999,10],[Infinity,8]];
const isPdf=(mime,name)=>String(mime||'').toLowerCase().split(';')[0].trim()==='application/pdf'||/\.pdf$/i.test(name||'');

function quoteBooklets(pageCounts,copies,layout){
 if(!Array.isArray(pageCounts)||!pageCounts.length||pageCounts.length>MAX_PDFS||
    pageCounts.some(n=>!Number.isSafeInteger(n)||n<1||n>10000))throw Error('Selecione de 1 a 10 PDFs com contagem válida.');
 if(!Number.isSafeInteger(copies)||copies<1||copies>MAX_COPIES)throw Error('Informe de 1 a 100 cópias de cada arquivo.');
 if(!['together','separate'].includes(layout))throw Error('Escolha como encadernar os arquivos.');
 const pagesPerCopy=pageCounts.reduce((a,b)=>a+b,0);
 const pages=pagesPerCopy*copies;
 const sheetsPerVolume=(layout==='together'?[pagesPerCopy]:pageCounts).map(n=>Math.ceil(n/2));
 if(sheetsPerVolume.some(n=>n>500))throw Error('Há um volume com mais de 500 folhas. Revise a divisão e o preço manualmente.');
 const rate=RATE_TIERS.find(([max])=>pages<=max)[1];
 const print=pages*rate;
 const binding=sheetsPerVolume.reduce((sum,n)=>sum+(4+Math.ceil(n/100))*100,0)*copies;
 const notes=[];
 if(copies>1||pageCounts.length>1)notes.push('Rascunho com a faixa aplicada ao total de páginas do pedido. Confirme se a gráfica vai usar esse agrupamento.');
 const next=RATE_TIERS.find(([max])=>max>=pages)[0]+1;
 if(Number.isFinite(next)){
  const nextRate=RATE_TIERS.find(([max])=>next<=max)[1];
  if(next*nextRate<print)notes.push('A faixa seguinte pode deixar a impressão mais barata. Confira a quantidade antes de confirmar.');
 }
 return {pages,copies,rate,print,binding,total:print+binding,sheetsPerVolume,volumes:sheetsPerVolume.length*copies,notes};
}

function countPdfFiles(files){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(path.join(__dirname,'booklet-pdf-worker.cjs'),{workerData:{files,maxBytes:MAX_PDF_BYTES},
   resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:32}});
  let done=false;
  const finish=(err,result)=>{
   if(done)return;
   done=true;
   clearTimeout(timer);
   void worker.terminate().catch(()=>{});
   if(err)reject(err);else resolve(result);
  };
  const unable=()=>Error('Não consegui contar as páginas. Confira se os PDFs estão íntegros, sem senha e dentro do limite.');
  const timer=setTimeout(()=>finish(unable()),6000);
  worker.once('message',result=>result?.counts?finish(null,result.counts):finish(unable()));
  worker.once('error',()=>finish(unable()));
  worker.once('exit',()=>finish(unable()));
 });
}

function customerPreview(q){
 const money=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100);
 const volumes=q.volumes===1?'1 volume':q.volumes+' volumes';
 return 'Olá! Para a apostila em preto e branco, frente e verso, o orçamento fica em '+money(q.total)+'.\n'+
  'Impressão de '+q.pages+' páginas: '+money(q.print)+'.\n'+
  'Encadernação de '+volumes+': '+money(q.binding)+'.';
}

async function draftFromChat({store,jid,mediaIds,copies,layout,mediaPath,counter=countPdfFiles}){
 if(!Array.isArray(mediaIds)||!mediaIds.length||mediaIds.length>MAX_PDFS||
    mediaIds.some(id=>typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))||
    new Set(mediaIds).size!==mediaIds.length)throw Error('Selecione de 1 a 10 PDFs diferentes desta conversa.');
 if(!Number.isSafeInteger(copies)||copies<1||copies>MAX_COPIES)throw Error('Informe de 1 a 100 cópias de cada arquivo.');
 if(!['together','separate'].includes(layout))throw Error('Escolha como encadernar os arquivos.');
 const messages=new Map(store.messages(jid).filter(m=>!m.from_me&&m.media_kind==='document'&&isPdf(m.mime,m.filename))
  .map(m=>[m.media_id,m]));
 const items=mediaIds.map(id=>{
  const m=messages.get(id);
  if(!m)throw Error('Selecione somente PDFs recebidos nesta conversa.');
  const media=store.getMedia(id),file=mediaPath(media);
  if(!media||!file)throw Error('Um dos PDFs não está disponível. Peça o arquivo de novo ou faça a cotação manualmente.');
  return {name:m.filename,path:file,size:media.size};
 });
 if(items.some(x=>!Number.isSafeInteger(x.size)||x.size<1)||
    items.reduce((sum,x)=>sum+x.size,0)>MAX_PDF_BYTES)throw Error('O piloto aceita até 20 MB no total. Para arquivos maiores, revise manualmente.');
 const counts=await counter(items.map(x=>x.path));
 if(!Array.isArray(counts)||counts.length!==items.length)throw Error('Não consegui validar a contagem de todos os PDFs.');
 const quote=quoteBooklets(counts,copies,layout);
 return {...quote,preview:customerPreview(quote),sources:{
   print:'Tabela de impressão P&B frente e verso do piloto',
   binding:'Tabela de encadernação por folhas físicas de cada volume'
 },files:items.map(({name},i)=>({name,pages:counts[i]}))};
}

module.exports={quoteBooklets,draftFromChat,countPdfFiles,MAX_PDF_BYTES,isPdf,customerPreview};
