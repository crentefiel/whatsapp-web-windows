'use strict';
const BINDS=Object.freeze([
 {id:'espiral',label:'Espiral'},
 {id:'wire',label:'Wire-o'},
 {id:'grampo',label:'Grampeado'},
 {id:'capa',label:'Capa dura'}
]);
function parseReais(value){
 if(value==null||String(value).trim()==='')return null;
 let s=String(value).trim().replace(/\s/g,'').replace(/^R\$/i,'');
 if(!/^\d{1,6}(?:\.\d{3})*(?:,\d{1,2})?$/.test(s)&&!/^\d{1,6}(?:\.\d{1,2})?$/.test(s))return null;
 if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');
 const n=Number(s);
 if(!Number.isFinite(n)||n<0||n>100000)return null;
 return Math.round(n*100);
}
function centsToInput(cents){
 if(!Number.isInteger(cents)||cents<0)return '';
 return (cents/100).toFixed(2).replace('.',',');
}
function money(cents){return 'R$ '+(cents/100).toFixed(2).replace('.',',');}
function countPdfPages(buffer){
 if(!buffer||!buffer.length)return 0;
 const raw=Buffer.isBuffer(buffer)?buffer.toString('latin1'):String(buffer);
 let max=0;
 const pagesRe=/\/Type\s*\/Pages\b[^>]{0,240}?\/Count\s+(\d+)/g;
 let found;
 while((found=pagesRe.exec(raw))){
  const n=Number(found[1]);
  if(n>max&&n<100000)max=n;
 }
 if(max>0)return max;
 const leaves=raw.match(/\/Type\s*\/Page(?!s)\b/g);
 return leaves?Math.min(leaves.length,100000):0;
}
function isPdf(row){
 const name=String(row.filename||row.body||'').toLowerCase();
 const mime=String(row.mime||'').toLowerCase();
 return mime.includes('pdf')||name.endsWith('.pdf');
}
function draftQuote({items,copies,bindId,sheetCents,bindCents}){
 const n=Math.floor(Number(copies));
 const bind=BINDS.find(item=>item.id===bindId);
 if(!Number.isInteger(n)||n<1||n>9999)return{ok:false,sent:false,message:'Informe as cópias, de 1 a 9999.'};
 if(!bind)return{ok:false,sent:false,message:'Escolha como encadernar.'};
 if(!Number.isInteger(sheetCents)||!Number.isInteger(bindCents))return{ok:false,sent:false,message:'Cadastre o valor da folha e desta encadernação. O rascunho não inventa preço.'};
 if(!Array.isArray(items)||!items.length)return{ok:false,sent:false,message:'Marque um PDF desta conversa.'};
 const lines=[];
 let total=0,skipped=0;
 for(const item of items){
  const pages=Math.floor(Number(item.pages)||0);
  if(pages<1){skipped++;continue;}
  const sheets=Math.ceil(pages/2);
  const print=sheets*n*sheetCents;
  const cover=n*bindCents;
  total+=print+cover;
  lines.push(item.filename+': '+pages+' páginas, '+sheets+' folhas frente e verso × '+n+' cópias × '+money(sheetCents)+' + '+bind.label+' '+money(bindCents)+' × '+n+' = '+money(print+cover));
 }
 if(!lines.length)return{ok:false,sent:false,message:'Não consegui contar as páginas deste PDF. Nada foi inventado e nada foi enviado.'};
 const tail=skipped?' '+skipped+' arquivo(s) ficaram de fora porque a contagem de páginas falhou.':'';
 return{ok:true,sent:false,totalCents:total,lines,message:lines.join('\n')+'\nTotal: '+money(total)+'. Rascunho interno. Nada foi enviado.'+tail};
}
class ApostilaQuote{
 constructor(store){
  this.store=store;this.db=store.db;
  this.db.exec(`CREATE TABLE IF NOT EXISTS apostila_prices(
    id INTEGER PRIMARY KEY CHECK(id=1),
    sheet_cents INTEGER,
    binds TEXT NOT NULL DEFAULT '{}');
   INSERT OR IGNORE INTO apostila_prices(id,binds) VALUES(1,'{}');`);
 }
 prices(){
  const row=this.db.prepare('SELECT sheet_cents,binds FROM apostila_prices WHERE id=1').get();
  let binds={};
  try{binds=JSON.parse(row?.binds||'{}')||{};}catch{binds={};}
  const bindText={};
  for(const item of BINDS)bindText[item.id]=centsToInput(Number.isInteger(binds[item.id])?binds[item.id]:null);
  return{sheetCents:Number.isInteger(row?.sheet_cents)?row.sheet_cents:null,sheet:centsToInput(row?.sheet_cents),binds:bindText,options:BINDS};
 }
 savePrices({sheet,bindId,bindPrice}={}){
  const current=this.prices();
  const stored={};
  for(const item of BINDS){
   const typed=item.id===bindId?bindPrice:current.binds[item.id];
   const cents=parseReais(typed);
   if(cents!=null)stored[item.id]=cents;
  }
  const sheetCents=parseReais(sheet);
  this.db.prepare('UPDATE apostila_prices SET sheet_cents=?,binds=? WHERE id=1').run(sheetCents,JSON.stringify(stored));
  return this.prices();
 }
 list(jid){
  const rows=this.db.prepare(`SELECT m.id,m.timestamp,m.body,m.media_id,d.filename,d.mime
    FROM messages m LEFT JOIN media d ON d.id=m.media_id
    WHERE m.jid=? AND m.kind='document'
    ORDER BY m.timestamp DESC,m.id DESC LIMIT 40`).all(this.store.resolveJid(jid));
  return rows.filter(isPdf).map(row=>({
   id:row.id,mediaId:row.media_id||'',filename:row.filename||row.body||'documento.pdf',
   timestamp:row.timestamp,saved:Boolean(row.media_id)
  }));
 }
 calculate(jid,{mediaIds,copies,bindId,sheet,bindPrice}={},readFile){
  const saved=this.savePrices({sheet,bindId,bindPrice});
  const wanted=new Set((Array.isArray(mediaIds)?mediaIds:[]).map(id=>String(id||'')).filter(Boolean));
  const chosen=this.list(jid).filter(row=>row.mediaId&&wanted.has(row.mediaId)).slice(0,20);
  const items=[];
  for(const row of chosen){
   let pages=0;
   try{
    const buf=readFile?.(row.mediaId);
    pages=buf?countPdfPages(buf):0;
   }catch{pages=0;}
   items.push({filename:row.filename,pages});
  }
  const bindCents=parseReais(saved.binds[bindId]);
  return draftQuote({items,copies,bindId,sheetCents:saved.sheetCents,bindCents});
 }
}
module.exports={ApostilaQuote,countPdfPages,parseReais,draftQuote,BINDS};
