'use strict';
const DEFAULTS=Object.freeze([
 'Pode me enviar o arquivo em PDF?',
 'Qual o tamanho e a quantidade?',
 'Atendemos de segunda a sexta, das 8h às 18h.'
]);
function parseClock(value){
 const match=String(value||'').match(/^(\d{1,2}):(\d{2})$/);
 if(!match)return null;
 const hour=Number(match[1]),minute=Number(match[2]);
 if(hour>23||minute>59)return null;
 return hour*60+minute;
}
function clockText(value){
 const mins=parseClock(value);
 if(mins==null)return '08:00';
 return String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0');
}
function outsideHours(row,now=new Date()){
 if(!row?.enabled)return false;
 const days=String(row.days||'1,2,3,4,5').split(',').map(item=>Number(item.trim())).filter(item=>Number.isInteger(item)&&item>=0&&item<=6);
 if(!days.includes(now.getDay()))return true;
 const start=parseClock(row.start),end=parseClock(row.end);
 if(start==null||end==null||start===end)return false;
 const mins=now.getHours()*60+now.getMinutes();
 if(start<end)return mins<start||mins>=end;
 return mins>=end&&mins<start;
}
function quoteAsked(text){
 const s=String(text||'').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 return /\b(orcamento|apostila|encaderna)/.test(s);
}
class ShopDesk{
 constructor(store){
  this.store=store;this.db=store.db;
  this.db.exec(`CREATE TABLE IF NOT EXISTS shop_note(
     jid TEXT PRIMARY KEY,note TEXT NOT NULL DEFAULT '',updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS shop_phrase(
     id INTEGER PRIMARY KEY AUTOINCREMENT,body TEXT NOT NULL,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS shop_hours(
     id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 0,
     start_hm TEXT NOT NULL DEFAULT '08:00',end_hm TEXT NOT NULL DEFAULT '18:00',
     days TEXT NOT NULL DEFAULT '1,2,3,4,5',phrase TEXT NOT NULL DEFAULT '');
    INSERT OR IGNORE INTO shop_hours(id) VALUES(1);`);
  if(!this.db.prepare('SELECT COUNT(*) AS n FROM shop_phrase').get().n){
   const insert=this.db.prepare('INSERT INTO shop_phrase(body,created_at) VALUES(?,?)');
   const now=Date.now();
   for(const text of DEFAULTS)insert.run(text,now);
  }
 }
 note(jid){
  const row=this.db.prepare('SELECT note FROM shop_note WHERE jid=?').get(this.store.resolveJid(jid));
  return row?.note||'';
 }
 saveNote(jid,note){
  const text=String(note||'').trim().slice(0,2000);
  const id=this.store.resolveJid(jid);
  if(!text)this.db.prepare('DELETE FROM shop_note WHERE jid=?').run(id);
  else this.db.prepare('INSERT INTO shop_note(jid,note,updated_at) VALUES(?,?,?) ON CONFLICT(jid) DO UPDATE SET note=excluded.note,updated_at=excluded.updated_at').run(id,text,Date.now());
  return text;
 }
 phrases(){
  return this.db.prepare('SELECT id,body FROM shop_phrase ORDER BY id ASC LIMIT 40').all();
 }
 addPhrase(text){
  const body=String(text||'').trim().slice(0,300);
  if(body.length<2)throw Error('Escreva a frase antes de guardar');
  if(this.db.prepare('SELECT COUNT(*) AS n FROM shop_phrase').get().n>=40)throw Error('Limite de 40 frases');
  const result=this.db.prepare('INSERT INTO shop_phrase(body,created_at) VALUES(?,?)').run(body,Date.now());
  return{id:Number(result.lastInsertRowid),body};
 }
 deletePhrase(id){
  const n=Number(id);
  if(!Number.isInteger(n)||n<1)throw Error('Frase inválida');
  this.db.prepare('DELETE FROM shop_phrase WHERE id=?').run(n);
  return this.phrases();
 }
 hours(){
  const row=this.db.prepare('SELECT enabled,start_hm,end_hm,days,phrase FROM shop_hours WHERE id=1').get();
  return{enabled:!!row?.enabled,start:clockText(row?.start_hm),end:clockText(row?.end_hm),days:row?.days||'1,2,3,4,5',phrase:row?.phrase||''};
 }
 saveHours(input={}){
  const days=[...new Set(String(input.days||'').split(',').map(item=>Number(item.trim())).filter(item=>Number.isInteger(item)&&item>=0&&item<=6))];
  this.db.prepare('UPDATE shop_hours SET enabled=?,start_hm=?,end_hm=?,days=?,phrase=? WHERE id=1')
   .run(input.enabled?1:0,clockText(input.start),clockText(input.end),days.length?days.join(','):'1,2,3,4,5',String(input.phrase||'').trim().slice(0,500));
  return this.hours();
 }
 outside(now=new Date()){return outsideHours(this.hours(),now);}
 phrase(){return this.hours().phrase;}
}
module.exports={ShopDesk,outsideHours,quoteAsked,parseClock};
