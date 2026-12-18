import { searchItems } from './search-model.mjs';
import { types, statuses } from './model.mjs';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function wireSearch({ getState, openItem, showError }) {
  const dialog = document.querySelector('#global-search'), form = dialog.querySelector('form');
  const input = form.elements.query, type = form.elements.type, archived = form.elements.archived;
  const results = dialog.querySelector('#global-search-results'), status = dialog.querySelector('#global-search-status');
  type.innerHTML = '<option value="">全部類型</option>' + Object.entries(types).map(([id, title]) => `<option value="${id}">${title}</option>`).join('');
  let timer, generation = 0, controller;
  async function run() {
    clearTimeout(timer);
    const sequence = ++generation;
    controller?.abort(); controller = new AbortController();
    const query = input.value.trim();
    results.innerHTML = '';
    if (!query) { status.textContent = '搜尋項目名稱、筆記、下一步、專案名稱及會議逐字稿。'; return; }
    status.textContent = '搜尋中…';
    let found, offline = !navigator.onLine;
    try {
      if (offline) throw new Error('offline');
      const params = new URLSearchParams({ q: query, type: type.value, archived: archived.checked ? '1' : '0' });
      const response = await fetch('/api/search?' + params, { cache: 'no-store', signal: controller.signal });
      if (sequence !== generation) return;
      if (!response.ok) { const error = await response.json(); throw Object.assign(new Error(error.error || '搜尋失敗'), { status: response.status }); }
      found = await response.json();
    } catch (error) {
      if (sequence !== generation || error.name === 'AbortError') return;
      if (error.status) { status.textContent = error.message; return; }
      offline = true;
      found = searchItems(getState()?.items || [], query, { type: type.value, includeArchived: archived.checked });
    }
    if (sequence !== generation || !dialog.open) return;
    status.textContent = `${found.total} 筆結果${found.total > found.limit ? `，顯示前 ${found.limit} 筆，請增加關鍵字縮小範圍` : ''}${offline ? '（離線：搜尋本裝置已載入內容，不含未下載的逐字稿）' : ''}`;
    results.innerHTML = found.results.map(item => `<li><button type="button" class="search-result" data-search-id="${escape(item.id)}">
      <strong>${escape(item.title)}</strong><small>${escape([types[item.type], ['T','P'].includes(item.type) ? statuses[item.status] : '', item.archived ? '已封存' : '', item.date, item.projectTitle ? '專案：' + item.projectTitle : ''].filter(Boolean).join(' · '))}</small>
      <span>${escape(item.matchField)}：${escape(item.snippet)}</span></button></li>`).join('') || '<li class="empty">找不到符合的內容，試著減少關鍵字或勾選「包含已封存」。</li>';
  }
  function open() {
    if (!getState()) return;
    if (!dialog.open) dialog.showModal();
    input.focus(); input.select(); void run();
  }
  document.querySelector('#global-search-open').onclick = open;
  document.querySelector('#global-search-close').onclick = () => dialog.close();
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k' && getState() && !document.querySelector('dialog[open]:not(#global-search)')) {
      event.preventDefault(); open();
    }
  });
  input.oninput = () => { clearTimeout(timer); ++generation; controller?.abort(); timer = setTimeout(run, 180); };
  type.onchange = archived.onchange = () => void run();
  form.onsubmit = event => { event.preventDefault(); void run(); };
  dialog.addEventListener('close', () => { clearTimeout(timer); ++generation; controller?.abort(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault(); event.stopPropagation(); dialog.close();
    }
  });
  results.onclick = async event => {
    const button = event.target.closest('[data-search-id]');
    if (!button) return;
    dialog.close();
    try { await openItem(button.dataset.searchId); } catch (error) { showError(error); }
  };
}
