import { normalizeEntryProgress, taskProgressText } from './task-progress.mjs';
import { shift } from './model.mjs';

export function spokenNumber(value) {
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const n = {'零':0,'〇':0,'一':1,'二':2,'兩':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'日':0,'天':0};
  if (value === '十') return 10;
  if (value?.includes('十')) { const [a,b] = value.split('十'); return (n[a] || 1) * 10 + (n[b] || 0); }
  return n[value] ?? NaN;
}
const num = '[0-9零〇一二兩三四五六七八九十]+(?:\\.[0-9]+)?';
const unit = '(?:格|箱|頁|件|項|章|節|個|次|份|間|袋|組|步|本|分鐘|小時|公尺|公里|%)';
export function spokenWorkProgress(source, previousProgress) {
  let text = source.normalize('NFKC').trim(), next, progress, warning;
  const resume = text.match(/(?:下次|下回|下次再|接下來)(?:要|就|再)?(?:從|由)(.+?)(?:繼續(?:做|整理)?|接著做|開始)(?=[，,。；;]|$)/u) ||
    text.match(/(?:下次繼續|接續位置|下次從哪裡繼續)(?:是|從|[:：])?\s*(.+?)(?=[，,。；;]|$)/u);
  if (resume) { next = /^(?:從|由)/u.test(resume[1]) ? resume[1].trim() : '從' + resume[1].trim() + '繼續'; text = text.replace(resume[0], ''); }
  const completed = `(?:已(?:經)?(?:完成|整理|收拾|清理|讀完?|看完?|處理|做完?|清潔)?(?:了)?|(?:目前)?(?:整理|收拾|清理|讀|看|處理|做)了|完成(?:了)?|進度(?:改成|改為|是|到|為|[:：])?)`;
  const total = '(?:總共|總量(?:是|為|[:：])?|共(?:有)?|一共|總數(?:是|為)?)';
  const forward = new RegExp(`${completed}\\s*(${num})\\s*(${unit})?\\s*(?:了)?[，,、\\s]*(?:${total}|/)\\s*(${num})\\s*(${unit})?`, 'u');
  const reverse = new RegExp(`${total}\\s*(${num})\\s*(${unit})?[，,、\\s]*${completed}\\s*(${num})\\s*(${unit})?`, 'u');
  const ratio = text.match(forward), reversed = ratio ? null : text.match(reverse);
  if (ratio || reversed) {
    const m = ratio || reversed, done = spokenNumber(m[ratio ? 1 : 3]), count = spokenNumber(m[ratio ? 3 : 1]);
    progress = { done, total: count, unit: (ratio ? m[2] || m[4] : m[4] || m[2]) || '' };
    if (m[2] && m[4] && m[2] !== m[4]) { progress.total = 0; warning = '已完成與總量的單位不同，請確認總量與單位。'; }
    text = text.replace(m[0], '');
    if (/^(?:抽屜|桌面|房間|衣櫃|櫃子|文件|書桌|衣服|物品)$/u.test(text.replace(/[，,\s]/g,'')) && /整理|收拾|清理/u.test(m[0])) text = '整理' + text;
  } else {
    const percent = text.match(new RegExp(`${completed}\\s*(?:百分之\\s*(${num})|(${num})\\s*(?:%|百分比))`, 'u'));
    if (percent) { progress = { done: spokenNumber(percent[1] || percent[2]), total: 100, unit: '%' }; text = text.replace(percent[0], ''); }
    else {
      const partial = text.match(new RegExp(`${completed}\\s*(${num})\\s*(${unit})(?!\\s*(?:總共|共|一共))`, 'u'));
      if (partial) { progress = { done: spokenNumber(partial[1]), total: previousProgress?.total || 0, unit: partial[2] }; text = text.replace(partial[0], ''); }
      else if (previousProgress) {
        const quantity = text.match(new RegExp(`${total}\\s*(${num})\\s*(${unit})?`, 'u'));
        if (quantity) { progress = { ...previousProgress, total: spokenNumber(quantity[1]), unit: quantity[2] || previousProgress.unit }; text = text.replace(quantity[0], ''); }
      }
    }
  }
  return { text: text.replace(/^[，,\s]+|[，,\s]+$/g, ''), progress, next, warning };
}

// Expand only an explicitly spoken work plan; do not invent daily subtasks.
export function expandSpokenWorkPlan(source, { dateFor, stripDates, clockFor = () => '' }) {
  const text = source.normalize('NFKC');
  const duration = text.match(new RegExp(`分\\s*(${num})\\s*天(?:來)?(?:做|完成|整理|處理)?`, 'u'));
  if (!duration) return { text, days: 0 };
  const before = text.slice(0, duration.index).replace(/[，,\s]+$/g, ''), days = spokenNumber(duration[1]);
  // An empty subject cannot become a project; the ordinary preview will ask for details.
  if (!before.trim()) return { text, days: 0 };
  const start = dateFor(before);
  const time = clockFor(before);
  let title = stripDates(before).replace(start ? /^(?:從|由)\s*/u : /^$/u, '').replace(/^(?:(?:幫我|請|我想要?|我要|新增|建立|一個|名為|叫做?|名稱是|專案(?:叫做?|名為)?|開始|[「『"，,:：])\s*)+/u, '').replace(/(?:的)?(?:新)?專案[」』"]?$/u, '').replace(/[「」『』"]/g,'').trim();
  if (!title || title.length > 160) return { text, days: 0 };
  const after = text.slice(duration.index + duration[0].length).replace(/^[，,\s]+/g, '').replace(/[，,]\s*(?=[^，,。\n]{1,30}已(?:整理|完成|讀|做))/gu, '\n');
  return { text: `${[start,time].filter(Boolean).join(' ')} 建立一個名為「${title}」的新專案\n${after}`, days, start };
}

export function applyWorkPlanDates(rows) {
  for (const parent of rows.filter(r => r.kind === 'item' && r.data.type === 'P' && r.planDays)) {
    const days = Number(parent.planDays), start = parent.data.date;
    if (!Number.isInteger(days) || days < 1 || days > 365) throw Error('整理規劃請設定 1～365 天。');
    for (const child of rows.filter(r => r.inheritPlan === parent.key && r.data.parentId === parent.data.id)) {
      child.data.date = start || '';
      child.data.dueDate = start ? shift(start, days - 1) : '';
      if (!start) child.data.time = child.data.dueTime = '';
    }
  }
}
export function workPlanText(row) {
  if (!row.planDays || row.data.type !== 'P') return '';
  const start = row.data.date;
  const days = Number(row.planDays);
  return `預計分 ${row.planDays} 天完成` + (!Number.isInteger(days) || days < 1 || days > 365 ? ' · 請填 1～365 天' : start ? ` · ${start} ～ ${shift(start, days - 1)}` : ' · 開始日期待確認');
}
export function workProgressSummary(data) {
  if (data.type !== 'T' || !data.progress) return '';
  try { return taskProgressText({ ...data, ...normalizeEntryProgress(data) }); }
  catch { return `進度待確認：${data.progress.done}／${data.progress.total || '待填總量'} ${data.progress.unit || ''}`; }
}
