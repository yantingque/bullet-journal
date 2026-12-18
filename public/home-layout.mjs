export const HOME_BLOCKS = [
  { id: 'focus', title: '下一件事／今日焦點' },
  { id: 'events', title: '今日行程' },
  { id: 'tasks', title: '今日待辦' },
  { id: 'overdue', title: '逾期未完成' },
  { id: 'recurring', title: '今日日常與生日' },
  { id: 'goals', title: '本週日常目標' },
  { id: 'money', title: '收支摘要' },
  { id: 'notes', title: '最新筆記' }
];
const KEY = 'journal-home-layout:v1';
export function normalizeHomeLayout(value) {
  const ids = HOME_BLOCKS.map(block => block.id);
  const supplied = Array.isArray(value?.order) ? value.order.filter(id => ids.includes(id)) : [];
  return { version: 1, columns: value?.columns === 1 ? 1 : 2,
    order: [...new Set([...supplied, ...ids])],
    hidden: [...new Set(Array.isArray(value?.hidden) ? value.hidden.filter(id => ids.includes(id)) : [])] };
}
const clone = value => normalizeHomeLayout(value);
export function wireHomeLayout({ changed }) {
  const dialog = document.querySelector('#home-layout-editor'), list = dialog.querySelector('ol');
  const columns = dialog.querySelector('[name=columns]'), status = dialog.querySelector('[role=status]');
  let saved;
  const read = () => { try { return normalizeHomeLayout(JSON.parse(localStorage.getItem(KEY))); } catch { return normalizeHomeLayout(); } };
  saved = read();
  let draft = clone(saved);
  const names = new Map(HOME_BLOCKS.map(block => [block.id, block.title]));
  function render() {
    columns.value = String(draft.columns);
    list.innerHTML = draft.order.map((id, index) => `<li data-home-setting="${id}">
      <span class="home-block-number" aria-hidden="true">${index + 1}</span>
      <label><input type="checkbox" data-home-visible="${id}" ${draft.hidden.includes(id) ? '' : 'checked'}>${names.get(id)}</label>
      <div class="home-move-actions"><button class="quiet" type="button" data-home-move="up" data-block="${id}" aria-label="上移${names.get(id)}" ${index === 0 ? 'disabled' : ''}>↑</button><button class="quiet" type="button" data-home-move="down" data-block="${id}" aria-label="下移${names.get(id)}" ${index === draft.order.length - 1 ? 'disabled' : ''}>↓</button></div>
    </li>`).join('');
  }
  function open() { draft = clone(saved); status.textContent = ''; render(); dialog.showModal(); }
  document.querySelector('#home-settings-open').onclick = open;
  list.onchange = event => {
    const id = event.target.dataset.homeVisible;
    if (!names.has(id)) return;
    draft.hidden = draft.hidden.filter(entry => entry !== id);
    if (!event.target.checked) draft.hidden.push(id);
  };
  list.onclick = event => {
    const button = event.target.closest('[data-home-move]');
    if (!button) return;
    const index = draft.order.indexOf(button.dataset.block), next = index + (button.dataset.homeMove === 'up' ? -1 : 1);
    if (index < 0 || next < 0 || next >= draft.order.length) return;
    [draft.order[index], draft.order[next]] = [draft.order[next], draft.order[index]];
    render();
    const restored = list.querySelector(`[data-block="${button.dataset.block}"][data-home-move="${button.dataset.homeMove}"]`);
    (restored.disabled ? list.querySelector(`[data-home-visible="${button.dataset.block}"]`) : restored).focus();
    status.textContent = names.get(button.dataset.block) + '已移到第 ' + (next + 1) + ' 位，按套用儲存。';
  };
  columns.onchange = () => { draft.columns = Number(columns.value); };
  dialog.querySelector('[data-home-reset]').onclick = () => {
    draft = normalizeHomeLayout(); render(); status.textContent = '已恢復預設排列，按套用儲存。';
  };
  dialog.querySelector('[data-home-cancel]').onclick = () => dialog.close();
  dialog.querySelector('[data-home-close]').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const next = clone(draft);
    try { localStorage.setItem(KEY, JSON.stringify(next)); }
    catch { status.textContent = '此裝置無法保存設定，請檢查瀏覽器儲存空間後再試。'; return; }
    saved = next; dialog.close(); changed();
  };
  addEventListener('storage', event => {
    if (event.key !== KEY && event.key !== null) return;
    saved = read(); changed();
    if (dialog.open) status.textContent = '其他視窗更新了首頁設定；目前尚未套用的調整仍保留。';
  });
  return { current: () => clone(saved), open };
}
