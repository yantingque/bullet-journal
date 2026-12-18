import { mutateFinance, financeSummary, pendingBills } from './finance-model.mjs';
import { dayKey, types } from './model.mjs';
export const CACHE='journal-read-cache-v2', QUEUE='journal-write-queue-v2';
const META='journal-sync-meta-v1';
const parse=(key,fallback)=>{try{const raw=localStorage.getItem(key),value=raw?JSON.parse(raw):fallback;return value&&typeof value==='object'&&!Array.isArray(value)?value:fallback;}catch{return fallback;}};
let meta=parse(META,{}),connection='checking',unauthorized=false,transportError='',storageError='',corrupt=false,activeWrites=0,flushing=false,nextRetry=0,failures=0,flight=null,serial=Promise.resolve();
const blocked=new Map();
const readFailures=new Map();
export const newOperationId=()=>crypto.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const n=crypto.getRandomValues(new Uint8Array(1))[0]&15;return(c==='x'?n:(n&3)|8).toString(16)});
export function queueKey(op){return op.path==='finance'?'finance':'item:'+op.input?.id;}
export function readQueue(){
  try{const raw=localStorage.getItem(QUEUE),queue=raw?JSON.parse(raw):[];if(!Array.isArray(queue)||queue.some(op=>!op||typeof op!=='object'||typeof op.path!=='string'||!op.input||typeof op.input!=='object'||Array.isArray(op.input)))throw Error();corrupt=false;return queue;}
  catch{corrupt=true;storageError='本機待同步紀錄無法讀取，原始內容仍保留。請先匯出保存，再重新建立同步紀錄。';return [];}
}
export function readCache(){return parse(CACHE,{});}
function notify(){try{localStorage.setItem(META,JSON.stringify(meta));}catch{}dispatchEvent(new Event('journal-sync-state'));}
function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{storageError='裝置儲存空間不足或無法寫入；請保留表單內容，先匯出待同步資料。';notify();throw new Error(storageError);}}
function cacheWrite(cache){try{write(CACHE,cache);storageError=corrupt?storageError:'';return true;}catch{return false;}}
export function withQueueLock(work){
  if(navigator.locks?.request)return navigator.locks.request('journal-offline-queue-v2',work);
  const task=serial.then(work,work);serial=task.catch(()=>{});return task;
}
export function syncSnapshot(){
  const queue=readQueue(),keys=new Set(queue.map(queueKey));
  for(const key of blocked.keys())if(!keys.has(key))blocked.delete(key);
  const state=corrupt||storageError?'storage':connection==='unauthorized'?'unauthorized':activeWrites?'saving':flushing&&queue.length?'syncing':blocked.size?'conflict':queue.length?'pending':connection==='offline'?'offline':readFailures.size?'error':connection==='online'&&meta.lastSync?'synced':connection;
  return {state,connection,pending:queue.length,conflicts:blocked.size,flushing,activeWrites,lastContact:meta.lastContact||'',lastSync:meta.lastSync||'',lastLocalSave:meta.lastLocalSave||'',nextRetry,error:storageError||[...readFailures.values()].join('；')||transportError,corrupt,blocked:Object.fromEntries(blocked)};
}
export function syncLabel(){const s=syncSnapshot();return s.state==='storage'?'⚠ 儲存需檢查':s.state==='unauthorized'?`○ 需要配對${s.pending?'・待傳 '+s.pending:''}`:s.state==='saving'?'● 儲存中':s.state==='syncing'?`● 同步中 ${s.pending}`:s.state==='conflict'?`● 需核對 ${s.conflicts}`:s.pending?`${s.connection==='offline'?'○ 離線':'● 本機已存'}・待傳 ${s.pending}`:s.state==='error'?'○ 同步失敗':s.state==='synced'?'● 已同步':s.connection==='offline'?'○ 服務離線':'○ 確認連線';}
function connected(){connection='online';unauthorized=false;transportError='';failures=0;nextRetry=0;meta.lastContact=new Date().toISOString();notify();}
function disconnected(error){connection=unauthorized?'unauthorized':'offline';transportError=unauthorized?'裝置需要重新配對，目前也無法連線；待同步修改仍保留。':navigator.onLine?'無法連到筆記服務，請確認服務電腦、Tailscale 與網路連線。':'裝置目前沒有網路；已保存的待同步修改會保留。';failures++;nextRetry=Date.now()+Math.min(60000,5000*2**Math.min(failures-1,4));notify();return Object.assign(new Error(transportError),{cause:error,transport:true});}
export async function remote(path,data,{force=false}={}){
  if(!force&&connection==='offline'&&Date.now()<nextRetry)throw Object.assign(new Error(transportError),{transport:true});
  if(!unauthorized&&Date.now()-Date.parse(meta.lastContact||'1970-01-01')>15000){connection='checking';notify();}
  let response,result;
  try{response=await fetch('/api/'+path,data===undefined?{cache:'no-store',signal:AbortSignal.timeout(12000)}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(path.startsWith('full-backup-')?600000:['local-ai','health-photo'].includes(path)?120000:20000)});result=await response.json();}
  catch(error){if(data===undefined&&['state','finance'].includes(path))readFailures.set(path,'資料同步連線未完成。');throw disconnected(error);}
  if(response.status===401){unauthorized=true;connection='unauthorized';transportError='裝置授權已失效，請重新配對；待同步修改仍保留。';notify();throw Object.assign(new Error(result.error||transportError),{status:401});}
  connected();
  if(!response.ok){if(data===undefined&&['state','finance'].includes(path)){readFailures.set(path,result.error||'資料同步未完成');notify();}throw Object.assign(new Error(result.error||'服務暫時無法完成操作'),{status:response.status});}
  if(data===undefined&&['state','finance'].includes(path)){readFailures.delete(path);notify();}
  return result;
}
function mergedState(server,queue,cache){
  const result={...server,items:[...server.items]};
  for(const op of queue.filter(op=>op.path==='item')){
    const input=op.input;if(!input?.id)continue;
    const prior=cache.state?.items?.find(i=>i.id===input.id);
    const projected={...prior,...input,version:input.version+1,created:prior?.created||new Date().toISOString(),offline:true};delete projected.operationId;
    result.items=result.items.filter(i=>i.id!==input.id).concat(projected);
  }
  if(queue.some(op=>op.path==='finance')&&cache.finance){result.financeVersion=cache.finance.version;result.financeSummary=cache.finance.summary;result.bills=pendingBills(cache.finance.data,result.day.slice(0,7));}
  return result;
}
function cacheMutation(path,result){const cache=readCache();if(path==='finance'){cache.finance=result;if(cache.state){cache.state.financeVersion=result.version;cache.state.financeSummary=result.summary;cache.state.bills=pendingBills(result.data,cache.state.day.slice(0,7));}}else if(cache.state)cache.state.items=cache.state.items.filter(i=>i.id!==result.id).concat(result);cacheWrite(cache);}
export async function flushOffline({force=false}={}){
  if(force){nextRetry=0;}
  if(flight)return flight;
  flight=withQueueLock(async()=>{
    const initial=readQueue();if(corrupt||!initial.length)return;
    if(!force&&Date.now()<nextRetry)return;
    flushing=true;notify();const skipped=new Set();let sent=0;
    try{
      for(const op of initial){
        const key=queueKey(op);
        if(skipped.has(key)||skipped.has('item:'+op.input?.parentId))continue;
        if(op.copyPlan){blocked.set(key,'另存副本的結果尚待確認，請開啟同步中心繼續確認，不會重複建立。');skipped.add(key);continue;}
        if(!['item','finance'].includes(op.path)||!op.input?.operationId){blocked.set(key,'此筆待同步資料格式無法自動辨識，請先匯出核對。');skipped.add(key);continue;}
        try{await remote(op.path,op.input);}
        catch(error){if(!error.status||error.status===401)return;if(error.status>=500){transportError=error.message;nextRetry=Date.now()+5000;notify();return;}blocked.set(key,error.message);skipped.add(key);notify();continue;}
        const current=readQueue(),index=current.findIndex(entry=>entry.path===op.path&&JSON.stringify(entry.input)===JSON.stringify(op.input));
        if(index<0){transportError='其他視窗更新了待同步紀錄，稍後會重新核對。';return;}
        current.splice(index,1);write(QUEUE,current);blocked.delete(key);sent++;notify();
      }
      if(!readQueue().length){meta.lastSync=new Date().toISOString();blocked.clear();}
      if(sent)dispatchEvent(new Event('journal-offline-flushed'));
    }finally{flushing=false;notify();}
  }).finally(()=>{flight=null;});
  return flight;
}
function optimistic(path,input,queue){
  if(corrupt)throw new Error(storageError);
  const cache=readCache();if(!cache.state)throw new Error('請先連線配對並載入資料，再使用離線新增。');let result;
  if(path==='finance'){
    if(!cache.finance)throw new Error('請先在線上開啟記帳頁，再使用離線記帳。');if(input.version!==cache.finance.version)throw Object.assign(new Error('本機帳務已更新，請重新開啟再記帳。'),{status:409});
    const data=mutateFinance(cache.finance.data,input),summary=financeSummary(data,cache.state.day);result={data,version:input.version+1,summary};cache.finance=result;cache.state.financeVersion=result.version;cache.state.financeSummary=summary;cache.state.bills=pendingBills(data,cache.state.day.slice(0,7));
  }else{
    if(queue.some(op=>op.path==='item'&&op.input?.id===input.id&&op.copyPlan))throw Object.assign(new Error('這筆內容正在確認另存副本，請先在同步中心完成處理；目前輸入仍保留。'),{status:409});
    const prior=cache.state.items.find(i=>i.id===input.id);if((prior?.version||0)!==input.version)throw Object.assign(new Error('本機項目已更新，請重新開啟再修改。'),{status:409});if(!input.title?.trim()||!Object.hasOwn(types,input.type)||input.type==='A')throw new Error('請填寫有效的項目與分類。');
    result={...input,version:input.version+1,created:prior?.created||new Date().toISOString(),updated:new Date().toISOString(),offline:true};delete result.operationId;cache.state.items=cache.state.items.filter(i=>i.id!==input.id).concat(result);
  }
  if(queue.length>=500)throw new Error('待同步項目已達 500 筆，請先連線同步或匯出核對。');
  write(QUEUE,queue.concat({path,input,queuedAt:new Date().toISOString()}));
  try{write(CACHE,cache);}catch(error){try{write(QUEUE,queue);}catch{}throw error;}
  meta.lastLocalSave=new Date().toISOString();notify();return result;
}
export async function offlineRequest(path,data){
  if(data!==undefined&&['item','finance'].includes(path))return withQueueLock(async()=>{
    activeWrites++;notify();try{
      const queue=readQueue(),input={...data,operationId:data.operationId||newOperationId()};if(corrupt)throw new Error(storageError);
      if(queue.length)return optimistic(path,input,queue);
      try{const result=await remote(path,input);cacheMutation(path,result);meta.lastSync=new Date().toISOString();notify();return result;}
      catch(error){if(error.status)throw error;return optimistic(path,input,queue);}
    }finally{activeWrites--;notify();}
  });
  if(data===undefined&&['state','finance'].includes(path)){
    await flushOffline();
    return withQueueLock(async()=>{
      const queue=readQueue(),cache=readCache();
      try{
        const server=await remote(path);let result=server;
        if(path==='state')result=mergedState(server,queue,cache);
        if(path==='finance'&&queue.some(op=>op.path==='finance')&&cache.finance)result=cache.finance;
        cache[path]=result;cacheWrite(cache);readFailures.delete(path);if(!queue.length&&!corrupt)meta.lastSync=new Date().toISOString();notify();return {...result,...(queue.length?{offlinePending:queue.length}:{})};
      }catch(error){readFailures.set(path,error.message);notify();if(error.status)throw error;if(unauthorized)throw Object.assign(new Error('請先重新配對裝置。'),{status:401});const cached=cache[path];if(cached)return {...cached,...(path==='state'?{day:dayKey()}:{}),offline:true,...(queue.length?{offlinePending:queue.length}:{})};throw error;}
    });
  }
  return remote(path,data);
}
export async function adoptServerGroup(key,signature){
  return withQueueLock(async()=>{
    const queue=readQueue();if(corrupt)throw new Error(storageError);if(JSON.stringify(queue)!==signature)throw new Error('待同步修改有變動，請重新查看並匯出後再處理。');
    const state=await remote('state',undefined,{force:true}),finance=await remote('finance',undefined,{force:true});if(JSON.stringify(readQueue())!==signature)throw new Error('另一個視窗更新了修改，請重新查看後再處理。');
    const selected=queue.filter(op=>queueKey(op)===key),remaining=queue.filter(op=>queueKey(op)!==key);
    if(selected.some(op=>op.input?.type==='P'&&!state.items.some(i=>i.id===op.input.id))&&remaining.some(op=>selected.some(parent=>op.input?.parentId===parent.input.id)))throw new Error('這個專案已被移除，但還有本機子項目待同步；請先保存並處理子項目。');
    write(QUEUE,remaining);blocked.delete(key);const cache=readCache();cache.state=mergedState(state,remaining,cache);if(!remaining.some(op=>op.path==='finance'))cache.finance=finance;cacheWrite(cache);notify();
  });
}
export async function resetCorruptQueue(expected){return withQueueLock(async()=>{if(localStorage.getItem(QUEUE)!==expected)throw new Error('同步紀錄已有變動，請重新匯出。');await remote('state',undefined,{force:true});if(localStorage.getItem(QUEUE)!==expected)throw new Error('同步紀錄已有變動，請重新匯出。');write(QUEUE,[]);corrupt=false;storageError='';blocked.clear();notify();});}
export async function copyLocalGroup(key,signature){
  return withQueueLock(async()=>{
    let queue=readQueue();if(corrupt)throw new Error(storageError);if(JSON.stringify(queue)!==signature)throw new Error('待同步修改有變動，請重新查看並匯出後再處理。');
    const selected=queue.filter(op=>queueKey(op)===key);if(!selected.length||selected.some(op=>op.path!=='item'))throw new Error('帳務修改不可自動另存，以免重複入帳；請依匯出內容逐筆核對。');
    const latest=selected.at(-1).input,state=await remote('state',undefined,{force:true});
    if(JSON.stringify(readQueue())!==signature)throw new Error('另一個視窗更新了修改，請重新查看後再處理。');
    let plan=selected.find(op=>op.copyPlan)?.copyPlan;
    if(plan&&selected.some(op=>!plan.covered?.includes(op.input.operationId)))throw new Error('另存副本後又出現新修改，請先保留匯出檔並重新核對，不會清除任何內容。');
    if(!plan){const title=(latest.title||'本機項目').slice(0,150)+'（本機副本）';const parentId=state.items.some(item=>item.id===latest.parentId&&item.type==='P')?latest.parentId:'';
      plan={body:{...latest,id:newOperationId(),version:0,operationId:newOperationId(),title,parentId,focus:false},covered:selected.map(op=>op.input.operationId)};
      const head=queue.findIndex(op=>queueKey(op)===key);queue[head]={...queue[head],copyPlan:plan};write(QUEUE,queue);notify();
    }
    const expected=JSON.stringify(queue.filter(op=>queueKey(op)===key)),copy=await remote('item',plan.body,{force:true});
    if(JSON.stringify(readQueue().filter(op=>queueKey(op)===key))!==expected)throw new Error('副本已保存，但另一個視窗更新了本機修改；請重新匯出核對，未清除待同步內容。');
    const remaining=readQueue().filter(op=>queueKey(op)!==key).map(op=>latest.type==='P'&&op.input?.parentId===latest.id?{...op,input:{...op.input,parentId:copy.id}}:op);
    write(QUEUE,remaining);blocked.delete(key);cacheMutation('item',copy);notify();return copy;
  });
}
export function forceReconnect(){nextRetry=0;return flushOffline({force:true});}
addEventListener('offline',()=>{connection='offline';transportError='裝置目前沒有網路；本機修改會保留，恢復連線後重試。';notify();});
addEventListener('online',()=>{nextRetry=0;connection='checking';notify();});
addEventListener('storage',event=>{if([QUEUE,CACHE,META].includes(event.key)||event.key===null){meta=parse(META,meta);notifyLocal();}});
function notifyLocal(){dispatchEvent(new Event('journal-sync-state'));}
