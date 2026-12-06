'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs/promises');
const {PDFDocument}=require('pdf-lib');

async function count(){
 let remaining=workerData.maxBytes;
 const counts=[];
 for(const filename of workerData.files){
  const file=await fs.open(filename,'r');
  let bytes;
  try{
   const stat=await file.stat();
   if(!stat.isFile()||stat.size<1||stat.size>remaining)throw Error('Tamanho inválido');
   bytes=Buffer.alloc(stat.size);
   let offset=0;
   while(offset<bytes.length){
    const {bytesRead}=await file.read(bytes,offset,bytes.length-offset,offset);
    if(!bytesRead)throw Error('PDF incompleto');
    offset+=bytesRead;
   }
   remaining-=bytes.length;
  }finally{await file.close();}
  if(!bytes.subarray(0,1024).includes(Buffer.from('%PDF-')))throw Error('Não é PDF');
  const doc=await PDFDocument.load(bytes,{throwOnInvalidObject:true,updateMetadata:false});
  const pages=doc.getPageCount();
  if(!Number.isSafeInteger(pages)||pages<1||pages>10000)throw Error('Página inválida');
  counts.push(pages);
 }
 return counts;
}
count().then(counts=>parentPort.postMessage({counts}),()=>parentPort.postMessage({ok:false}));
