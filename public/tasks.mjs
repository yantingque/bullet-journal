import { jobState } from './diagnostics-model.mjs';
import { runtimePanel } from './status.mjs';
export function jobDescription(job) {
  const s=jobState(job);
  return [s.status,s.stage,'裝置：'+s.device,s.elapsed,s.progress,s.units,job.model,job.detail,s.stale?'超過 30 秒未收到新的進度，仍在等待服務回報':''].filter(Boolean).join(' · ');
}
export function wireTaskCenter({ request, openResult }) {
  const view = document.getElementById('view');
  let loading = false;
  let operation = false;
  let lastJobs = [];
  let failure = '';
  let actionFailure = '';
  let selected;
  let checked = '';
  const dialog = document.getElementById('task-result');
  async function load() {
    if (loading || location.hash !== '#tasks') return;
    loading = true;
    try { lastJobs = await request('ai-jobs'); failure = ''; checked = new Date().toISOString(); }
    catch (error) { failure = error.message; }
    finally { loading = false; render(); }
  }
  function render() {
    const container = view.querySelector('#task-list');
    if (!container) return;
    const focused=document.activeElement?.closest('[data-job-action]');
    const focusKey=focused?{id:focused.dataset.jobId,action:focused.dataset.jobAction}:null;
    container.innerHTML=runtimePanel();
    const refresh=document.createElement('button');refresh.type='button';refresh.className='quiet';refresh.textContent='更新任務';refresh.onclick=()=>void load();container.append(refresh);
    const message = document.createElement('p');
    message.className = 'muted';
    message.textContent = failure ? '無法更新狀態：'+failure+'。以下保留上次資料（'+(checked?new Date(checked).toLocaleTimeString('zh-TW',{hour12:false}):'尚未取得')+'）。' : (lastJobs.length ? '每 2.5 秒更新任務，耗時每秒更新。服務電腦需保持運作；模型未回報的百分比與裝置不作推測。' : '尚未建立任務，可從會議紀錄上傳音檔或整理逐字稿。');
    container.append(message);
    if(actionFailure){const problem=document.createElement('p');problem.className='status-error';problem.setAttribute('role','status');problem.textContent='操作失敗：'+actionFailure;container.append(problem);}
    for (const job of lastJobs) {
      const section = document.createElement('section');
      section.className = 'panel spaced task-card';
      section.dataset.jobId=job.id;
      const title = document.createElement('h2');
      title.textContent = (job.kind === 'transcribe' ? '轉錄 · ' : '摘要 · ') + job.title;
      const description = document.createElement('p');
      description.textContent = [job.detail,jobState(job).units,jobState(job).stale?'超過 30 秒未收到新的進度，仍在等待服務回報':''].filter(Boolean).join(' · ');
      const progress = document.createElement('progress');
      progress.max = 100;
      if (job.percent != null) progress.value = job.percent;
      progress.setAttribute('aria-label', title.textContent + '進度');
      section.append(title, description);
      description.dataset.jobDescription=job.id;
      const facts=document.createElement('dl');facts.className='diagnostic-grid';
      const s=jobState(job);
      for(const [label,value,key] of [['狀態',s.status,'status'],['處理階段',s.stage,'stage'],['裝置設定',({auto:'自動',cpu:'指定 CPU',cuda:'指定 GPU'})[job.requestedDevice]||'自動','requested'],['執行裝置',s.device,'device'],['耗時',s.elapsed,'elapsed'],['進度',s.progress,'progress'],['模型',job.model||'尚未回報','model'],['最近回報',job.updated?new Date(job.updated).toLocaleTimeString('zh-TW',{hour12:false}):'尚無紀錄','updated']]){
        const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;if(key==='elapsed')dd.dataset.jobElapsed=job.id;row.append(dt,dd);facts.append(row);
      }
      section.append(facts);
      if (['running', 'queued'].includes(job.status)) section.append(progress);
      if (job.error) {
        const error = document.createElement('p');
        error.className='status-error';error.textContent = '原因：'+job.error;
        section.append(error);
      }
      const toolbar = document.createElement('div');
      toolbar.className = 'toolbar';
      const actions = job.status === 'completed' ? [['result', '預覽結果']] :
        ['failed', 'cancelled'].includes(job.status) ? [['retry', '重試']] : [['cancel', '取消任務']];
      actions.push(['source', '開啟原始紀錄']);
      for (const [action, label] of actions) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'quiet'; button.textContent = label;
        button.dataset.jobId=job.id;button.dataset.jobAction=action;
        button.disabled = operation;
        button.onclick = async () => {
          if (operation) return;
          operation = true;
          render();
          try {
            if (action === 'source') {
              const source = await request('ai-job?id=' + encodeURIComponent(job.id));
              await openResult({ ...source, result: null });
            } else if (action === 'result') {
              selected = await request('ai-job?id=' + encodeURIComponent(job.id));
              document.getElementById('task-result-title').textContent = title.textContent;
              document.getElementById('task-result-text').value = selected.result.text;
              document.getElementById('task-result-original').hidden = !selected.result.originalText;
              document.getElementById('task-result-original-text').value = selected.result.originalText || '';
              dialog.showModal();
            } else await request('ai-job-action', { id: job.id, action });
            actionFailure = '';
          } catch (error) { actionFailure = error.message; }
          finally { operation = false; await load(); }
        };
        toolbar.append(button);
      }
      if (job.audio) {
        const link = document.createElement('a');
        link.className = 'quiet'; link.textContent = '下載錄音';
        link.href = '/api/audio?id=' + encodeURIComponent(job.audio.id) + '&download=1';
        link.download = job.audio.name;
        toolbar.append(link);
      }
      section.append(toolbar);
      container.append(section);
    }
    if(focusKey)container.querySelector(`[data-job-id="${focusKey.id}"][data-job-action="${focusKey.action}"]`)?.focus({preventScroll:true});
    dispatchEvent(new Event('journal-status-render'));
  }
  document.getElementById('task-result-close').onclick = () => dialog.close();
  document.getElementById('task-result-apply').onclick = async () => {
    dialog.close();
    try { await openResult(selected); }
    catch (error) { actionFailure = error.message; render(); }
  };
  setInterval(() => void load(), 2500);
  setInterval(()=>{for(const job of lastJobs){const s=jobState(job),el=view.querySelector(`[data-job-elapsed="${job.id}"]`);if(el)el.textContent=s.elapsed;const description=view.querySelector(`[data-job-description="${job.id}"]`);if(description)description.textContent=[job.detail,s.units,s.stale?'超過 30 秒未收到新的進度，仍在等待服務回報':''].filter(Boolean).join(' · ');}},1000);
  window.addEventListener('hashchange', () => void load());
  return { load };
}
