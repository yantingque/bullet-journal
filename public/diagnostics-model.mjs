export function elapsedSeconds(start, end, now = Date.now()) {
  const from = Date.parse(start), to = end ? Date.parse(end) : now;
  return Number.isFinite(from) && Number.isFinite(to) ? Math.max(0, Math.floor((to - from) / 1000)) : 0;
}
export function durationText(seconds) {
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)} 時 ${Math.floor(seconds % 3600 / 60)} 分 ${seconds % 60} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
export function deviceText(device) {
  return ({cpu:'CPU',CPU:'CPU',cuda:'GPU',gpu:'GPU',GPU:'GPU','GPU + CPU':'GPU + CPU'})[device] || '尚未回報';
}
export function modelAllocation(model) {
  if (!model || !Number.isFinite(model.size) || model.size <= 0 || !Number.isFinite(model.size_vram) || model.size_vram < 0) return 'unknown';
  return model.size_vram === 0 ? 'cpu' : model.size_vram >= model.size ? 'gpu' : 'GPU + CPU';
}
export function jobState(job, now = Date.now()) {
  const statuses = {queued:'排隊中',running:'處理中',completed:'已完成',failed:'失敗',cancelled:'已取消'};
  const stages = {queued:'等待處理',starting:'準備處理',reading:'讀取音檔',loading:'載入模型',transcribing:'辨識語音',fallback:'GPU 切換至 CPU',summarizing:'整理摘要',completed:'處理完成'};
  const terminal = ['completed','failed','cancelled'].includes(job.status);
  const seconds = elapsedSeconds(job.started || job.queuedAt || job.created, terminal ? job.finished : '', now);
  const value = job.status === 'completed' ? 100 : Number.isFinite(job.percent) ? Math.max(0,Math.min(99,job.percent)) : null;
  return {status:statuses[job.status] || '未知狀態',stage:stages[job.stage] || job.stage || '等待狀態回報',device:deviceText(job.device),
    elapsed:(job.started?'耗時 ':'等待 ')+durationText(seconds),seconds,
    progress:value == null ? (job.status==='queued'?'尚未開始':'未回報精確百分比') : `${value}%${job.status==='completed'?'':job.kind==='transcribe'?'（音檔辨識位置）':'（階段進度）'}`,
    value,stale:job.status==='running' && elapsedSeconds(job.updated || job.started,'',now)>=30,
    units:Number.isInteger(job.processed)&&Number.isInteger(job.total)?`已完成 ${job.processed} / ${job.total} 段`:'',terminal};
}
export function deliveryState(delivery) {
  if(delivery?.status==='missed')return '服務離線期間錯過，待補看';
  if(delivery?.status==='waiting'&&delivery.error?.includes('勿擾'))return '勿擾時段，結束後發送';
  return ({queued:'等待重試',waiting:'等待設定接收裝置',accepted:'推播服務已接受（未確認裝置顯示）',failed:'發送失敗'})[delivery?.status] || '已建立提醒，尚無發送結果';
}
