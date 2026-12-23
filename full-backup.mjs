import {createReadStream,createWriteStream,existsSync,mkdirSync,readFileSync,writeFileSync,statSync,readdirSync,unlinkSync,copyFileSync} from 'node:fs';
import {open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {dayKey} from './public/model.mjs';
const magic=Buffer.from('JOURNAL2'),max=2*1024**3,validId=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
async function fileHash(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
export function fullBackups(db,folder,backups){
 const store=resolve(folder,'bundles');mkdirSync(store,{recursive:true});const audioFolder=resolve(folder,'audio');mkdirSync(audioFolder,{recursive:true});const previews=new Map();let building=false;
 const revision=()=>JSON.parse(db.prepare('SELECT value FROM config WHERE name=?').get('writeRevision')?.value||'0');
 async function create(client={},kind='manual'){
  if(building)throw Error('完整備份正在建立，請稍後。');building=true;let target;
  try{
   const document=backups.snapshot();backups.preview(document);
   const jobs=db.prepare('SELECT data FROM ai_jobs').all().map(r=>JSON.parse(r.data));
   const audio=db.prepare('SELECT data FROM audio_files ORDER BY id').all().map(r=>JSON.parse(r.data));
   for(const a of audio){if(!validId(a.id)||!existsSync(resolve(audioFolder,a.id)))throw Error('有錄音檔缺失，請先檢查錄音資料。');a.size=statSync(resolve(audioFolder,a.id)).size;a.sha256=await fileHash(resolve(audioFolder,a.id));}
   if(Buffer.byteLength(JSON.stringify(client))>20*1024**2)throw Error('本機草稿超過 20 MB，請先保存部分內容。');
   const payload={document,audio,jobs,client},manifest=Buffer.from(JSON.stringify({format:'journal-complete',version:1,payload,checksum:digest(payload)}));
   const total=12+manifest.length+audio.reduce((n,a)=>n+a.size,0);if(total>max||manifest.length>50*1024**2)throw Error('完整備份超過 2 GB 上限。');
   const name=`journal-${kind}-${Date.now()}-${randomUUID()}.journal`;target=resolve(store,name);const file=await open(target,'wx');
   try{const header=Buffer.alloc(12);magic.copy(header);header.writeUInt32BE(manifest.length,8);await file.writeFile(header);await file.writeFile(manifest);for(const a of audio)for await(const chunk of createReadStream(resolve(audioFolder,a.id)))await file.writeFile(chunk);}finally{await file.close();}
   return {name,createdAt:document.createdAt,bytes:total,audio:audio.length,entries:document.payload.entries.length,clientDrafts:Object.keys(client).length};
  }catch(e){if(target)await unlink(target).catch(()=>{});throw e;}finally{building=false;}
 }
 function safeFile(name){if(!/^journal-(?:manual|daily|before-restore)-\d+-[a-f0-9-]{36}\.journal$/.test(name||''))throw Error('備份名稱無效。');return resolve(store,name);}
 function list(){return readdirSync(store).filter(n=>/^journal-.*\.journal$/.test(n)).flatMap(name=>{try{const file=safeFile(name),match=name.match(/^journal-(manual|daily|before-restore)-(\d+)-/);return [{name,kind:match[1],createdAt:new Date(Number(match[2])).toISOString(),bytes:statSync(file).size}];}catch{return [];}}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
 async function stage(req,owner){
  const token=randomUUID(),file=resolve(store,token+'.upload');let bytes=0;
  try{
   await pipeline(req,new Transform({transform(chunk,_,done){bytes+=chunk.length;done(bytes>max?Error('備份超過 2 GB。'):null,chunk);}}),createWriteStream(file,{flags:'wx'}));
   const h=await open(file,'r');let manifest,offset;
   try{const header=Buffer.alloc(12);await h.read(header,0,12,0);const length=header.readUInt32BE(8);if(!header.subarray(0,8).equals(magic)||length>50*1024**2||length<2)throw Error('不是完整備份檔。');const json=Buffer.alloc(length);if((await h.read(json,0,length,12)).bytesRead!==length)throw Error('備份不完整。');manifest=JSON.parse(json.toString());offset=12+length;}finally{await h.close();}
   const {payload:p}=manifest;if(manifest.format!=='journal-complete'||manifest.version!==1||manifest.checksum!==digest(p))throw Error('完整備份校驗失敗。');const summary=backups.preview(p.document);
   if(!Array.isArray(p.audio)||!Array.isArray(p.jobs)||p.jobs.length>100000||!p.client||typeof p.client!=='object'||Array.isArray(p.client)||new Set(p.audio.map(a=>a.id)).size!==p.audio.length)throw Error('備份結構無效。');
   if(new Set(p.jobs.map(j=>j.id)).size!==p.jobs.length)throw Error('AI 工作重複。');
   for(const j of p.jobs)if(!validId(j.id)||!['queued','running','completed','failed','cancelled'].includes(j.status)||!j.input||typeof j.input!=='object')throw Error('AI 工作記錄格式無效。');
   for(const item of p.document.payload.entries)if(item.audioId&&!p.audio.some(a=>a.id===item.audioId))throw Error('備份缺少紀錄引用的錄音，尚未變更資料。');
   for(const [k,v] of Object.entries(p.client))if(!/^(journal-draft:|journal-recording:|journal-home-|journal-voice-|journal-finance-(?:draft:|preferences))/.test(k)||typeof v!=='string'||v.length>20*1024**2)throw Error('裝置草稿格式無效。');
   const assets=[];for(const a of p.audio){if(!validId(a.id)||!Number.isSafeInteger(a.size)||a.size<=0||a.size>100*1024**2||!/^([a-f0-9]{64})$/.test(a.sha256)||typeof a.mime!=='string'||!/^(audio|video)\/[a-z0-9.+-]+$/.test(a.mime)&&a.mime!=='application/octet-stream')throw Error('錄音資訊無效。');
    const start=offset;offset+=a.size;if(offset>bytes)throw Error('錄音檔不完整。');const hash=createHash('sha256');for await(const chunk of createReadStream(file,{start,end:offset-1}))hash.update(chunk);if(hash.digest('hex')!==a.sha256)throw Error('錄音校驗失敗。');assets.push({...a,start});}
   if(offset!==bytes)throw Error('備份長度不符。');const now=Date.now();for(const [id,v]of previews)if(now-v.time>3600000){await unlink(v.file).catch(()=>{});previews.delete(id);}previews.set(token,{file,p,assets,owner,time:now,revision:revision()});
   return {token,...summary,audio:p.audio.length,jobs:p.jobs.length,clientDrafts:Object.keys(p.client).length,bytes};
  }catch(e){await unlink(file).catch(()=>{});throw e;}
 }
 async function restore(token,owner){
  const s=previews.get(token);if(!s||s.owner!==owner||Date.now()-s.time>3600000)throw Error('預覽已失效，請重新上傳。');if(revision()!==s.revision)throw Error('預覽後資料有變動，請重新預覽。');
  const safety=await create({},'before-restore');const staged=[],replaced=[];
  try{
   for(const a of s.assets){const temp=resolve(store,token+'-'+a.id+'.asset');await pipeline(createReadStream(s.file,{start:a.start,end:a.start+a.size-1}),createWriteStream(temp,{flags:'wx'}));staged.push({a,temp});}
   if(revision()!==s.revision)throw Error('備份期間資料有變動，請重新預覽。');
   for(const {a,temp}of staged){const target=resolve(audioFolder,a.id),old=resolve(store,token+'-'+a.id+'.old');const existed=existsSync(target);if(existed)copyFileSync(target,old);replaced.push({target,old,existed});copyFileSync(temp,target);}
   backups.restore(s.p.document,s.revision,()=>{
    db.exec('DELETE FROM audio_files; DELETE FROM ai_jobs;');
    for(const {start,sha256,...a}of s.assets)db.prepare('INSERT INTO audio_files VALUES (?,?)').run(a.id,JSON.stringify(a));
    for(const j of s.p.jobs){const restored=['queued','running'].includes(j.status)?{...j,status:'cancelled',stage:'cancelled',finished:new Date().toISOString(),error:'此工作來自備份，請確認內容後手動重試。'}:j;db.prepare('INSERT INTO ai_jobs VALUES (?,?,?)').run(j.id,restored.status,JSON.stringify(restored));}
   });
   previews.delete(token);await unlink(s.file).catch(()=>{});return {safetyBackup:safety.name,client:s.p.client};
  }catch(e){for(const r of replaced){if(r.existed)copyFileSync(r.old,r.target);else if(existsSync(r.target))unlinkSync(r.target);}throw e;}
  finally{for(const {temp}of staged)if(existsSync(temp))unlinkSync(temp);for(const r of replaced)if(existsSync(r.old))unlinkSync(r.old);}
 }
 async function daily(){const today=dayKey(),last=JSON.parse(db.prepare('SELECT value FROM config WHERE name=?').get('lastFullBackupDay')?.value||'""');if(last===today||building)return;await create({},'daily');db.prepare('INSERT OR REPLACE INTO config VALUES (?,?)').run('lastFullBackupDay',JSON.stringify(today));const files=list().filter(a=>a.name.startsWith('journal-daily-'));for(const f of files.slice(7))unlinkSync(safeFile(f.name));}
 return {create,list,stage,restore,daily,serve(req,res,name){const path=safeFile(name);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':statSync(path).size,'Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'private, no-store'});const stream=createReadStream(path);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);}};
}
