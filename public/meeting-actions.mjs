export const normalizeAction = text => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();

export function meetingActions(notes) {
  const lines = notes.split(/\r?\n/);
  const candidates = [];
  let section = '';
  let current;
  for (const line of lines) {
    const heading = line.trim().replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').replace(/[：:]$/, '');
    if (/^#{1,6}\s/.test(line) || /^\s*\*\*[^*]+\*\*[：:]?\s*$/.test(line) ||
      /^(待辦(?:事項)?|行動(?:項目)?|下一步|作業與期限|action items|摘要|決議|待確認|課程重點|已完成|進行中|阻礙|待複習)$/i.test(heading)) {
      section = heading;
      current = null;
      continue;
    }
    const match = line.match(/^(\s*)(?:[-*+] |\d+[.)、]\s+)(.*)$/);
    if (match && (!current || match[1].length <= current.indent)) {
      current = { title: match[2].replace(/^\[[ xX]\]\s*/, '').replace(/\*\*/g, '').trim(), lines: [line], indent: match[1].length,
        actionable: /待辦|行動|下一步|作業|action items/i.test(section), completed: /^\[[xX]\]/.test(match[2]) };
      candidates.push(current);
    } else if (current && line.trim()) current.lines.push(line);
  }
  const actionSection = candidates.some(item => item.actionable);
  const seen = new Set();
  return candidates.filter(item => item.title && !item.completed && (!actionSection || item.actionable))
    .map(item => ({ title: item.title, sourceQuote: item.lines.join('\n').trim() }))
    .filter(item => {
      const key = normalizeAction(item.sourceQuote);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
}

export function createMeetingActions({ request, uuid, projects, tasks, numericFields, applyNumericFields, committed }) {
  const dialog = document.getElementById('meeting-actions-editor');
  const form = document.getElementById('meeting-actions-form');
  const list = document.getElementById('meeting-actions-list');
  const status = document.getElementById('meeting-actions-status');
  const project = form.elements.parentId;
  const save = form.querySelector('[type=submit]');
  const close = document.getElementById('meeting-actions-close');
  let record;
  let entries = [];
  let busy = false;
  let requestId;
  let priorPayload;
  function selectionStatus() {
    for (const entry of entries) {
      const selected = entry.element.querySelector('[data-selected]').checked;
      for (const field of entry.element.querySelectorAll('[data-field], .numeric-field > input')) field.disabled = busy || !selected;
    }
    const count = entries.filter(entry => entry.element.querySelector('[data-selected]').checked).length;
    save.disabled = !count || count > 50 || busy;
    save.textContent = count ? `新增 ${count} 項任務` : '請勾選要新增的待辦';
    if (count > 50) status.textContent = '每次最多新增 50 項，請分批勾選。';
    else if (status.textContent === '每次最多新增 50 項，請分批勾選。') status.textContent = '';
  }
  list.addEventListener('change', selectionStatus);
  close.onclick = () => { if (!busy) dialog.close(); };
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !applyNumericFields(form)) return;
    const selected = entries.filter(entry => entry.element.querySelector('[data-selected]').checked).map(entry => {
      const values = Object.fromEntries([...entry.element.querySelectorAll('[data-field]')].map(field => [field.dataset.field, field.value]));
      return { id: entry.id, ...values, parentId: project.value, sourceQuote: entry.sourceQuote };
    });
    if (!selected.length) return;
    const payload = { meeting: record, tasks: selected };
    const fingerprint = JSON.stringify(payload);
    if (priorPayload !== fingerprint) { requestId = uuid(); priorPayload = fingerprint; }
    busy = true;
    for (const control of form.querySelectorAll('input, select, button')) control.disabled = true;
    status.textContent = '正在保存來源紀錄並新增任務…';
    try {
      const result = await request('meeting-task-batch', { requestId, ...payload });
      dialog.close();
      await committed(result);
    } catch (error) {
      status.textContent = error.message || '尚未完成新增，可保留此視窗重試。';
    } finally {
      busy = false;
      for (const control of form.querySelectorAll('input, select, button')) {
        control.disabled = Boolean(control.closest('[data-added="true"]'));
      }
      selectionStatus();
    }
  };
  return source => {
    record = source;
    requestId = uuid(); priorPayload = undefined;
    entries = [];
    status.textContent = '';
    list.replaceChildren();
    project.replaceChildren(new Option('無', ''));
    for (const item of projects()) project.add(new Option(item.title, item.id));
    const existing = tasks().filter(item => item.sourceMeetingId === source.id);
    for (const action of meetingActions(source.notes)) {
      const added = existing.find(item => normalizeAction(item.sourceQuote || '') === normalizeAction(action.sourceQuote));
      const element = document.createElement('fieldset');
      if (added) element.dataset.added = 'true';
      const legend = document.createElement('legend');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox'; checkbox.dataset.selected = ''; checkbox.disabled = Boolean(added);
      const label = document.createElement('label');
      label.className = 'check';
      label.append(checkbox, document.createTextNode(added ? action.title + '（已新增）' : action.title));
      legend.append(label); element.append(legend);
      const titleLabel = document.createElement('label');
      titleLabel.textContent = '任務名稱';
      const title = document.createElement('input');
      title.dataset.field = 'title'; title.value = action.title.slice(0, 160); title.maxLength = 160; title.required = true;
      titleLabel.append(title); element.append(titleLabel);
      const original = document.createElement('p');
      original.className = 'muted'; original.textContent = action.sourceQuote;
      element.append(original);
      const dates = document.createElement('div');
      dates.className = 'fields';
      for (const [key, name, type] of [['date', '排程日期', 'date'], ['time', '排程時間', 'time'],
        ['dueDate', '截止日期', 'date'], ['dueTime', '截止時間', 'time']]) {
        const label = document.createElement('label');
        label.textContent = name;
        const input = document.createElement('input');
        input.type = type; input.dataset.field = key;
        label.append(input); dates.append(label);
      }
      element.append(dates);
      numericFields(element);
      if (added) for (const field of element.querySelectorAll('input')) field.disabled = true;
      list.append(element);
      entries.push({ ...action, element, id: uuid() });
    }
    if (!entries.length) status.textContent = '摘要中尚未找到條列待辦。可先在整理內容的「待辦」下方，以「- 任務內容」分行記錄。';
    selectionStatus();
    dialog.showModal();
  };
}
