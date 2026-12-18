export function transcriptSegments(text) {
  const matches = [...text.matchAll(/\[(?:(\d{1,3}):)?(\d{1,3}):([0-5]\d)\]/g)]
    .filter(match => !match[1] || Number(match[2]) < 60);
  return matches.map((match, index) => ({
    label: match[0], seconds: Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]),
    text: text.slice(match.index + match[0].length, matches[index + 1]?.index ?? text.length).trim()
  }));
}

export function wireTranscriptPlayer({ field, player, container, status, pause, canPlay }) {
  let segments = [];
  let buttons = [];
  let active = -1;
  let pending;
  let editTimer;
  function highlight() {
    let index = -1;
    for (const [candidate, segment] of segments.entries()) {
      if (segment.seconds <= player.currentTime && (index < 0 || segment.seconds >= segments[index].seconds)) index = candidate;
    }
    if (!canPlay()) index = -1;
    if (active === index) return;
    for (const [candidate, button] of buttons.entries()) {
      if (candidate === index) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    active = index;
  }
  function refresh() {
    for (const button of buttons) button.disabled = !canPlay();
    pause.disabled = player.paused || !canPlay();
    const unavailable = '尚未載入可播放的錄音，請匯入音檔，或等待錄音時間軸準備完成。';
    if (segments.length && !canPlay()) status.textContent = unavailable;
    else if (status.textContent === unavailable) status.textContent = '';
    highlight();
  }
  function ready(signal) {
    if (player.readyState >= 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('錄音尚未載入，請稍後再試。')), 12000);
      const loaded = () => finish();
      const failed = () => finish(new Error('無法載入錄音，請確認連線與音檔。'));
      const cancelled = () => finish(new DOMException('已取消跳轉', 'AbortError'));
      function finish(error) {
        clearTimeout(timer);
        player.removeEventListener('loadedmetadata', loaded);
        player.removeEventListener('error', failed);
        signal.removeEventListener('abort', cancelled);
        if (error) reject(error);
        else resolve();
      }
      player.addEventListener('loadedmetadata', loaded, { once: true });
      player.addEventListener('error', failed, { once: true });
      signal.addEventListener('abort', cancelled, { once: true });
    });
  }
  async function seek(segment) {
    pending?.abort();
    const controller = pending = new AbortController();
    if (!canPlay()) { status.textContent = '請先匯入錄音，或等待錄音時間軸準備完成。'; return; }
    try {
      await ready(controller.signal);
      if (controller.signal.aborted || !canPlay()) return;
      if (Number.isFinite(player.duration) && segment.seconds >= player.duration) {
        status.textContent = segment.label + ' 超過這份錄音的長度，請核對時間標記與音檔。';
        return;
      }
      player.currentTime = segment.seconds;
      await player.play();
      if (controller.signal.aborted) return;
      highlight();
      status.textContent = '正在播放 ' + segment.label + '，可回到逐字稿修改文字。';
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') return;
      status.textContent = error.name === 'NotAllowedError'
        ? '已跳到 ' + segment.label + '，請在錄音播放器按播放。' : error.message;
    }
  }
  function render() {
    pending?.abort();
    container.replaceChildren();
    segments = transcriptSegments(field.value);
    buttons = [];
    active = -1;
    status.textContent = '';
    if (!segments.length) {
      const message = document.createElement('p');
      message.className = 'muted';
      message.textContent = '逐字稿中的 [02:03] 或 [01:02:03] 可用來定位錄音。';
      container.append(message);
      return;
    }
    const list = document.createElement('ol');
    list.className = 'transcript-segments';
    for (const segment of segments) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet transcript-timestamp';
      button.textContent = segment.label;
      button.setAttribute('aria-label', '從 ' + segment.label + ' 播放錄音');
      button.onclick = () => void seek(segment);
      const text = document.createElement('span');
      text.textContent = segment.text;
      row.append(button, text);
      buttons.push(button);
      list.append(row);
    }
    container.append(list);
    refresh();
  }
  field.addEventListener('input', () => {
    clearTimeout(editTimer);
    editTimer = setTimeout(render, 180);
  });
  pause.onclick = () => {
    player.pause();
    status.textContent = '已暫停播放，可在上方逐字稿修改文字。';
  };
  for (const event of ['loadedmetadata', 'durationchange', 'play', 'pause', 'timeupdate', 'seeked']) {
    player.addEventListener(event, refresh);
  }
  player.addEventListener('emptied', () => {
    pending?.abort();
    status.textContent = '';
    refresh();
  });
  render();
  return { render, refresh };
}
