export function draftStore(namespace) {
  const prefix = 'journal-draft:' + namespace + ':';
  return {
    read(id) {
      try {
        const raw = localStorage.getItem(prefix + id);
        return raw ? JSON.parse(raw).data : null;
      } catch { return null; }
    },
    write(id, data) {
      localStorage.setItem(prefix + id, JSON.stringify({ saved: new Date().toISOString(), data }));
    },
    remove(id) { localStorage.removeItem(prefix + id); }
  };
}

export function protectDraft({ form, dialog, namespace, read, apply, status }) {
  const store = draftStore(namespace);
  let identity;
  let baseline;
  let active = false;
  let preserve = false;
  function persist() {
    if (!active) return;
    const data = read();
    try {
      if (JSON.stringify(data) === baseline) {
        if (!preserve) store.remove(identity);
        status.textContent = preserve ? '先前修改仍保存在此裝置的草稿。' : '';
      } else {
        store.write(identity, data);
        status.textContent = '草稿已保存在此裝置，尚未同步。';
      }
    } catch {
      status.textContent = '此裝置無法保存草稿，請先複製內容或儲存。';
    }
  }
  for (const event of ['input', 'change']) form.addEventListener(event, () => queueMicrotask(persist));
  dialog.addEventListener('close', persist);
  window.addEventListener('beforeunload', () => { if (dialog.open) persist(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && dialog.open) persist(); });
  setInterval(() => { if (dialog.open) persist(); }, 2000);
  return {
    begin(id, { restore = true } = {}) {
      identity = id;
      active = true;
      baseline = JSON.stringify(read());
      const saved = store.read(id);
      preserve = Boolean(saved && !restore);
      if (saved && restore && confirm('此裝置有尚未儲存的草稿，要恢復嗎？取消會捨棄此草稿並保留目前已儲存的內容。')) {
        apply(saved);
      }
      persist();
    },
    clear() {
      active = false;
      try { store.remove(identity); } catch {}
      status.textContent = '';
    },
    persist
  };
}
