// Progress is measured by work, never by elapsed calendar days.
export function validateTaskProgress(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value) ||
      !Number.isFinite(value.done) || !Number.isFinite(value.total) ||
      value.total <= 0 || value.total > 1000000 || value.done < 0 || value.done > value.total ||
      typeof value.unit !== 'string' || value.unit.length > 20 || /[\r\n\x00-\x1f]/u.test(value.unit)) {
    throw new Error('請填寫有效進度：總量須大於 0，已完成須介於 0 與總量之間，單位最多 20 字。');
  }
  return { done: value.done, total: value.total, unit: value.unit.trim() };
}
export function normalizeEntryProgress(input, prior) {
  const fixed=Object.hasOwn(input,'recurrence')?input.recurrence:prior?.recurrence;
  const progress = input.type === 'T' && !fixed ? validateTaskProgress(
    Object.hasOwn(input, 'progress') ? input.progress : prior?.progress) : null;
  let status = input.status;
  if (progress) {
    if (status === 'done') progress.done = progress.total;
    else if (progress.done === progress.total) status = 'done';
    else if (progress.done > 0 && status === 'open') status = 'active';
  }
  return { progress, status };
}
export function taskRatio(item) {
  if (item.status === 'done') return 1;
  return item.progress?.total > 0 ? Math.max(0, Math.min(1, item.progress.done / item.progress.total)) : 0;
}
export function taskProgressText(item) {
  if (item.type !== 'T' || !item.progress) return '';
  const p = item.progress;
  return `已完成 ${p.done}／${p.total}${p.unit ? ' ' + p.unit : ''} · ${Math.round(taskRatio(item) * 100)}%`;
}
export function projectProgress(items, projectId) {
  const tasks = items.filter(item => item.type === 'T' && item.parentId === projectId && !item.deleted && !item.archived);
  return { total: tasks.length, completed: tasks.filter(item => item.status === 'done').length,
    percent: tasks.length ? Math.round(tasks.reduce((sum, item) => sum + taskRatio(item), 0) / tasks.length * 100) : 0 };
}
