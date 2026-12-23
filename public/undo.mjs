const schedule = ['date', 'time', 'month', 'dueDate', 'dueTime','endTime','recurrence'];
const same=(a,b)=>JSON.stringify(a??'')===JSON.stringify(b??'');
export function undoableChange(before, after) {
  if (!before || before.type === 'A' || !before.version || before.id !== after.id) return null;
  const archived = Boolean(before.archived) !== Boolean(after.archived);
  const completed = before.type === 'T' && before.status !== 'done' && after.status === 'done';
  const marked = !same(before.occurrenceDone||[],after.occurrenceDone||[]);
  const rescheduled = schedule.some(key => !same(before[key],after[key]));
  if (!archived && !completed && !rescheduled && !marked) return null;
  const patch = {};
  if(marked)patch.occurrenceDone=structuredClone(before.occurrenceDone||[]);
  if (archived) patch.archived = Boolean(before.archived);
  if (completed) { patch.status = before.status; patch.progress = before.progress ?? null; }
  if (rescheduled) {
    for (const key of [...schedule, 'remind', 'dueRemind']) {
      if (!same(before[key],after[key])) patch[key] = key==='recurrence'?structuredClone(before[key]??null):before[key]||'';
    }
  }
  if (Boolean(before.focus) !== Boolean(after.focus)) patch.focus = Boolean(before.focus);
  return { id: after.id, version: after.version, title: after.title, patch,
    label: archived ? (after.archived ? '封存' : '解除封存') : marked ? '完成本次任務' : completed ? (before.recurrence?'結束整組':'完成任務') : '調整日期與時間' };
}
export function wireUndo({ restore, duration = 15000 }) {
  const toast = document.createElement('div');
  toast.id = 'undo-toast'; toast.hidden = true;
  toast.innerHTML = '<p role="status" aria-live="polite" aria-atomic="true"></p><button type="button" class="quiet" data-undo-apply>復原</button><button type="button" class="quiet" data-undo-close aria-label="關閉復原提示">✕</button>';
  document.body.append(toast);
  const message = toast.querySelector('p'), apply = toast.querySelector('[data-undo-apply]');
  let action = null, generation = 0, busy = false, timer, started = 0, remaining = duration;
  const held = new Set();
  function stop() { clearTimeout(timer); if (started) remaining = Math.max(0, remaining - (Date.now() - started)); started = 0; }
  function clear() { stop(); ++generation; action = null; busy = false; held.delete('pointer'); held.delete('focus'); toast.hidden = true; }
  function resume() {
    if (toast.hidden || held.size || busy || started) return;
    started = Date.now(); timer = setTimeout(clear, remaining);
  }
  function hold(key, active) { if (active) { held.add(key); stop(); } else { held.delete(key); resume(); } }
  function show(next) {
    stop(); ++generation; action = next; busy = false; remaining = duration;
    const title = next.title.length > 36 ? next.title.slice(0, 36) + '…' : next.title;
    message.textContent = `已${next.label}「${title}」`;
    message.title = next.title;
    apply.textContent = '復原'; apply.hidden = false; apply.disabled = false; toast.hidden = false;
    resume();
  }
  toast.addEventListener('pointerenter', () => hold('pointer', true));
  toast.addEventListener('pointerleave', () => hold('pointer', false));
  toast.addEventListener('focusin', () => hold('focus', true));
  toast.addEventListener('focusout', event => { if (!toast.contains(event.relatedTarget)) hold('focus', false); });
  document.addEventListener('visibilitychange', () => hold('hidden', document.hidden));
  toast.querySelector('[data-undo-close]').onclick = clear;
  apply.onclick = async () => {
    if (!action || busy) return;
    const snapshot = action, attempt = generation;
    stop(); busy = true; apply.disabled = true; apply.textContent = '復原中…';
    try {
      const result = await restore(snapshot);
      if (attempt !== generation) return;
      action = null; message.textContent = result?.offline ? '已在此裝置復原，待連線同步。' : '已復原剛剛的操作。'; remaining = 3000;
    } catch (error) {
      if (attempt !== generation) return;
      action = null; message.textContent = '無法復原：' + error.message; remaining = 7000;
    } finally {
      if (attempt === generation) { busy = false; apply.hidden = true; message.removeAttribute('title'); resume(); }
    }
  };
  return { show, clear, invalidate: id => { if (action?.id === id) clear(); } };
}
