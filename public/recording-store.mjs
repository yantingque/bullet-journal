let opening;
function database(){return opening||=new Promise((resolve,reject)=>{const r=indexedDB.open('journal-recordings',1);r.onupgradeneeded=()=>{r.result.createObjectStore('sessions',{keyPath:'id'});r.result.createObjectStore('chunks',{keyPath:['id','seq']});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>{opening=null;reject(r.error);};});}
async function tx(names,mode,work){const db=await database();return new Promise((resolve,reject)=>{const t=db.transaction(names,mode);let result;try{result=work(t);}catch(e){t.abort();reject(e);return;}t.oncomplete=()=>resolve(result?.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('錄音保存中斷。'));});}
export const recordingStore={
 start:record=>tx(['sessions'],'readwrite',t=>t.objectStore('sessions').put({...record,bytes:0,created:new Date().toISOString()})),
 append:(id,seq,blob)=>tx(['chunks','sessions'],'readwrite',t=>{t.objectStore('chunks').put({id,seq,blob});const r=t.objectStore('sessions').get(id);r.onsuccess=()=>{if(r.result)t.objectStore('sessions').put({...r.result,bytes:r.result.bytes+blob.size,updated:new Date().toISOString()});};}),
 list:()=>tx(['sessions'],'readonly',t=>t.objectStore('sessions').getAll()),
 async blob(id,mime){const rows=await tx(['chunks'],'readonly',t=>t.objectStore('chunks').getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])));return new Blob(rows.sort((a,b)=>a.seq-b.seq).map(r=>r.blob),{type:mime});},
 async remove(id){await tx(['chunks','sessions'],'readwrite',t=>{t.objectStore('sessions').delete(id);t.objectStore('chunks').delete(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]));});},
 async estimate(){const s=await navigator.storage?.estimate?.();return s?{used:s.usage||0,free:Math.max(0,(s.quota||0)-(s.usage||0))}:null;}
};
export async function resumableAudio(blob,id,name,status=()=>{}){
 const api=async(path,data)=>{const r=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(120000)}:{signal:AbortSignal.timeout(15000)}),json=await r.json();if(!r.ok)throw Error(json.error||'音檔保存失敗。');return json;};
 const prior=await api('audio-parts?id='+encodeURIComponent(id)),size=2*1024*1024,total=Math.ceil(blob.size/size),mime=(blob.type||'application/octet-stream').split(';')[0];
 if(prior.complete)return prior.complete;
 for(let index=0;index<total;index++){
  const piece=blob.slice(index*size,(index+1)*size),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await piece.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
  if(prior.parts?.[index]===digest){status(`續傳錄音 ${Math.round((index+1)/total*100)}%`);continue;}
  status(`保存錄音 ${Math.round(index/total*100)}% · 分段 ${index+1}/${total}`);
  const r=await fetch('/api/audio-part?'+new URLSearchParams({id,index:String(index),total:String(total),bytes:String(blob.size),mime,name,hash:digest}),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:piece,signal:AbortSignal.timeout(60000)});const result=await r.json();if(!r.ok)throw Error(result.error||'分段上傳失敗，下次會從已保存片段續傳。');
 }
 return api('audio-parts-finish',{id});
}
