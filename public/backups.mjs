import {recordingStore,resumableAudio} from './recording-store.mjs';
export const backupPanel = () => `<section class="panel spaced" id="backup-panel">
  <h2>備份與還原</h2>
  <p id="backup-complete-state" class="muted" role="status">正在讀取最近完整備份…</p>
  <p class="muted">完整備份包含筆記、帳務、已保存錄音、AI 工作與這台裝置的文字草稿。服務每日保留 7 份完整備份、30 份文字備份；其他裝置尚未同步的內容不在其中。</p>
  <div class="toolbar"><button type="button" class="primary" id="backup-complete">完整備份與下載</button><button type="button" class="quiet" id="backup-complete-list">查看完整備份</button></div>
  <div id="backup-files"></div><button type="button" class="quiet" id="backup-drafts">查看保留的裝置草稿副本</button>
  <label>完整備份還原（.journal）<input type="file" id="backup-complete-file" accept=".journal"></label><p id="backup-complete-preview" class="muted"></p><button type="button" class="quiet" id="backup-complete-restore" disabled>確認還原完整備份</button>
  <details><summary>僅文字資料的相容備份</summary>
  <div class="toolbar">
    <button type="button" class="quiet" id="backup-create">建立並下載備份</button>
    <button type="button" class="quiet" id="backup-list">查看電腦上的備份</button>
  </div>
  <label>選擇備份檔以預覽還原<input type="file" id="backup-file" accept=".json,application/json"></label>
  <p id="backup-preview" class="muted"></p>
  <button type="button" class="quiet" id="backup-restore" disabled>確認還原這份備份</button>
  <button type="button" class="quiet" id="backup-cancel" hidden>取消預覽</button>
  </details>
  <p id="backup-status" role="status"></p>
</section>`;

export function wireBackups({ request, restored }) {
  const find = id => document.getElementById('backup-' + id);
  let documentToRestore;
  let preview;
  let busy = false;
  let completePreview;
  const clientDrafts=()=>Object.fromEntries(Object.keys(localStorage).filter(k=>/^(journal-draft:|journal-recording:|journal-home-|journal-voice-|journal-finance-(?:draft:|preferences))/.test(k)).map(k=>[k,localStorage.getItem(k)]));
  const assertSynced=()=>{if(localStorage.getItem('journal-write-queue-v2')&&localStorage.getItem('journal-write-queue-v2')!=='[]')throw Error('請先完成待同步修改，避免還原時遺漏或重送。');};
  async function updateStatus(){if(!find('complete-state')||busy)return;try{const result=await request('full-backups'),last=result.files[0],out=find('complete-state');if(out)out.textContent=result.error|| (last?'最近完整備份：'+new Date(last.createdAt).toLocaleString('zh-TW',{hour12:false})+' · '+(last.bytes/1024**2).toFixed(1)+' MB':'尚無完整備份，請先建立一份並下載保存。');}catch(error){if(find('complete-state'))find('complete-state').textContent='無法讀取備份狀態：'+error.message;}}
  function showDraftCopies(){const modal=document.createElement('dialog');modal.id='backup-draft-copies';const header=document.createElement('header');header.className='dialog-head';const title=document.createElement('h2');title.textContent='裝置草稿副本';const close=document.createElement('button');close.type='button';close.className='quiet';close.textContent='✕';close.setAttribute('aria-label','關閉');close.onclick=()=>modal.close();header.append(title,close);modal.append(header);const conflicts=JSON.parse(localStorage.getItem('journal-imported-draft-conflicts')||'{}'),before=JSON.parse(localStorage.getItem('journal-before-restore-drafts')||'{}').drafts||{};for(const [label,values]of [['匯入備份',conflicts],['還原前',before]])for(const [name,value]of Object.entries(values)){const section=document.createElement('section'),h=document.createElement('h3'),pre=document.createElement('pre'),take=document.createElement('button');h.textContent=label+' · '+name;pre.textContent=value;pre.style.whiteSpace='pre-wrap';pre.style.overflowWrap='anywhere';take.type='button';take.className='quiet';take.textContent='取回這份草稿／設定';take.onclick=()=>{if(confirm('以這份內容取代目前同名草稿？來源副本仍保留。')){try{localStorage.setItem(name,value);take.textContent='已取回，重新開啟對應編輯器即可恢復';}catch{take.textContent='儲存失敗，請先複製內容。';}}};section.append(h,pre,take);modal.append(section);}if(!Object.keys(conflicts).length&&!Object.keys(before).length){const p=document.createElement('p');p.textContent='沒有保留的還原草稿副本。';modal.append(p);}document.body.append(modal);modal.addEventListener('close',()=>modal.remove(),{once:true});modal.showModal();}
  function download(name) {
    const link = document.createElement('a');
    link.href = '/api/backup?name=' + encodeURIComponent(name);
    link.download = name;
    link.click();
  }
  function controls() {
    const panel = find('panel');
    if (!panel) return;
    for (const control of panel.querySelectorAll('button, input')) control.disabled = busy;
    find('restore').disabled = busy || !preview;
    find('complete-restore').disabled=busy||!completePreview;
  }
  async function run(operation) {
    if (busy) return;
    busy = true;
    controls();
    try { await operation(); }
    catch (error) { if (find('status')) find('status').textContent = error.message; }
    finally { busy = false; controls();void updateStatus(); }
  }
  document.addEventListener('change', event => {
    if(event.target.id==='backup-complete-file'){void run(async()=>{completePreview=undefined;const file=event.target.files[0];if(!file)return;assertSynced();find('status').textContent='正在上傳並校驗完整備份，錄音較多時需要一些時間…';const response=await fetch('/api/full-backup-stage',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file,signal:AbortSignal.timeout(600000)});const result=await response.json();if(!response.ok)throw Error(result.error);completePreview=result;find('complete-preview').textContent=`${result.createdAt}：${result.entries} 筆記、${result.audio} 錄音、${result.jobs} AI 工作、${result.clientDrafts} 裝置草稿／設定。還原會取代目前服務資料；現有裝置草稿會先保存副本。`;find('status').textContent='校驗完成，請確認內容再還原。';});return;}
    if (event.target.id !== 'backup-file') return;
    void run(async () => {
      documentToRestore = preview = undefined;
      find('preview').textContent = '';
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 20 * 1024 * 1024) throw new Error('備份檔需在 20 MB 內。');
      find('status').textContent = '正在檢查備份格式與內容…';
      try { documentToRestore = JSON.parse(await file.text()); }
      catch { throw new Error('這個檔案無法讀取，請選擇子彈筆記匯出的 JSON 備份。'); }
      preview = await request('backup-preview', { document: documentToRestore });
      find('preview').textContent = `備份時間 ${new Date(preview.createdAt).toLocaleString('zh-TW', { hour12: false })}。
        筆記 ${preview.entries} 筆、日常與生日 ${preview.rules} 筆、健康紀錄 ${preview.health} 筆。
        ${preview.glossary == null ? '此舊備份未包含詞彙，會保留現有共用詞彙。' : '共用詞彙 ' + preview.glossary + ' 組。'}
        ${preview.finance == null ? '此舊備份未包含帳務，會保留目前帳務。' : '收支帳目 ' + preview.finance + ' 筆。'}
        還原會以這份內容取代目前資料，先自動備份現況。配對與推播裝置設定沿用目前電腦。`;
      find('cancel').hidden = false;
      find('status').textContent = '檢查完成，請核對再確認。';
    });
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button?.closest('#backup-panel') || busy) return;
    if (button.dataset.backupName) { download(button.dataset.backupName); return; }
    void run(async () => {
      if(button.id==='backup-drafts'){showDraftCopies();return;}
      if(button.dataset.completeName){const a=document.createElement('a');a.href='/api/full-backup?name='+encodeURIComponent(button.dataset.completeName);a.download=button.dataset.completeName;a.click();return;}
      if(button.id==='backup-complete'){assertSynced();find('status').textContent='正在保存這台裝置尚未送出的錄音片段…';for(const r of await recordingStore.list()){const blob=await recordingStore.blob(r.id,r.mime);if(!blob.size)continue;const audio=await resumableAudio(blob,r.id,r.title||'恢復錄音',text=>find('status').textContent=text);localStorage.setItem('journal-recording:'+r.id,JSON.stringify({...r,savedId:audio.id}));}find('status').textContent='正在建立含錄音的完整備份…';const result=await request('full-backup-create',{client:clientDrafts()});const a=document.createElement('a');a.href='/api/full-backup?name='+encodeURIComponent(result.name);a.download=result.name;a.click();find('status').textContent=`完整備份已建立（${result.audio} 錄音），請確認下載完成。`;return;}
      if(button.id==='backup-complete-list'){const result=await request('full-backups');const container=find('files');container.replaceChildren();for(const file of result.files){const b=document.createElement('button');b.type='button';b.className='quiet';b.dataset.completeName=file.name;b.textContent=({'manual':'手動','daily':'每日','before-restore':'還原前'}[file.kind]||'完整備份')+' · '+new Date(file.createdAt).toLocaleString('zh-TW',{hour12:false})+' · '+(file.bytes/1024**2).toFixed(1)+' MB';container.append(b);}find('status').textContent=result.error||'每日完整備份不含未同步的裝置草稿。';return;}
      if(button.id==='backup-complete-restore'&&completePreview){assertSynced();if(!confirm('確認還原完整備份？會先備份目前服務資料，這台既有草稿也會另存。'))return;const local=clientDrafts();localStorage.setItem('journal-before-restore-drafts',JSON.stringify({at:new Date().toISOString(),drafts:local}));find('status').textContent='正在建立安全備份並還原錄音與資料…';const result=await request('full-backup-restore',{token:completePreview.token,confirm:'RESTORE'});const recovered={};for(const [k,v]of Object.entries(result.client||{})){if(!/^(journal-draft:|journal-recording:|journal-home-|journal-voice-|journal-finance-(?:draft:|preferences))/.test(k))continue;if(localStorage.getItem(k)&&localStorage.getItem(k)!==v)recovered[k]=v;else localStorage.setItem(k,v);}if(Object.keys(recovered).length)localStorage.setItem('journal-imported-draft-conflicts',JSON.stringify(recovered));completePreview=undefined;await restored();if(find('status'))find('status').textContent='完整還原完成；既有草稿保留，不同版本存入匯入草稿副本。安全備份：'+result.safetyBackup;return;}
      if (button.id === 'backup-create') {
        find('status').textContent = '正在建立備份…';
        const result = await request('backup-create', {});
        download(result.name);
        find('status').textContent = '備份已建立，請查看瀏覽器的下載紀錄。';
      }
      if (button.id === 'backup-list') {
        const result = await request('backups');
        const container = find('files');
        container.replaceChildren();
        for (const item of result.backups) {
          const link = document.createElement('button');
          link.type = 'button';
          link.className = 'quiet';
          link.dataset.backupName = item.name;
          link.textContent = new Date(item.createdAt).toLocaleString('zh-TW', { hour12: false }) +
            ' · ' + ({ manual: '手動', daily: '每日', before: '還原前' }[item.name.split('-')[1]] || '備份') +
            ' · 下載';
          container.append(link);
        }
        find('status').textContent = result.error || (result.backups.length ? '選擇備份即可下載。' : '尚未建立備份。');
      }
      if (button.id === 'backup-cancel') {
        documentToRestore = preview = undefined;
        find('file').value = '';
        find('preview').textContent = '';
        find('cancel').hidden = true;
        find('status').textContent = '已取消預覽。';
      }
      if (button.id === 'backup-restore' && preview) {
        if (!confirm('確定以預覽中的備份取代目前全部筆記、日常與健康資料？系統會先保留現況備份。')) return;
        find('status').textContent = '正在備份現況並還原…';
        const result = await request('backup-restore', { document: documentToRestore, revision: preview.revision, confirm: 'RESTORE' });
        documentToRestore = preview = undefined;
        await restored();
        if (find('status')) find('status').textContent = '還原完成。現況備份為 ' + result.safetyBackup;
      }
    });
  });
  return { editing: () => Boolean(busy || documentToRestore || completePreview), updateStatus };
}
