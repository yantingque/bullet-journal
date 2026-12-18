import {mkdirSync,existsSync,readFileSync,writeFileSync,createReadStream,unlinkSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
export function audioParts(folder,jobs){
 const root=resolve(folder,'audio-parts');mkdirSync(root,{recursive:true});const active=new Set(),valid=id=>/^[a-f0-9-]{36}$/.test(id||''),meta=id=>resolve(root,id+'.json');
 const read=id=>{if(!valid(id))throw Error('錄音識別碼無效。');return existsSync(meta(id))?JSON.parse(readFileSync(meta(id),'utf8')):null;};
 function status(id){const complete=jobs.audio(id);return complete?{complete}:{parts:read(id)?.parts||{}};}
 async function part(req){const q=new URL(req.url,'http://localhost').searchParams,id=q.get('id'),index=Number(q.get('index')),total=Number(q.get('total')),bytes=Number(q.get('bytes')),mime=q.get('mime'),hash=q.get('hash');if(!valid(id)||!Number.isInteger(index)||index<0||!Number.isInteger(total)||total<1||total>50||index>=total||!Number.isInteger(bytes)||bytes<1||bytes>100*1024**2||Math.ceil(bytes/(2*1024**2))!==total||!/^audio\/[a-z0-9.+-]+$|^video\/(?:webm|mp4)$|^application\/octet-stream$/.test(mime||'')||!/^([a-f0-9]{64})$/.test(hash||''))throw Error('錄音分段資訊無效。');
  if(active.has(id))throw Error('這段錄音正在處理，請稍後重試。');active.add(id);try{
   const prior=read(id),name=String(q.get('name')||'會議錄音').slice(0,160);if(prior&&(prior.total!==total||prior.bytes!==bytes||prior.mime!==mime))throw Error('同一錄音的內容資訊不同，請重新載入錄音。');
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>2*1024**2)throw Error('錄音分段超過限制。');chunks.push(chunk);}const data=Buffer.concat(chunks),expected=index===total-1?bytes-index*2*1024**2:2*1024**2;if(size!==expected||createHash('sha256').update(data).digest('hex')!==hash)throw Error('分段不完整或校驗失敗。');
   if(prior?.parts[index]&&prior.parts[index]!==hash)throw Error('已保存片段不同，未覆蓋原內容。');
   const target=resolve(root,id+'.'+index),temp=target+'.'+randomUUID()+'.tmp';writeFileSync(temp,data,{flag:'wx'});renameSync(temp,target);const m={id,total,bytes,mime,name,parts:{...prior?.parts,[index]:hash}};const mtemp=meta(id)+'.tmp';writeFileSync(mtemp,JSON.stringify(m));renameSync(mtemp,meta(id));return {ok:true,index};
  }finally{active.delete(id);}
 }
 async function finish(id){const complete=jobs.audio(id);if(complete)return complete;const m=read(id);if(!m||Object.keys(m.parts).length!==m.total)throw Error('還有錄音片段未上傳。');if(active.has(id))throw Error('錄音正在處理，請稍後重試。');active.add(id);try{
  async function* chunks(){for(let i=0;i<m.total;i++){const file=resolve(root,id+'.'+i),hash=createHash('sha256');for await(const chunk of createReadStream(file)){hash.update(chunk);yield chunk;}if(hash.digest('hex')!==m.parts[i])throw Error('已保存錄音片段校驗失敗。');}}
  const stream=Readable.from(chunks());stream.url='/api/audio-upload?'+new URLSearchParams({id,name:m.name});stream.headers={'content-length':String(m.bytes),'content-type':m.mime};const result=await jobs.upload(stream);for(let i=0;i<m.total;i++)unlinkSync(resolve(root,id+'.'+i));unlinkSync(meta(id));return result;
 }finally{active.delete(id);}}
 return {status,part,finish,active:()=>active.size};
}
