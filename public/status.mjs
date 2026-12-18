import { deviceText, durationText, elapsedSeconds } from './diagnostics-model.mjs';
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString('zh-TW',{hour12:false}) : '尚無紀錄';
export function notificationPanel(message = '') {
  return '<dl id="notification-diagnostics" class="diagnostic-grid"><div><dt>裝置狀態</dt><dd>讀取中…</dd></div></dl><p class="muted">推播服務接受訊息不代表手機已顯示；靜音、勿擾與省電設定仍可能影響提示。</p><p id="push-feedback" role="status">'+esc(message)+'</p>';
}
export function runtimePanel() {
  return '<section class="panel spaced"><div class="toolbar"><h2>AI 執行狀態</h2><button type="button" class="quiet" data-status-refresh>更新狀態</button></div><div id="ai-runtime-panel" aria-live="polite"><p class="muted">正在讀取服務電腦狀態…</p></div><a class="quiet" href="#tasks">查看 AI 任務中心</a></section>';
}
export function wireStatus({ state, request, device }) {
  let runtime = null, failure = '', busy = false, checked = '', native = null, local = null, serial = 0;
  const rows = values => '<dl class="diagnostic-grid">'+values.map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('')+'</dl>';
  async function notification(requestNative = true) {
    const container = document.querySelector('#notification-diagnostics'); if (!container || !state()) return;
    const nativeBridge = window.JournalAndroid;
    if (requestNative && nativeBridge?.notificationStatus) { try { nativeBridge.notificationStatus(); } catch {} }
    let sw='不支援', subscription='未訂閱';
    try {
      if ('serviceWorker' in navigator) { const reg=await navigator.serviceWorker.getRegistration();sw=reg?.active?'已啟動':reg?'安裝中':'尚未啟動';if(reg?.pushManager)subscription=(await reg.pushManager.getSubscription())?'本瀏覽器已有訂閱':'本瀏覽器尚未訂閱'; }
    } catch { sw='無法讀取，請確認 HTTPS 與瀏覽器設定'; }
    if (!container.isConnected) return;
    const permission = !window.Notification ? '此環境不提供網頁通知權限' : ({granted:'已允許',denied:'已封鎖，請到瀏覽器的網站通知設定開啟',default:'尚未允許，按「用這台接收」提出申請'})[Notification.permission];
    const current=state(), values=[['服務連線',failure?'無法更新，顯示上次狀態':checked?'已連線 · '+time(checked):'尚未確認'],['安全連線',isSecureContext?'可使用安全功能':'未使用 HTTPS，無法啟用系統推播']];
    if(nativeBridge) {
      values.push(['Android 通知權限',native?(native.permission&&native.appEnabled?'已允許':'已關閉，請到 Android 通知設定開啟'):'需要更新 Android App 才能讀取權限'],
        ['到點提醒管道',native?(native.remindersEnabled?'已開啟':'已關閉，請到 Android 通知設定開啟'):'尚未回報'],
        ['通知列卡片',native?(native.cardEnabled?(native.dismissed?'已清除，可按「顯示通知列卡片」重新顯示':'已啟用'):'未啟用'):'尚未回報'],
        ['原生資料同步',native?time(native.syncedAt)+(native.syncError?' · '+native.syncError:''):'尚未回報'],
        ['最近原生提醒',native?.noticeAt?time(native.noticeAt)+' · '+(native.noticeError||'已交給 Android 系統顯示，未確認使用者已看到'):'尚無紀錄']);
    } else values.push(['網頁通知權限',permission],['背景服務',sw],['本機推播訂閱',subscription]);
    values.push(['網頁推播服務',current.pushKey?'已啟用':'未啟用'],['網頁推播接收裝置',current.pushDevice===device?'這台裝置':current.pushDevice?'另一台裝置':'尚未指定']);
    if(current.pushTest)values.push(['最近測試',time(current.pushTest.at)+' · '+(current.pushTest.status==='accepted'?'推播服務已接受（未確認裝置顯示）':current.pushTest.error||'失敗')]);
    container.innerHTML=rows(values).replace(/^<dl[^>]*>|<\/dl>$/g,'');
  }
  function renderRuntime() {
    const el=document.querySelector('#ai-runtime-panel');if(!el)return;
    if(!runtime){el.innerHTML=`<p class="${failure?'status-error':'muted'}">${esc(failure||'讀取中…')}</p>`;return;}
    const model=runtime.model,quick=runtime.quick,active=runtime.activeJobs||[],phase=runtime.generating||runtime.transcribing?'處理中':active.length?'有任務排隊':'閒置（目前沒有執行 AI）';
    const values=[['服務狀態',phase],['Ollama',({disabled:'未設定模型',offline:'無法連線，請啟動 Ollama',idle:'已連線，模型已安裝、尚未載入',loaded:'已連線，模型已載入',missing:'已連線，但找不到已設定的模型',unverified:'已連線，尚無法確認模型是否安裝'})[model.status]||'尚未回報'],['模型',model.model||'未設定'],['模型配置',deviceText(model.device)],['語音辨識模型',runtime.asrReady?'已安裝':'尚未安裝'],['背景任務',`${active.filter(j=>j.status==='running').length} 個執行中／${active.filter(j=>j.status==='queued').length} 個排隊中`],['狀態更新',time(checked)]];
    if(quick)values.push(['最近即時處理',modeLabel(quick.mode)+' · '+({running:'處理中',completed:'已完成',failed:'失敗'}[quick.status]||quick.status)],['即時處理耗時',durationText(elapsedSeconds(quick.started,quick.finished))]);
    el.innerHTML=(failure?`<p class="status-error">${esc(failure)}；以下為上次取得的狀態。</p>`:'')+rows(values)+`<p class="muted">Ollama 裝置依模型記憶體配置回報，並非 GPU 使用率。未載入或無回報時，不推測為 CPU。單次文字生成不提供精確百分比。</p>`+(quick?.error?`<p class="status-error">最近失敗原因：${esc(quick.error)}</p>`:'');
  }
  async function refresh() {
    if(busy||!state())return;busy=true;
    try{runtime=await request('runtime-status');checked=new Date().toISOString();failure='';}
    catch(error){failure=error.message||'無法連到服務電腦';}
    finally{busy=false;renderRuntime();void notification();renderLocal();}
  }
  function modeLabel(mode) {return ({polish:'修飾語句',proofread:'語句檢查',voice:'語音內容分類',review:'日誌回顧',plan:'專案規劃',tasks:'拆分任務',meeting:'整理會議', 'meeting-part':'分段摘要','health-photo':'辨識健康照片'})[mode]||'本地 AI';}
  function renderLocal() {
    if(!local?.el.isConnected)return;
    const r=local,model=runtime?.model;
    r.el.innerHTML=`<strong>${esc(r.label)} · ${r.finished?(r.error?'失敗':'完成'):'處理中'}</strong><p>耗時 ${durationText(elapsedSeconds(r.started,r.finished))} · 模型配置：${esc(deviceText(model?.device))}</p>${r.finished?'':'<progress aria-label="AI 處理中，模型未提供精確百分比"></progress><p class="muted">模型未提供精確百分比；仍在等待回應。</p>'}${r.error?`<p class="status-error">${esc(r.error)}</p>`:''}`;
  }
  async function track(run,mode) {
    const token=++serial,el=document.createElement('section');el.className='ai-live-status';el.setAttribute('role','status');
    const dialog=document.activeElement?.closest('dialog')||[...document.querySelectorAll('dialog[open]')].at(-1);
    const header=dialog?.querySelector('.dialog-head');
    (dialog||document.querySelector('#journal')).querySelectorAll('.ai-live-status').forEach(node=>node.remove());
    if(header)header.after(el);else document.querySelector('#journal').prepend(el);
    local={token,el,label:modeLabel(mode),started:new Date().toISOString(),finished:'',error:''};renderLocal();
    const interval=setInterval(()=>{renderLocal();void refresh();},1000);
    try {const result=await run();if(local?.token===token)local.finished=new Date().toISOString();return result;}
    catch(error){if(local?.token===token){local.error=error.message;local.finished=new Date().toISOString();}throw error;}
    finally{clearInterval(interval);renderLocal();void refresh();}
  }
  addEventListener('journal-native-notification-status',event=>{native=event.detail;void notification(false);});
  addEventListener('journal-status-render',()=>{renderRuntime();void notification(false);});
  document.addEventListener('click',event=>{if(event.target.closest('[data-status-refresh]'))void refresh();});
  addEventListener('focus',()=>{if(location.hash==='#alerts')void refresh();});
  setInterval(()=>{if(['#alerts','#tasks'].includes(location.hash))void refresh();},4000);
  return {refresh,track,notification};
}
