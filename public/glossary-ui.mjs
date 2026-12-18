import { validateGlossary, termKey } from './glossary.mjs';
import { parseVoiceGlossary } from './model.mjs';

export const glossaryView = () => `<section class="panel"><p>校正一次，手機、電腦、語音新增與會議整理共用。共用表只在你連到同一個筆記服務時同步。</p><p>只記住已確認的專有名詞。上下文可留白；填寫時，原文包含該關鍵字才會套用。</p><button type="button" id="glossary-add" class="primary">新增詞彙</button> <button type="button" id="glossary-import" class="quiet">匯入此裝置舊詞彙</button><p id="glossary-status" role="status"></p><div id="glossary-list"></div></section>`;

export function wireGlossary({ request, updated }) {
  let terms = [], version = 0, saving = false, editing, applied;
  const dialog = document.createElement('dialog');
  dialog.id = 'glossary-editor';
  dialog.setAttribute('aria-labelledby', 'glossary-editor-title');
  dialog.innerHTML = `<form><header class="dialog-head"><h2 id="glossary-editor-title">記住詞彙校正</h2><button type="button" data-close class="quiet" aria-label="關閉">✕</button></header><label>誤聽寫法<input name="heard" maxlength="80" required></label><label>正確寫法<input name="correct" maxlength="120" required></label><label>適用上下文（選填）<input name="context" maxlength="100" placeholder="例如：程式"></label><label><input type="checkbox" name="enabled" checked> 啟用這組詞彙</label><p class="muted">之後符合的語音與會議辨識會套用；既有紀錄不會自動改寫。</p><p data-status role="status"></p><button type="button" data-reload class="quiet" hidden>讀取最新版本，保留輸入</button><footer class="dialog-actions"><button type="submit" class="primary">儲存詞彙</button></footer></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form'), fields = form.elements;
  const status = dialog.querySelector('[data-status]');
  const reload = dialog.querySelector('[data-reload]');
  const report = message => { const el = document.querySelector('#glossary-status'); if (el) el.textContent = message; };
  async function read() {
    const result = await request('glossary');
    terms = result.terms; version = result.version; updated(result);
  }
  async function save(next) {
    const result = await request('glossary', { terms: validateGlossary(next), version });
    terms = result.terms; version = result.version; updated(result);
    render();
  }
  function render() {
    const list = document.querySelector('#glossary-list');
    if (!list) return;
    list.replaceChildren();
    if (!terms.length) list.textContent = '尚未加入詞彙，例如「派森 → Python」。';
    for (const term of terms) {
      const row = document.createElement('p');
      const text = document.createElement('span');
      text.textContent = `${term.heard} → ${term.correct}${term.context ? '（上下文：' + term.context + '）' : ''}${term.enabled ? '' : ' · 已停用'} `;
      row.append(text);
      for (const [name, action] of [
        ['編輯', () => openCorrection({ ...term, edit: true })],
        [term.enabled ? '停用' : '啟用', () => mutate(() => terms.map(item => item === term ? { ...item, enabled: !item.enabled } : item))],
        ['刪除', () => { if (confirm('刪除這組共用詞彙？')) void mutate(() => terms.filter(item => item !== term)); }]
      ]) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'quiet'; button.textContent = name;
        button.onclick = action; row.append(button);
      }
      list.append(row);
    }
    document.querySelector('#glossary-add').onclick = () => openCorrection();
    document.querySelector('#glossary-import').onclick = async () => {
      if (saving) return;
      saving = true;
      try {
        await read();
        const legacy = parseVoiceGlossary(localStorage.getItem('journal-voice-glossary') || '');
        const next = [...terms];
        let added = 0;
        for (const [heard, correct] of legacy) {
          const existing = next.find(term => termKey(term.heard) === termKey(heard));
          if (existing && existing.correct !== correct) throw new Error('詞彙衝突，請先手動編輯：' + heard);
          if (!existing) { next.push({ heard, correct, enabled: true }); added++; }
        }
        if (added) await save(next);
        report(added ? `已匯入 ${added} 組，舊詞彙仍保留在此裝置。` : '沒有需要匯入的新詞彙。');
      } catch (error) { report(error.message); }
      finally { saving = false; }
    };
  }
  async function mutate(next) {
    if (saving) return;
    saving = true;
    try { await save(next()); report('已更新共用詞彙。'); }
    catch (error) { await read().catch(() => {}); render(); report(error.message); }
    finally { saving = false; }
  }
  async function load() {
    if (dialog.open || saving) { render(); return; }
    try { await read(); render(); } catch (error) { report(error.message); }
  }
  async function openCorrection(options = {}) {
    if (dialog.open || saving) return;
    form.reset(); editing = options.edit ? termKey(options.heard) : null; applied = options.onSaved;
    fields.heard.value = options.heard || ''; fields.correct.value = options.correct || '';
    fields.context.value = options.context || ''; fields.enabled.checked = options.enabled !== false;
    status.textContent = '正在讀取共用詞彙…'; reload.hidden = true;
    dialog.showModal();
    form.querySelector('[type=submit]').disabled = true;
    try { await read(); status.textContent = ''; }
    catch (error) { status.textContent = error.message; reload.hidden = false; }
    finally { form.querySelector('[type=submit]').disabled = !reload.hidden ? true : false; }
  }
  reload.onclick = async () => {
    try { await read(); reload.hidden = true; status.textContent = '已讀取最新版本，請核對後再次儲存。'; form.querySelector('[type=submit]').disabled = false; }
    catch (error) { status.textContent = error.message; }
  };
  dialog.querySelector('[data-close]').onclick = () => { if (!saving) dialog.close(); };
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault(); if (saving) return;
    saving = true;
    form.querySelector('[type=submit]').disabled = true;
    try {
      const [term] = validateGlossary([{ heard: fields.heard.value, correct: fields.correct.value, context: fields.context.value, enabled: fields.enabled.checked }]);
      const duplicate = terms.find(item => termKey(item.heard) === termKey(term.heard) && termKey(item.heard) !== editing);
      if (duplicate && !confirm('已有相同的誤聽寫法，要取代它的校正嗎？')) return;
      await save(terms.filter(item => ![editing, termKey(term.heard)].includes(termKey(item.heard))).concat(term));
      dialog.close(); applied?.(term); report('已儲存，連線到同一服務的裝置會共用。');
    } catch (error) { status.textContent = error.message; reload.hidden = false; }
    finally { saving = false; form.querySelector('[type=submit]').disabled = !reload.hidden; }
  };
  return { load, openCorrection };
}
