import { transcriptCorrections } from './transcript-diff.mjs';
import { termKey, validateGlossary } from './glossary.mjs';

export function wireTranscriptCorrections({ field, container, request, updated }) {
  let baseline = '', reviewed = '', timer, terms = [], version, busy = false, resolveSave;
  let cacheText, cacheBaseline, comparison;
  const dialog = document.createElement('dialog');
  dialog.id = 'transcript-corrections';
  dialog.setAttribute('aria-labelledby', 'transcript-corrections-title');
  dialog.innerHTML = `<form><header class="dialog-head"><h2 id="transcript-corrections-title">勾選要記住的校正詞彙</h2><button type="button" data-close class="quiet" aria-label="返回逐字稿">✕</button></header><p>比對結果不一定都是專有名詞。請勾選確認的詞彙，可縮短或修改寫法；未勾選的內容不會加入詞彙表。</p><div data-rows></div><p data-status role="status"></p><button type="button" data-reload class="quiet" hidden>讀取最新詞彙，保留勾選</button><footer class="dialog-actions"><button type="button" data-skip class="quiet">略過這次詞彙</button><button type="submit" class="primary">加入勾選詞彙</button></footer></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form'), rows = dialog.querySelector('[data-rows]'), status = dialog.querySelector('[data-status]');
  const reload = dialog.querySelector('[data-reload]'), submit = form.querySelector('[type=submit]');
  const hint = document.createElement('p'), button = document.createElement('button');
  hint.setAttribute('role', 'status'); button.type = 'button'; button.className = 'quiet'; button.textContent = '檢查校正詞彙';
  container.append(hint, button);
  function compare() {
    if (cacheText !== field.value || cacheBaseline !== baseline) {
      comparison = transcriptCorrections(baseline, field.value); cacheText = field.value; cacheBaseline = baseline;
    }
    return comparison;
  }
  function refresh() {
    const { candidates, limited } = compare();
    container.hidden = !candidates.length && !limited;
    hint.textContent = limited ? '修改範圍較大，僅提供可辨識的部分校正；其餘可選取錯詞手動加入。' : `偵測到 ${candidates.length} 組校正候選，可勾選加入共用詞彙表。`;
    button.hidden = !candidates.length;
  }
  async function read() {
    const result = await request('glossary'); terms = result.terms; version = result.version; updated(result);
  }
  function finish(proceed) {
    if (busy) return;
    if (proceed) reviewed = field.value;
    dialog.close(); const resolve = resolveSave; resolveSave = null; resolve?.(proceed);
  }
  function existingHint(row) {
    const heard = row.querySelector('[data-heard]').value, correct = row.querySelector('[data-correct]').value;
    const existing = terms.find(term => termKey(term.heard) === termKey(heard));
    row.querySelector('[data-existing]').textContent = !existing ? '' : existing.correct === correct
      ? `已在共用表中${existing.enabled ? '' : '（已停用，請到詞彙表啟用）'}，不重複新增。`
      : `共用表已有「${existing.correct}」，請核對或先到詞彙表修改；這裡不會覆蓋。`;
  }
  async function open() {
    if (dialog.open) return;
    rows.replaceChildren(); reload.hidden = true; submit.disabled = true;
    for (const candidate of compare().candidates) {
      const row = document.createElement('fieldset');
      row.innerHTML = `<label><input type="checkbox" data-selected> 加入這組詞彙</label><label>校正前<input data-heard maxlength="80"></label><label>校正後<input data-correct maxlength="120"></label><label>適用上下文（選填）<input data-context maxlength="100"></label><p data-excerpt class="muted"></p><p data-existing class="muted"></p>`;
      row.querySelector('[data-heard]').value = candidate.heard;
      row.querySelector('[data-correct]').value = candidate.correct;
      row.querySelector('[data-excerpt]').textContent = '原文：' + candidate.excerpt + (candidate.count > 1 ? ` · 共 ${candidate.count} 次` : '');
      row.addEventListener('input', () => existingHint(row)); rows.append(row);
    }
    status.textContent = '正在讀取共用詞彙…'; dialog.showModal();
    try { await read(); for (const row of rows.children) existingHint(row); status.textContent = ''; submit.disabled = false; }
    catch (error) { status.textContent = error.message; reload.hidden = false; }
  }
  reload.onclick = async () => {
    submit.disabled = true;
    try { await read(); for (const row of rows.children) existingHint(row); status.textContent = '已讀取最新詞彙，請核對後再次加入。'; reload.hidden = true; submit.disabled = false; }
    catch (error) { status.textContent = error.message; }
  };
  form.onsubmit = async event => {
    event.preventDefault(); if (busy) return;
    const selected = [...rows.children].filter(row => row.querySelector('[data-selected]').checked);
    if (!selected.length) { status.textContent = '請先勾選要加入的詞彙，或按「略過這次詞彙」。'; return; }
    busy = true; submit.disabled = true;
    try {
      const additions = validateGlossary(selected.map(row => ({ heard: row.querySelector('[data-heard]').value,
        correct: row.querySelector('[data-correct]').value, context: row.querySelector('[data-context]').value, enabled: true })));
      const next = [...terms]; let count = 0;
      for (const term of additions) {
        const existing = terms.find(item => termKey(item.heard) === termKey(term.heard));
        if (existing && (existing.correct !== term.correct || existing.context !== term.context)) throw new Error('共用表已有不同校正或上下文：' + term.heard + '。請先到詞彙表核對。');
        if (!existing) { next.push(term); count++; }
      }
      if (count) {
        const result = await request('glossary', { version, terms: validateGlossary(next) });
        terms = result.terms; version = result.version; updated(result);
      }
      busy = false; finish(true); refresh();
      hint.textContent = count ? `已加入 ${count} 組共用詞彙。逐字稿修改仍需儲存。` : '所選詞彙已存在，未重複新增。';
    } catch (error) { status.textContent = error.message; reload.hidden = false; }
    finally { busy = false; submit.disabled = !reload.hidden; }
  };
  dialog.querySelector('[data-skip]').onclick = () => finish(true);
  dialog.querySelector('[data-close]').onclick = () => finish(false);
  dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
  button.onclick = () => void open();
  field.addEventListener('input', () => {
    if (!baseline.trim()) baseline = field.value;
    clearTimeout(timer); timer = setTimeout(refresh, 650);
  });
  return {
    baseline: () => baseline,
    setDisabled(value) { button.disabled = value; },
    reset(text) { baseline = text || ''; reviewed = ''; clearTimeout(timer); refresh(); },
    refresh,
    beforeSave() {
      if (reviewed === field.value || !compare().candidates.length) return Promise.resolve(true);
      const pending = new Promise(resolve => { resolveSave = resolve; }); void open(); return pending;
    }
  };
}
