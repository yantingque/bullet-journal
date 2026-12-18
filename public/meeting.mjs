import { applyGlossary } from './glossary.mjs';
import { wireTranscriptCorrections } from './transcript-corrections.mjs';
import { meetingKinds } from './model.mjs';
import { protectDraft } from './drafts.mjs';
import { jobDescription } from './tasks.mjs';
import { wireTranscriptPlayer } from './transcript-player.mjs';
import { createMeetingActions } from './meeting-actions.mjs';
import {recordingStore,resumableAudio} from './recording-store.mjs';

function waitForMedia(player, event, signal, action) {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const timeout = setTimeout(stop, 12000);
    function stop() {
      finish(false);
    }
    function loaded() {
      finish(true);
    }
    function finish(ok) {
      clearTimeout(timeout);
      player.removeEventListener(event, loaded);
      player.removeEventListener('error', stop);
      signal.removeEventListener('abort', stop);
      resolve(ok);
    }
    signal.addEventListener('abort', stop, { once: true });
    player.addEventListener(event, loaded, { once: true });
    player.addEventListener('error', stop, { once: true });
    try {
      action?.();
    } catch {
      stop();
    }
  });
}

function isWebm(file, filename = file.name ?? '') {
  return /\.webm$/i.test(filename) || /^(audio|video)\/webm\b/i.test(file.type);
}

async function prepareWebmPlayback(player, signal) {
  if (player.readyState === 0 && !await waitForMedia(player, 'loadedmetadata', signal)) return;
  if (signal.aborted || Number.isFinite(player.duration)) return;

  const position = player.currentTime;
  // Live WebM lacks a duration header. Reaching EOF resolves the real player's timeline.
  await waitForMedia(player, 'seeked', signal, () => { player.currentTime = Number.MAX_SAFE_INTEGER; });
  if (!signal.aborted && (player.seeking || player.currentTime !== position)) {
    await waitForMedia(player, 'seeked', signal, () => { player.currentTime = position; });
  }
}

const audioLimit = 100 * 1024 * 1024;
const recordingLimit = 90 * 60 * 1000;

export function createMeetingEditor({ request, uuid, today, refresh, projects, tasks, numericFields, applyNumericFields, tasksCreated, openTask, glossary, rememberTerm, glossaryUpdated }) {
  const dialog = document.querySelector('#meeting-editor');
  const form = dialog.querySelector('form');
  const fields = form.elements;
  const find = name => dialog.querySelector('#meeting-' + name);
  const screen = find('screen');
  const mic = find('mic');
  const mix = find('mix');
  const stop = find('stop');
  const elapsed = find('elapsed');
  const file = find('file');
  const player = find('player');
  const playbackStatus = find('playback-status');
  const download = find('download');
  const transcribe = find('transcribe');
  const saveAudio = find('save-audio');
  const cancelTranscribe = find('cancel-transcribe');
  const transcriptionStatus = find('transcription-status');
  const transcriptionProgress = find('transcription-progress');
  const deviceSelect = find('device');
  const summarize = find('summarize');
  const remove = find('delete');
  const status = find('status');
  find('recording').insertAdjacentHTML('afterend','<section class="panel spaced" id="meeting-recovery"><h3>錄音保護</h3><p class="muted">錄製時每秒保存片段；瀏覽器關閉後可找回已成功保存的部分。手機鎖屏仍可能停止收音。</p><button type="button" class="quiet" id="meeting-recover-list">查看可恢復錄音</button><div id="meeting-recoveries"></div></section>');
  let localRecordingId='';
  async function renderRecoveries(){const rows=await recordingStore.list(),refs=Object.keys(localStorage).filter(k=>k.startsWith('journal-recording:')).map(k=>{try{return {...JSON.parse(localStorage.getItem(k)),key:k};}catch{return null;}}).filter(Boolean);const box=find('recoveries');box.replaceChildren();for(const r of [...rows,...refs]){const wrap=document.createElement('div');wrap.className='toolbar';const b=document.createElement('button');b.type='button';b.className='quiet';b.textContent=`恢復 ${r.title||'未命名錄音'} · ${((r.bytes||0)/1024**2).toFixed(1)} MB`;b.onclick=async()=>{if(busy||capture)return;if((blob||fields.audioId.value)&&!confirm('用恢復的片段取代目前播放音檔？'))return;try{if(r.savedId){setAudio(null,r.title,false,r.savedId,r.mime);}else{const audio=await recordingStore.blob(r.id,r.mime);if(!audio.size)throw Error('尚無已保存片段。');setAudio(audio,'恢復錄音.webm',true);localRecordingId=r.id;pendingAudioId=r.id;}status.textContent='已恢復已保存的片段，請播放核對；中斷後缺少的聲音無法補回。';}catch(e){status.textContent=e.message;}};const del=document.createElement('button');del.type='button';del.className='quiet';del.textContent='移除裝置副本';del.onclick=async()=>{if(confirm('移除這份裝置錄音副本？服務端已保存錄音不受影響。')){if(r.key)localStorage.removeItem(r.key);else await recordingStore.remove(r.id);await renderRecoveries();}};wrap.append(b,del);box.append(wrap);}if(!rows.length&&!refs.length)box.textContent='沒有待恢復錄音。';const space=await recordingStore.estimate();if(space){const p=document.createElement('p');p.className='muted';p.textContent=`裝置可用網站空間約 ${(space.free/1024**2).toFixed(0)} MB`;box.append(p);}}
  find('recover-list').onclick=()=>void renderRecoveries().catch(e=>status.textContent=e.message);
  function renderLinkedTasks() {
    const linked = tasks().filter(task => task.sourceMeetingId === item?.id);
    const list = find('linked-task-list');
    list.replaceChildren();
    find('linked-tasks').hidden = !linked.length;
    for (const task of linked) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'quiet';
      button.textContent = (task.status === 'done' ? '✓ ' : '• ') + task.title;
      button.onclick = () => {
        cancel();
        if (!dialog.open) openTask(task.id);
      };
      list.append(button);
    }
  }
  const openTaskPreview = createMeetingActions({
    request, uuid, projects, tasks, numericFields, applyNumericFields,
    committed: async result => {
      item = result.meeting;
      for (const name of savedFields) fields[name].value = item[name] ?? '';
      meetingDraft.clear();
      meetingDraft.begin(item.id, { restore: false });
      tasksCreated(result);
      renderLinkedTasks();
      status.textContent = `已新增 ${result.count} 項任務。${result.skipped ? '另有 ' + result.skipped + ' 項已新增，已略過。' : ''}`;
      await refresh();
    }
  });
  const savedFields = ['title', 'date', 'notes', 'transcript', 'meetingKind', 'audioId'];
  for (const [id, kind] of Object.entries(meetingKinds)) {
    fields.meetingKind.add(new Option(kind.label, id));
  }
  function updateSummaryHint() {
    fields.notes.placeholder = meetingKinds[fields.meetingKind.value].sections;
  }
  fields.meetingKind.addEventListener('change', updateSummaryHint);
  const template=document.createElement('button');template.type='button';template.className='quiet';template.textContent='套用此類別的紀錄範本';fields.meetingKind.closest('label').insertAdjacentElement('afterend',template);template.onclick=()=>{if(busy||capture)return;if(fields.notes.value.trim()&&!confirm('套用範本會取代目前摘要，確認繼續？'))return;const definitions={class:[['課程重點','主題、關鍵觀念：'],['範例與觀念','範例、術語與疑問：'],['作業與期限','作業內容、繳交期限：'],['待複習','需要複習與查證的內容：']],meeting:[['摘要','討論主題與背景：'],['決議','已確認的決定：'],['待辦','- [ ] 待辦事項（負責人／期限）：'],['待確認','尚未確認的問題：']],work:[['已完成','本次成果與交付：'],['進行中','目前進度：'],['阻礙','問題與需要的協助：'],['下一步','- [ ] 接下來的工作（期限）：']]};fields.notes.value=definitions[fields.meetingKind.value].map(([h,t])=>'## '+h+'\n'+t).join('\n\n');renderOverview();meetingDraft.persist();};
  function renderOverview() {
    const overview = find('overview');
    const content = find('overview-content');
    const notes = fields.notes.value.trim();
    overview.hidden = !notes;
    content.replaceChildren();
    if (!notes) return;
    for (const part of notes.split(/(?=^#{1,6}\s+)/m)) {
      const heading = part.match(/^#{1,6}\s+([^\n]+)/);
      if (heading) {
        const title = document.createElement('h3');
        title.textContent = heading[1];
        content.append(title);
      }
      const body = document.createElement('p');
      body.textContent = part.slice(heading?.[0].length || 0).trim().replace(/\*\*([^*]+)\*\*/g, '$1');
      if (body.textContent) content.append(body);
    }
  }
  fields.notes.addEventListener('input', renderOverview);
  let item;
  let opening = false;
  let busy = false;
  let capture;
  let transcription;
  let blob;
  let audioUrl;
  let playbackPreparation;
  let recorded = false;
  let currentJob;
  let currentJobKind;
  let pollingJob = false;
  let pendingAudioId;
  const transcriptPlayer = wireTranscriptPlayer({
    field: fields.transcript, player, container: find('transcript-segments'),
    status: find('transcript-playback-status'),
    pause: find('transcript-pause'),
    canPlay: () => Boolean(player.getAttribute('src')) && !playbackPreparation
  });
  const meetingDraft = protectDraft({
    form, dialog, namespace: 'meeting', status: find('draft-status'),
    read: () => ({ ...item, ...Object.fromEntries(savedFields.map(name => [name, fields[name].value])), transcriptBaseline: corrections.baseline() }),
    apply: saved => {
      item = saved;
      for (const name of savedFields) fields[name].value = saved[name] ?? '';
      corrections.reset(saved.transcriptBaseline ?? corrections.baseline());
      updateSummaryHint();
      renderOverview();
      transcriptPlayer.render();
    }
  });
  const corrections = wireTranscriptCorrections({ field: fields.transcript, container: find('corrections'), request, updated: glossaryUpdated });
  const hasMic = Boolean(window.MediaRecorder && window.AudioContext && navigator.mediaDevices?.getUserMedia);
  const hasScreen = Boolean(window.MediaRecorder && window.AudioContext && navigator.mediaDevices?.getDisplayMedia);
  screen.hidden = find('mix-label').hidden = !hasScreen;
  mic.hidden = !hasMic;
  if (!hasScreen) find('capture-help').textContent = hasMic
    ? '錄音前請告知與會者。線上會議音訊請用電腦瀏覽器錄製。'
    : '這個瀏覽器無法直接錄音。你仍可匯入錄音或貼上逐字稿。';

  function refreshControls() {
    const recording = Boolean(capture);
    corrections.setDisabled(busy || recording);
    for (const control of [screen, mic, mix, file, summarize, transcribe, saveAudio, remove, find('convert-tasks'), find('remember-term'), find('apply-glossary'), deviceSelect, fields.meetingKind, fields.title, fields.date,
      fields.transcript, fields.notes, form.querySelector('[type=submit]'), find('close')]) {
      control.disabled = busy || recording;
    }
    summarize.disabled ||= !fields.transcript.value.trim();
    transcribe.disabled ||= !blob && !fields.audioId.value;
    transcribe.disabled ||= Boolean(currentJob && currentJobKind === 'transcribe');
    summarize.disabled ||= Boolean(currentJob && currentJobKind === 'summarize');
    saveAudio.disabled ||= !blob || Boolean(fields.audioId.value);
    stop.hidden = elapsed.hidden = !capture?.recorder;
    stop.disabled = capture?.recorder?.state === 'inactive';
  }

  function showPlaybackStatus() {
    if (playbackPreparation) {
      playbackStatus.hidden = false;
      playbackStatus.textContent = '正在準備錄音時間軸…';
    } else if ((blob || fields.audioId.value) && Number.isFinite(player.duration) && player.duration > 0) {
      const seconds = Math.round(player.duration);
      const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(unit => String(unit).padStart(2, '0')).join(':');
      playbackStatus.hidden = false;
      playbackStatus.textContent = '錄音總長度 ' + time;
    } else {
      playbackStatus.hidden = true;
    }
  }
  player.addEventListener('durationchange', showPlaybackStatus);

  function setAudio(audio, name = '', localRecording = false, savedId = '', savedMime = '') {
    playbackPreparation?.abort();
    playbackPreparation = undefined;
    transcriptionStatus.textContent = '';
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    player.removeAttribute('src');
    download.removeAttribute('href');
    player.load();
    player.controls = true;
    blob = audio;
    fields.audioId.value = savedId;
    pendingAudioId = savedId || uuid();
    recorded = localRecording;
    audioUrl = audio ? URL.createObjectURL(audio) : '';
    if (audio) {
      player.src = download.href = audioUrl;
      download.download = name || ('會議錄音-' + fields.date.value + (audio.type.includes('mp4') ? '.m4a' : '.webm'));
    }
    if (savedId) {
      player.src = '/api/audio?id=' + encodeURIComponent(savedId);
      download.href = player.src + '&download=1';
      download.download = name || '會議錄音';
    }
    if ((audio || savedId) && isWebm(audio || { type: savedMime }, name)) {
      const preparing = new AbortController();
      playbackPreparation = preparing;
      player.controls = false;
      void prepareWebmPlayback(player, preparing.signal).then(() => {
        if (preparing.signal.aborted) return;
        playbackPreparation = undefined;
        player.controls = true;
        showPlaybackStatus();
        transcriptPlayer.refresh();
      });
    }
    showPlaybackStatus();
    find('audio').hidden = !audio && !savedId;
    refreshControls();
    transcriptPlayer.refresh();
  }

  function release(session) {
    clearInterval(session.timer);
    for (const stream of session.streams) for (const track of stream.getTracks()) track.stop();
    void session.context?.close().catch(() => {});
    capture = undefined;
    refreshControls();
  }

  function finish(session, message = '') {
    if (capture !== session || session.recorder?.state !== 'recording') return;
    session.message = message;
    session.recorder.stop();
    refreshControls();
  }

  async function startCapture(source) {
    if (busy || capture) return;
    if (recorded && !confirm('開始新的錄音會取代目前的音檔。確定繼續？')) return;
    const session = { streams: [], chunks: [], bytes: 0, id:uuid(),persist:Promise.resolve(),seq:0 };
    capture = session;
    refreshControls();
    status.textContent = '等待瀏覽器的音訊授權…';
    try {
      const context = session.context = new AudioContext();
      const resumed = context.resume().then(() => true, () => false);
      // The display picker must be called directly from the button gesture.
      if (source === 'screen') {
        const display = await navigator.mediaDevices.getDisplayMedia({
          video: true, audio: { suppressLocalAudioPlayback: false },
          selfBrowserSurface: 'exclude', systemAudio: 'include'
        });
        session.streams.push(display);
        if (!display.getAudioTracks().some(track => track.readyState === 'live')) {
          throw new Error('選取的來源沒有音訊。請選會議分頁並勾選分享音訊。');
        }
      }
      if (source === 'mic' || mix.checked) {
        const microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
        session.streams.push(microphone);
      }
      if (!await resumed) throw new Error('無法開啟瀏覽器的音訊處理。請再試一次。');
      const destination = context.createMediaStreamDestination();
      const sources = session.streams.flatMap(stream => stream.getAudioTracks()).filter(track => track.readyState === 'live');
      if (!sources.length || session.streams.some(stream => !stream.getAudioTracks().some(track => track.readyState === 'live'))) {
        throw new Error('音訊分享已結束，請重新開始錄音。');
      }
      for (const track of sources) {
        context.createMediaStreamSource(new MediaStream([track])).connect(destination);
      }
      const recorder = session.recorder = new MediaRecorder(destination.stream, { audioBitsPerSecond: 48000 });
      await recordingStore.start({id:session.id,title:fields.title.value||'未命名錄音',meetingId:item.id,mime:recorder.mimeType,date:fields.date.value});
      localRecordingId=session.id;
      recorder.ondataavailable = ({ data }) => {
        if (!data.size) return;
        session.chunks.push(data);
        session.bytes += data.size;
        const seq=session.seq++;session.persist=session.persist.then(()=>recordingStore.append(session.id,seq,data)).catch(error=>{session.message='裝置空間不足或錄音保存失敗，請先下載目前片段。';finish(session,session.message);});
        if (session.bytes >= audioLimit * .95) finish(session, '已接近轉錄容量上限，錄音已停止。');
      };
      recorder.onerror = () => { session.message = '錄音意外中斷，請先檢查已錄片段。'; };
      recorder.onstop = async () => {
        if (capture !== session) return;
        await session.persist;
        const audio = new Blob(session.chunks, { type: recorder.mimeType });
        release(session);
        if (audio.size) {
          setAudio(audio, '', true);
          pendingAudioId=session.id;
          file.value = '';
        }
        status.textContent = session.message || (audio.size ? '錄音已完成，可以播放、下載或轉成逐字稿。' : '沒有錄到音訊。');
      };
      for (const track of session.streams.flatMap(stream => stream.getTracks())) {
        track.addEventListener('ended', () => finish(session, '音訊來源已停止，已保留錄到的片段。'), { once: true });
      }
      recorder.start(1000);
      const start = Date.now();
      elapsed.textContent = '00:00';
      session.timer = setInterval(() => {
        const duration = Date.now() - start;
        const seconds = Math.floor(duration / 1000);
        elapsed.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')+' · '+(session.bytes/1024**2).toFixed(1)+' MB';
        if (duration >= recordingLimit) finish(session, '已錄滿 90 分鐘。可先下載此段，再開始下一段。');
      }, 1000);
      status.textContent = source === 'screen' ? '正在錄製分享音訊' + (mix.checked ? '與麥克風。' : '。') : '正在錄製麥克風。';
      refreshControls();
    } catch (error) {
      release(session);
      status.textContent = error.name === 'NotAllowedError'
        ? '未取得錄音權限。請重新授權；若只需對方的聲音，可取消勾選麥克風。' : error.message;
    }
  }

  screen.onclick = () => startCapture('screen');
  mic.onclick = () => startCapture('mic');
  stop.onclick = () => { if (capture) finish(capture); };
  addEventListener('journal-auth-lost',()=>{if(capture)finish(capture,'裝置需要重新配對；已錄片段保存在此裝置。');});
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    if (selected.size > audioLimit || !selected.size) {
      status.textContent = '請選擇有內容且不超過 100 MB 的錄音。';
      file.value = '';
      return;
    }
    if (recorded && !confirm('匯入音檔會取代目前的錄音。確定繼續？')) {
      file.value = '';
      return;
    }
    setAudio(selected, selected.name);
    localRecordingId=pendingAudioId;
    busy=true;refreshControls();
    try{await recordingStore.start({id:localRecordingId,title:selected.name,meetingId:item.id,mime:selected.type||'application/octet-stream',date:fields.date.value});await recordingStore.append(localRecordingId,0,selected);status.textContent='錄音已載入，已保存在這台裝置，可分段續傳。';}
    catch{status.textContent='錄音已載入，但裝置無法保存副本；請先保存到服務電腦或下載。';}
    finally{busy=false;refreshControls();}
  };

  async function withBusy(operation) {
    if (busy || capture) return;
    busy = true;
    refreshControls();
    try {
      await operation();
    } catch (error) {
      status.textContent = error.message || '操作暫時無法完成。';
      if (error.status === 409) find('save-copy').hidden = false;
    } finally {
      busy = false;
      refreshControls();
    }
  }

  async function ensureAudio() {
    if (fields.audioId.value) return fields.audioId.value;
    if (!blob) return '';
    transcriptionStatus.textContent = '正在保存錄音到服務電腦…';
    const name = blob.name || download.download || '會議錄音.webm';
    const audio = await resumableAudio(blob,pendingAudioId,name,text=>transcriptionStatus.textContent=text);
    transcription = undefined;
    fields.audioId.value = audio.id;
    recorded = false;
    meetingDraft.persist();
    if(localRecordingId){await recordingStore.remove(localRecordingId).catch(()=>{});localRecordingId='';}
    download.href = '/api/audio?id=' + encodeURIComponent(audio.id) + '&download=1';
    transcriptionStatus.textContent = '音檔已保存到服務電腦。';
    return audio.id;
  }
  function recordSnapshot() {
    return { id: item.id, version: item.version,
      ...Object.fromEntries(savedFields.map(name => [name, fields[name].value])) };
  }
  let lastProgressJob = null, progressAvailable = false;
  async function showJob() {
    if (!currentJob || pollingJob || !dialog.open) return;
    pollingJob = true;
    const id = currentJob;
    try {
      const job = await request('ai-job?id=' + encodeURIComponent(id) + '&metadata=1');
      if (id !== currentJob || !dialog.open) return;
      lastProgressJob = job; progressAvailable = true;
      find('job-status').textContent = jobDescription(job) + (job.error ? ' · ' + job.error : '');
      find('job-result').hidden = job.status !== 'completed';
      cancelTranscribe.hidden = !['queued', 'running'].includes(job.status);
      transcriptionProgress.hidden = !['queued', 'running'].includes(job.status);
      if (job.percent == null) transcriptionProgress.removeAttribute('value');
      else transcriptionProgress.value = job.percent;
      if (['completed', 'failed', 'cancelled'].includes(job.status)) currentJob = undefined;
      find('job-result').dataset.jobId = id;
      refreshControls();
    } catch (error) {
      progressAvailable = false;
      find('job-status').textContent = '暫時無法取得進度。任務會在服務電腦繼續處理，可到 AI 任務中心查看。';
    } finally { pollingJob = false; }
  }
  setInterval(() => void showJob(), 2500);
  setInterval(() => { if (dialog.open && currentJob && lastProgressJob?.id === currentJob && progressAvailable) find('job-status').textContent = jobDescription(lastProgressJob) + (lastProgressJob.error ? ' · ' + lastProgressJob.error : ''); }, 1000);
  async function enqueue(kind) {
    if (!fields.title.value.trim() || !form.reportValidity()) throw new Error('請先填寫紀錄名稱和有效日期。');
    if (kind === 'transcribe') await ensureAudio();
    const job = await request('ai-job', { id: uuid(), kind, device: deviceSelect.value, record: recordSnapshot() });
    currentJob = job.id;
    currentJobKind = kind;
    find('job-result').hidden = true;
    find('job-status').textContent = '任務已送出，可離開 App，稍後從 AI 任務中心取回結果。';
    await showJob();
  }
  saveAudio.onclick = () => withBusy(ensureAudio);
  find('convert-tasks').onclick = () => withBusy(async () => {
    if (!fields.title.value.trim() || !form.reportValidity()) throw new Error('請先填寫紀錄名稱與日期。');
    await ensureAudio();
    openTaskPreview(recordSnapshot());
  });
  cancelTranscribe.onclick = async () => {
    if (transcription) { transcription.abort(); return; }
    if (!currentJob) return;
    try { await request('ai-job-action', { id: currentJob, action: 'cancel' }); await showJob(); }
    catch (error) { find('job-status').textContent = error.message; }
  };
  transcribe.onclick = () => withBusy(async () => {
    if (!blob && !fields.audioId.value) return;
    await enqueue('transcribe');
  });
  summarize.onclick = () => withBusy(async () => {
    if (!fields.transcript.value.trim()) return;
    await enqueue('summarize');
  });
  find('job-result').onclick = () => withBusy(async () => {
    const job = await request('ai-job?id=' + encodeURIComponent(find('job-result').dataset.jobId));
    if (!job.result?.text) throw new Error('結果尚未完成。');
    const target = job.kind === 'transcribe' ? fields.transcript : fields.notes;
    if (target.value.trim() && !confirm('要用任務結果取代目前欄位的內容嗎？原始任務結果仍會保留。')) return;
    target.value = job.result.text;
    if (job.kind === 'transcribe') corrections.reset(job.result.text);
    renderOverview();
    transcriptPlayer.render();
    meetingDraft.persist();
    status.textContent = '已帶入結果，請核對後儲存。';
  });
  find('open-tasks').onclick = event => {
    cancel();
    if (dialog.open) event.preventDefault();
  };

  fields.transcript.addEventListener('input', refreshControls);
  find('remember-term').onclick = () => {
    const field = fields.transcript;
    const original = field.value, start = field.selectionStart, end = field.selectionEnd;
    const heard = original.slice(start, end).trim();
    if (!heard || end - start > 80 || /[\r\n]/.test(heard)) {
      status.textContent = '請先選取逐字稿中要校正的詞彙（80 字內），再按記住詞彙校正。'; return;
    }
    void rememberTerm({ heard, onSaved: term => {
      if (field.value !== original || !dialog.open) { status.textContent = '詞彙已儲存，原文已變動，請重新選取後校正。'; return; }
      field.setRangeText(original.slice(start, end).replace(heard, term.correct), start, end, 'select');
      transcriptPlayer.render(); meetingDraft.persist(); refreshControls();
      corrections.refresh();
      status.textContent = '已校正選取的詞彙並保存到共用詞彙表，請儲存紀錄。';
    } });
  };
  find('apply-glossary').onclick = () => {
    const text = applyGlossary(fields.transcript.value, glossary());
    if (text === fields.transcript.value) { status.textContent = '沒有符合共用詞彙表的內容。'; return; }
    if (!confirm('要將共用詞彙套用到目前逐字稿嗎？請核對後再儲存。')) return;
    fields.transcript.value = text; transcriptPlayer.render(); meetingDraft.persist(); refreshControls();
    corrections.refresh();
    status.textContent = '已套用共用詞彙，請核對後儲存。';
  };
  function changed() {
    return savedFields.some(name => fields[name].value !== item[name]);
  }

  function cancel(event) {
    if (busy || capture || ((recorded || changed()) && !confirm('文字草稿會保留，尚未保存的錄音會從視窗清除。確定離開？'))) {
      event?.preventDefault();
      return;
    }
    if (!event) dialog.close();
  }

  find('close').onclick = () => cancel();
  dialog.addEventListener('cancel', cancel);
  dialog.addEventListener('close', () => setAudio());
  window.addEventListener('beforeunload', event => {
    if (!dialog.open || !(capture || busy || recorded || changed())) return;
    event.preventDefault();
    event.returnValue = '';
  });

  form.onsubmit = event => {
    event.preventDefault();
    void withBusy(async () => {
      if (!fields.title.value.trim()) {
        status.textContent = '請填寫會議名稱。';
        return;
      }
      if (!await corrections.beforeSave()) return;
      await ensureAudio();
      const values = Object.fromEntries(savedFields.map(name => [name, fields[name].value]));
      await request('meeting', { id: item.id, version: item.version, ...values });
      meetingDraft.clear();
      dialog.close();
      await refresh();
    });
  };
  find('save-copy').onclick = () => {
    item = { ...item, id: uuid(), version: 0 };
    form.requestSubmit();
  };
  remove.onclick = () => withBusy(async () => {
    if (!confirm('將這筆會議紀錄移到垃圾桶？')) return;
    await request('trash', { id: item.id, version: item.version, category: 'item', deleted: true });
    meetingDraft.clear();
    dialog.close();
    await refresh();
  });

  return async (id, meetingKind = 'meeting', job = null) => {
    if (opening || dialog.open) return;
    opening = true;
    try {
      item = job ? { ...job.input.record } : id ? await request('meeting?id=' + encodeURIComponent(id)) :
        { id: uuid(), version: 0, title: '', date: today(), transcript: '', notes: '', meetingKind, audioId: '' };
      item.meetingKind ??= 'meeting';
      item.audioId ??= '';
      for (const name of savedFields) fields[name].value = item[name] ?? '';
      corrections.reset(item.transcript);
      updateSummaryHint();
      renderOverview();
      transcriptPlayer.render();
      deviceSelect.value = 'auto';
      remove.hidden = !item.version;
      file.value = '';
      status.textContent = '';
      currentJob = undefined;
      find('job-status').textContent = '';
      find('job-result').hidden = true;
      cancelTranscribe.hidden = transcriptionProgress.hidden = true;
      setAudio(null, '', false, item.audioId);
      localRecordingId='';
      find('save-copy').hidden = true;
      meetingDraft.begin(item.version ? item.id : 'new');
      if (job?.result?.text) {
        fields[job.kind === 'transcribe' ? 'transcript' : 'notes'].value = job.result.text;
        if (job.kind === 'transcribe') corrections.reset(job.result.text);
        renderOverview();
        transcriptPlayer.render();
        meetingDraft.persist();
        status.textContent = '已帶入任務結果，請核對後儲存。';
      }
      // A recovered local draft may reference a different saved recording.
      if (fields.audioId.value) {
        try {
          const audio = await request('audio-info?id=' + encodeURIComponent(fields.audioId.value));
          setAudio(null, audio.name, false, audio.id, audio.mime);
        } catch {
          setAudio(null);
          transcriptionStatus.textContent = '原本的音檔無法讀取，可重新匯入。';
        }
      }
      dialog.showModal();
      void renderRecoveries().catch(()=>{});
      renderLinkedTasks();
      fields.title.focus();
    } finally {
      opening = false;
    }
  };
}
