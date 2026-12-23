import {eventScheduleText} from './event-schedule.mjs';
import { CACHE,QUEUE,readQueue,readCache,queueKey,syncSnapshot,syncLabel,remote,forceReconnect,adoptServerGroup,copyLocalGroup,resetCorruptQueue } from './sync-engine.mjs';
import { types,statuses } from './model.mjs';
import { money } from './finance-model.mjs';
import { taskProgressText } from './task-progress.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=value=>value&&Number.isFinite(new Date(value).getTime())?new Date(value).toLocaleString('zh-TW',{hour12:false}):'尚無成功紀錄';
const stateText=s=>({checking:'正在確認連線',online:'服務可連線',offline:'筆記服務離線',unauthorized:'需要重新配對',saving:'正在儲存',syncing:'正在同步本機修改',conflict:'有修改需要核對',pending:'本機已保存，等待同步',synced:'此裝置修改已送達服務',error:'同步未完成',storage:'本機儲存需要檢查'})[s.state]||'等待連線';
export function offlinePanel(){return `<section class="panel spaced"><h2>連線與同步</h2><p data-sync-summary>${esc(stateText(syncSnapshot()))}</p><p class="muted">右上角狀態可隨時開啟同步中心。離線修改會保存在這台裝置；有衝突時可比較兩邊內容後再決定。</p><div class="toolbar"><button class="quiet" type="button" data-offline="review">開啟同步中心</button><button class="quiet" type="button" data-offline="retry">重新連線</button><button class="quiet" type="button" data-offline="export">匯出待同步資料</button></div></section>`;}
function financeDescription(op){const input=op.input||{},row=input.row||{},names={transaction:'交易','transaction-with-fee':'交易與手續費',reconcile:'核對帳目',account:'帳戶',category:'分類',budget:'預算',rule:'固定收支',balance:'更改餘額','reorder-accounts':'調整帳戶順序','delete-transaction':'刪除交易','delete-account':'刪除帳戶','delete-rule':'刪除固定收支'};return [names[input.op]||input.op||'帳務修改',row.note||row.name,Number.isSafeInteger(row.amount)?money(row.amount):'',row.date,input.fee?'手續費 '+money(input.fee.amount):'',input.op==='reconcile'?(input.ids?.length||0)+' 筆':'' ].filter(Boolean).join(' · ');}
function itemFields(item,projects=[]){
  if(!item)return '<p class="muted">服務端沒有這筆內容，可能尚未新增或已被移除。</p>';
  const parent=projects.find(p=>p.id===item.parentId),fields=[['項目',item.title],['分類',types[item.type]],['狀態',['T','P'].includes(item.type)?statuses[item.status]:''],['排程',[item.date,item.time].filter(Boolean).join(' ')],['完成期限',[item.dueDate,item.dueTime].filter(Boolean).join(' ')],['上級專案',item.parentId?(parent?.title||'專案已移除或尚未同步'):''],['封存',item.archived?'已封存':''],['任務進度',taskProgressText(item)],[item.type==='T'?'下次繼續':'下一步',item.next],['行程安排',eventScheduleText(item)],['已完成日期',(item.occurrenceDone||[]).join('、')],['筆記',item.notes]];
  return '<dl class="sync-fields">'+fields.filter(([,v])=>v).map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')+'</dl>';
}
export function wireOffline(refresh){
  const dialog=document.createElement('dialog');dialog.id='offline-review';dialog.setAttribute('aria-labelledby','sync-center-title');
  dialog.innerHTML='<header class="dialog-head"><h2 id="sync-center-title">連線與同步中心</h2><button type="button" class="quiet" data-sync-close aria-label="關閉同步中心">✕</button></header><div data-sync-facts></div><p data-sync-message role="status" aria-live="polite"></p><div class="toolbar"><button class="primary" type="button" data-sync-retry>重新連線／同步</button><button class="quiet" type="button" data-sync-export>匯出本機待同步資料</button><button class="quiet" type="button" data-sync-load>更新服務端對照</button></div><p class="muted">先匯出保存，再選擇另存本機副本或改用服務端版本。未選擇時會繼續保留本機修改，不會自動覆蓋。</p><div data-sync-groups></div><button class="quiet danger" type="button" data-sync-reset hidden disabled>已保存檔案，重新建立同步紀錄</button>';
  document.body.append(dialog);
  let server=null,finance=null,serverAt='',exported='',shown='',busy=false,loading=false;
  const groups=dialog.querySelector('[data-sync-groups]'),feedback=dialog.querySelector('[data-sync-message]');
  function signature(){return JSON.stringify(readQueue());}
  function update(){
    const s=syncSnapshot(),indicator=document.getElementById('sync');
    if(indicator){const label=syncLabel();if(indicator.textContent!==label)indicator.textContent=label;indicator.dataset.syncState=s.state;indicator.title=stateText(s)+'，點選查看連線與同步';}
    const banner=document.getElementById('sync-banner');if(banner){const warn=['offline','unauthorized','conflict','storage','error'].includes(s.state)||s.pending>0;banner.hidden=!warn;banner.querySelector('span').textContent=s.error||`${stateText(s)}${s.pending?'，'+s.pending+' 項修改保存在此裝置':''}。`;}
    for(const el of document.querySelectorAll('[data-sync-summary]'))el.textContent=`${stateText(s)} · 待同步 ${s.pending} 項 · 上次成功 ${time(s.lastSync)}`;
    if(!dialog.open)return;
    dialog.querySelector('[data-sync-facts]').innerHTML=`<dl class="diagnostic-grid"><div><dt>目前狀態</dt><dd>${esc(stateText(s))}</dd></div><div><dt>待同步／需核對</dt><dd>${s.corrupt?'紀錄異常，請先匯出':s.pending+' 項修改／'+s.conflicts+' 組'}</dd></div><div><dt>最後成功連線</dt><dd>${time(s.lastContact)}</dd></div><div><dt>最後成功同步</dt><dd>${time(s.lastSync)}</dd></div><div><dt>本機最近保存</dt><dd>${time(s.lastLocalSave)}</dd></div><div><dt>服務網址</dt><dd>${esc(location.origin)}</dd></div></dl>${s.error?`<p class="status-error">${esc(s.error)}</p>`:''}${s.connection==='offline'&&s.nextRetry>Date.now()?`<p class="muted">將自動重試，最晚約 ${Math.ceil((s.nextRetry-Date.now())/1000)} 秒；也可手動重新連線。</p>`:''}`;
    const queue=readQueue(),stamp=JSON.stringify({queue,blocked:s.blocked,serverAt,exported,busy});if(stamp===shown)return;shown=stamp;
    const expanded=new Set([...groups.querySelectorAll('details[open]')].map(d=>d.dataset.key));
    const map=new Map();for(const op of queue){const key=queueKey(op);if(!map.has(key))map.set(key,[]);map.get(key).push(op);}
    const cache=readCache();
    groups.innerHTML=[...map].map(([key,ops])=>{
      const last=ops.at(-1),isFinance=last.path==='finance',local=last.input||{},remoteItem=server?.items.find(item=>item.id===local.id),reason=s.blocked[key]||s.blocked['item:'+local.parentId]||'',title=isFinance?'帳務修改':local.title||'無法辨識的項目';
      const localHTML=isFinance?`<ul>${ops.map(op=>`<li>${esc(financeDescription(op))}</li>`).join('')}</ul>`:itemFields(local,cache.state?.items);
      const remoteHTML=!server?'<p class="muted">請按「更新服務端對照」取得目前版本。</p>':isFinance?`<p>服務端帳務版本 ${finance?.version??'尚未取得'}，共有 ${finance?.data.transactions.length??0} 筆交易。</p><p class="muted">帳務不會自動複製或強制覆蓋，避免重複入帳；請依匯出內容逐筆核對。</p>`:itemFields(remoteItem,server.items);
      const canAct=!busy&&server&&s.connection==='online'&&exported===signature();
      return `<article class="sync-group" data-key="${esc(key)}"><h3>${esc(title)}</h3><p class="muted">${ops.length} 次本機修改 · ${last.queuedAt?time(last.queuedAt):'較早保存的待同步資料'}</p>${reason?`<p class="status-error">${esc(reason)}</p>`:'<p class="muted">本機內容已保留，等待服務端確認。</p>'}<details data-key="${esc(key)}" ${expanded.has(key)||reason?'open':''}><summary>比較本機與服務端</summary><div class="sync-compare"><section><h4>本機待同步版本</h4>${localHTML}</section><section><h4>服務端目前版本</h4>${remoteHTML}</section></div></details><div class="toolbar"><button type="button" class="quiet" data-sync-copy="${esc(key)}" ${!canAct||isFinance?'disabled':''}>${ops.some(op=>op.copyPlan)?'繼續確認本機副本':'另存本機副本'}</button><button type="button" class="quiet" data-sync-adopt="${esc(key)}" ${canAct?'':'disabled'}>${isFinance?'改用服務端帳務':'改用服務端版本'}</button></div>${!canAct?'<p class="muted">處理前請先連線、取得對照並匯出保存；內容變動後需重新匯出。</p>':''}</article>`;
    }).join('')||(s.corrupt?'<p class="status-error">同步紀錄無法讀取，請匯出原始內容保存後再重建。</p>':'<p class="empty">目前沒有待同步修改。</p>');
    const reset=dialog.querySelector('[data-sync-reset]');reset.hidden=!s.corrupt;reset.disabled=busy||exported!==localStorage.getItem(QUEUE);
  }
  async function load(){if(loading)return;loading=true;try{server=await remote('state',undefined,{force:true});finance=await remote('finance',undefined,{force:true});serverAt=new Date().toISOString();}catch(error){feedback.textContent='暫時無法讀取服務端對照：'+error.message;}finally{loading=false;shown='';update();}}
  function open(){if(!dialog.open)dialog.showModal();update();void load();}
  function exportQueue(){
    const s=syncSnapshot(),queue=readQueue(),raw=localStorage.getItem(QUEUE),data={format:'journal-pending-changes',version:2,createdAt:new Date().toISOString(),origin:location.origin,operations:queue,...(s.corrupt?{unreadableQueue:raw}:{})};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='子彈筆記-待同步修改-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);exported=s.corrupt?raw:JSON.stringify(queue);feedback.textContent='已要求下載本機修改，請確認檔案已保存。匯出不會清除任何內容。';shown='';update();
  }
  async function retry(){if(busy)return;busy=true;feedback.textContent='正在重新連線與同步…';update();try{await forceReconnect();await refresh();await load();feedback.textContent=syncSnapshot().pending?'尚有修改保留在本機，請查看需要核對的內容。':'連線檢查完成，沒有待同步修改。';}catch(error){feedback.textContent=error.message;}finally{busy=false;shown='';update();}}
  dialog.querySelector('[data-sync-close]').onclick=()=>dialog.close();dialog.querySelector('[data-sync-retry]').onclick=retry;dialog.querySelector('[data-sync-export]').onclick=exportQueue;dialog.querySelector('[data-sync-load]').onclick=()=>void load();
  dialog.addEventListener('click',async event=>{
    const button=event.target.closest('[data-sync-copy],[data-sync-adopt],[data-sync-reset]');if(!button||busy)return;
    const stamp=signature();if(syncSnapshot().corrupt?exported!==localStorage.getItem(QUEUE):stamp!==exported){feedback.textContent='本機修改已變動，請重新匯出保存。';return;}
    if(!confirm(button.hasAttribute('data-sync-copy')?'確認已保存匯出檔？將把這組本機版本另存成新項目，原本服務端內容保留。':'確認已保存匯出檔？將停止傳送這組本機修改，改用服務端目前內容。'))return;
    busy=true;shown='';update();
    try{
      if(button.hasAttribute('data-sync-reset'))await resetCorruptQueue(exported);
      else if(button.dataset.syncCopy)await copyLocalGroup(button.dataset.syncCopy,stamp);
      else await adoptServerGroup(button.dataset.syncAdopt,stamp);
      feedback.textContent=button.dataset.syncCopy?'本機版本已另存為新項目，原服務端內容未被覆蓋。':'已改用服務端版本；本機修改仍可從已匯出的檔案找回。';
      exported='';await refresh();await load();
    }catch(error){feedback.textContent='未完成處理：'+error.message+' 本機待同步資料仍保留，請重新匯出並核對。';}
    finally{busy=false;shown='';update();}
  });
  document.addEventListener('click',event=>{const button=event.target.closest('[data-offline],#sync,[data-open-sync]');if(!button)return;if(button.id==='sync'||button.hasAttribute('data-open-sync')||button.dataset.offline==='review')open();if(button.dataset.offline==='retry'){open();void retry();}if(button.dataset.offline==='export'){open();exportQueue();}});
  addEventListener('journal-sync-state',update);addEventListener('journal-offline-flushed',update);addEventListener('online',()=>void refresh());
  setInterval(()=>{if(dialog.open)update();},1000);update();return {open};
}
