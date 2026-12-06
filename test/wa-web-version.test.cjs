'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {parseWebVersion,readWebVersion,WhatsAppWebVersion}=require('../src/core/wa-web-version.cjs');
const {WhatsAppClient}=require('../src/core/wa-client.cjs');

test('extrai somente a revisão esperada da resposta pública, sem imitar um navegador',async()=>{
 assert.deepEqual(parseWebVersion(String.raw`{\"client_revision\":1057620564,\"x\":0}`),[2,3000,1057620564]);
 assert.equal(parseWebVersion('{"client_revision":123456.7}'),undefined);
 assert.equal(parseWebVersion('{"client_revision":"1057620564"}'),undefined);
 const version=await readWebVersion(async(url,options)=>{
  assert.equal(url,'https://web.whatsapp.com/sw.js');
  assert.equal(options.headers,undefined);
  assert.equal(options.redirect,'error');
  return new Response('{"client_revision":1057620564}');
 });
 assert.deepEqual(version,[2,3000,1057620564]);
 assert.equal(await readWebVersion(async()=>new Response('',{status:403})),undefined);
 assert.equal(await readWebVersion(async()=>new Response('x'.repeat(600000))),undefined);
});

test('consulta em cache e busca novamente quando a revisão é recusada',async()=>{
 let hits=0,now=0;
 const resolver=new WhatsAppWebVersion({load:async()=>[2,3000,123456+hits++],now:()=>now});
 const first=await resolver.get();
 first[2]=0;
 assert.deepEqual(await resolver.get(),[2,3000,123456]);
 now+=11*60*1000;
 assert.deepEqual(await resolver.get(),[2,3000,123457]);
 resolver.invalidate();
 assert.deepEqual(await resolver.get(),[2,3000,123458]);
});

function socketHarness(versions){
 const configs=[],sockets=[],paths=[];
 let loads=0;
 const webVersion=new WhatsAppWebVersion({load:async()=>versions[loads++]});
 const auth={creds:{registered:true},keys:{}};
 const client=new WhatsAppClient({dataDir:'dados-teste',store:{},changed:()=>{},webVersion,
  loadBaileys:async()=>({
   useMultiFileAuthState:async dir=>{paths.push(dir);return {state:auth,saveCreds:()=>{}};},
   default:config=>{configs.push(config);const s={ev:new EventEmitter(),ws:{close(){}}};sockets.push(s);return s;},
   DisconnectReason:{loggedOut:401}
  })
 });
 const retries=[];
 client.scheduleRetry=delay=>retries.push(delay);
 return {client,configs,sockets,paths,retries,auth};
}
const denied={connection:'close',lastDisconnect:{error:{output:{statusCode:405}}}};

test('405 troca a revisão se mudou, preserva auth e pode mostrar QR',async t=>{
 const x=socketHarness([[2,3000,111111],[2,3000,222222]]);
 t.after(()=>x.client.stop());
 await x.client.start();
 assert.deepEqual(x.configs[0].version,[2,3000,111111]);
 x.sockets[0].ev.emit('connection.update',denied);
 assert.equal(x.client.sessionExpired,false);
 assert.deepEqual(x.retries,[15000]);
 await x.client.start({automatic:true});
 assert.deepEqual(x.configs[1].version,[2,3000,222222]);
 assert.equal(x.configs[1].auth,x.auth);
 assert.equal(x.paths[0],x.paths[1]);
 await x.sockets[1].ev.listeners('connection.update')[0]({qr:'codigo-sintetico-do-teste'});
 assert.equal(x.client.status.state,'aguardando_qr');
 assert.match(x.client.status.qr,/^data:image\/png;base64,/);
});

test('405 com a mesma revisão não repete a conexão e preserva a sessão',async t=>{
 const x=socketHarness([[2,3000,111111],[2,3000,111111]]);
 t.after(()=>x.client.stop());
 await x.client.start();
 x.sockets[0].ev.emit('connection.update',denied);
 await x.client.start({automatic:true});
 assert.equal(x.configs.length,1);
 assert.equal(x.client.status.state,'erro');
 assert.match(x.client.status.detail,/Sessão preservada/);
 assert.deepEqual(x.retries,[15000]);
});

test('consulta indisponível usa o padrão da biblioteca somente na tentativa inicial',async t=>{
 const x=socketHarness([undefined,undefined]);
 t.after(()=>x.client.stop());
 await x.client.start();
 assert.equal('version' in x.configs[0],false);
 x.sockets[0].ev.emit('connection.update',denied);
 await x.client.start({automatic:true});
 assert.equal(x.configs.length,1);
 assert.equal(x.client.status.state,'erro');
});
