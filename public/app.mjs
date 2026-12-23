import {forceReconnect} from './sync-engine.mjs';
import {captureTypes,routineFrom,validateRoutine} from './capture-category.mjs';
import {normalizeEventSchedule,eventOnDay,expandEventItems,eventLabel,eventScheduleText,occurrenceItem,occurrenceCompleted,nextOccurrenceDay,completeOccurrence} from './event-schedule.mjs';
import { money } from './finance-model.mjs';
import { offlineRequest, syncLabel, offlinePanel, wireOffline } from './offline.mjs';
import { financeView, wireFinance } from './finance.mjs';
import { wireCalendar } from './calendar.mjs';
import { androidPanel, syncAndroid, wireAndroid } from './android.mjs';
import { agenda, byTaskPriority, dayKey, sunday, trashExpiry, parseNumericDate, parseNumericTime, recurringOn, routineWeeks, voiceRoutineGoals, correctVoiceTerms, parseVoiceGlossary, reviseVoiceTranscript, shift, statuses, types, healthMetrics, meetingKinds } from './model.mjs';
import { applicableTerms, termKey } from './glossary.mjs';
import { glossaryView, wireGlossary } from './glossary-ui.mjs';
import { createMeetingEditor } from './meeting.mjs';
import { protectDraft, draftStore } from './drafts.mjs';
import { backupPanel, wireBackups } from './backups.mjs';
import { wireTaskCenter } from './tasks.mjs';
import { wireSearch } from './search.mjs';
import { HOME_BLOCKS, wireHomeLayout } from './home-layout.mjs';
import { undoableChange, wireUndo } from './undo.mjs';
import { notificationPanel, runtimePanel, wireStatus } from './status.mjs';
import { deliveryState } from './diagnostics-model.mjs';
import {productPanel,wireProductivity} from './productivity.mjs';
import {wireManualSpeech} from './manual-speech.mjs';
import {wireQuickCapture} from './quick-capture.mjs';
import { normalizeEntryProgress, taskProgressText, projectProgress } from './task-progress.mjs';

const $ = selector => document.querySelector(selector);
const titles = { calendar: '行事曆', finance: '記帳', glossary: '共用詞彙表', today: '今天', inbox: '捕捉箱', projects: '專案', week: '本週行事曆', future: '行事曆', alerts: '提醒', routines: '日常', notes: '日誌與筆記', meetings: '會議紀錄', tasks: 'AI 任務中心', health: '健康' };
let state = null;
let financeCache = null, financeCacheVersion = -1;
let draft = null;
let inboxMode = 'open';
let taskFilter = 'all';
const taskFilters = { all: '全部', today: '今天', overdue: '逾期', upcoming: '即將開始', unscheduled: '未排程' };
let weekOffset = 0;
let futureMonth = '';
let futureMode = 'month';
let futureDay = '';
let installPrompt;
let syncing = false;
let revision = 0;
let renderAfterSettingsEdit = false;
let renderedOverdue = '';
const deadlineOnlyTimelines = new Set();
const fallbackId = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
  const random = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
  return (character === 'x' ? random : (random & 3) | 8).toString(16);
});
const uuid = () => crypto.randomUUID?.() || fallbackId();
const device = localStorage.getItem('journal-device') || uuid();
localStorage.setItem('journal-device', device);
const escape = value => String(value ?? '').replace(/[&<>"']/g, symbol => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[symbol]));
const empty = label => `<p class="empty">${label}</p>`;
const settingsStore = draftStore('settings');
let settingsDraft = settingsStore.read('current');

function addNumericFields(container) {
  for (const picker of container.querySelectorAll('input[type="date"], input[type="time"]')) {
    const label = picker.closest('label');
    const title = label.firstChild.textContent.trim();
    const date = picker.type === 'date';
    if (!date) {
      picker.type = 'text';
      picker.dataset.clock = '';
      picker.inputMode = 'numeric';
      picker.maxLength = 5;
      picker.placeholder = '24 小時制，例如 1300 或 13:00';
      picker.pattern = '(?:[01][0-9]|2[0-3]):?[0-5][0-9]';
      picker.title = '24 小時制，輸入 0000 至 2359 或 HH:mm';
      picker.autocomplete = 'off';
      picker.applyNumericInput = () => {
        if (picker.disabled || !picker.value.trim()) return true;
        const normalized = parseNumericTime(picker.value.replace(':', ''));
        picker.setCustomValidity(normalized ? '' : '請輸入 24 小時制時間，例如 1300 或 13:00。');
        if (!normalized) {
          picker.reportValidity();
          return false;
        }
        picker.value = normalized;
        return true;
      };
      picker.addEventListener('input', () => picker.setCustomValidity(''));
      picker.addEventListener('change', () => picker.applyNumericInput());
      picker.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        picker.applyNumericInput();
      });
      continue;
    }
    const wrapper = document.createElement('div');
    wrapper.className = 'numeric-field';
    label.before(wrapper);
    wrapper.append(label);
    const shorthand = document.createElement('input');
    shorthand.type = 'text';
    shorthand.inputMode = 'numeric';
    shorthand.autocomplete = 'off';
    shorthand.placeholder = date ? '輸入日期，例如 1114' : '輸入時間，例如 1300';
    shorthand.maxLength = date ? 8 : 4;
    shorthand.setAttribute('aria-label', title + '（數字速輸）');
    wrapper.append(shorthand);
    function apply() {
      if (wrapper.hidden || picker.disabled || !shorthand.value.trim()) return true;
      const normalized = date ? parseNumericDate(shorthand.value, state?.day ?? dayKey()) : parseNumericTime(shorthand.value);
      shorthand.setCustomValidity(normalized ? '' : date
        ? '請輸入有效日期，格式為 MDD、MMDD 或 YYYYMMDD。' : '請輸入有效時間，格式為 0000 至 2359。');
      if (!normalized) {
        const details = wrapper.closest('details');
        if (details) details.open = true;
        shorthand.reportValidity();
        shorthand.setCustomValidity('');
        return false;
      }
      shorthand.value = '';
      picker.value = normalized;
      picker.dispatchEvent(new Event('input', { bubbles: true }));
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    shorthand.addEventListener('input', () => shorthand.setCustomValidity(''));
    shorthand.addEventListener('change', () => apply());
    shorthand.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      apply();
    });
    picker.addEventListener('change', () => {
      shorthand.value = '';
      shorthand.setCustomValidity('');
    });
    wrapper.applyNumericInput = apply;
  }
}

function applyNumericFields(container) {
  return [...container.querySelectorAll('.numeric-field, input[data-clock]')].every(field => field.applyNumericInput());
}

function syncNumericFields(container, reset = false) {
  for (const clock of container.querySelectorAll('input[data-clock]')) {
    if (reset || clock.disabled) clock.setCustomValidity('');
  }
  for (const wrapper of container.querySelectorAll('.numeric-field')) {
    const picker = wrapper.querySelector('label input');
    const shorthand = wrapper.lastElementChild;
    wrapper.hidden = picker.closest('label').hidden;
    shorthand.disabled = picker.disabled || wrapper.hidden;
    if (reset || shorthand.disabled) {
      shorthand.value = '';
      shorthand.setCustomValidity('');
    }
  }
}
const form = $('#entry-form');
addNumericFields(form);
const editor = $('#editor');
const saveContinue = $('#save-continue');
const openBatch = $('#open-batch');
const deleteEntry = $('#delete-entry');
const journalAI = $('#journal-ai');
const journalAIResult = $('#journal-ai-result');
let journalReviewRequest = 0;
let savingEntry = false;
const quickTypes = $('#quick-types');
const quickSchedule = $('#quick-schedule');
function wireVoiceInput(container, field, dialog, separator = ' ', _onTranscript = null, language = null) {
  return wireManualSpeech(container, field, dialog, language, separator);
}

const entryVoiceBox = $('#entry-voice');
const entryVoice = wireVoiceInput(entryVoiceBox, form.elements.title, editor);
form.elements.type.innerHTML = Object.entries(captureTypes)
  .map(([key, label]) => `<option value="${key}">${key} · ${label}</option>`).join('');
form.elements.status.innerHTML = Object.entries(statuses).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
const registration = navigator.serviceWorker?.register('/sw.js').catch(() => null);
const moreNav = $('#nav-more');
const guide = $('#guide');
const guideOpen = $('#guide-open');
const guideSteps = [
  ['從今天開始', '嗨！先打開「今天」看看接下來要做什麼。完成一件事，就按旁邊的完成按鈕。', 'today', '前往今天'],
  ['先記下來，稍後再整理', '想到事情時，按「＋ 快速記錄」把它存進捕捉箱。打開捕捉箱後，點一筆記錄就能補上分類或日期。', 'inbox', '前往捕捉箱'],
  ['試試用說的', '點右下角麥克風，可說「新增兩個任務，一個是明天寄報價，還有後天整理資料」。快速新增總覽可一次核對所有項目；需要時補日期、專案及日常頻率，勾選後一次套用。', 'today', '前往語音入口'],
  ['把事情排進日曆', '安排哪天做就填排程日期，有交付期限才填截止日。到「本週」看接下來的安排，到「未來誌」可切換月曆和全年總覽。', 'week', '前往本週'],
  ['把大事拆成小步驟', '打開一個專案，按「新增子任務」。你可以在專案裡看完成進度和時間軸。', 'projects', '前往專案'],
  ['建立自己的日常', '固定星期做的事可以設排程。每週只想做滿幾天，就選「每週自選時間」，做完回來打卡。', 'routines', '前往日常'],
  ['留下日誌與量測', '到「日誌與筆記」記下今天的想法。到「健康」可以手動新增量測，或辨識體脂機截圖，確認數字後再儲存。', 'health', '前往健康'],
  ['回顧與接續安排', '在日誌與筆記或本週按「每日／每週回顧」，查看完成、日常與收支，勾選要接續安排的任務。', 'notes', '前往回顧入口'],
  ['保護資料與裝置', '到提醒頁建立含錄音的完整備份、管理已配對裝置，並另外保存一次性復原碼。錄音中斷時，可從紀錄編輯器找回已保存片段。', 'alerts', '前往備份與裝置'],
  ['準備好了', '到提醒頁設定勿擾、稍後提醒與未查看清單，並用測試精靈實際驗證通知。下次想複習，打開「更多 → 使用教學」即可。', 'alerts', '前往提醒']
];
let guideStep = 0;

function renderGuide() {
  const [title, message, page, link] = guideSteps[guideStep];
  $('#guide-title').textContent = title;
  $('#guide-text').textContent = message;
  $('#guide-progress').textContent = '第 ' + (guideStep + 1) + ' 步，共 ' + guideSteps.length + ' 步';
  $('#guide-back').disabled = guideStep === 0;
  $('#guide-try').href = '#' + page;
  $('#guide-try').textContent = link;
  $('#guide-next').textContent = guideStep === guideSteps.length - 1 ? '完成教學' : '下一步';
  $('#guide-title').focus();
}

guideOpen.onclick = () => {
  guideStep = 0;
  moreNav.setAttribute('aria-expanded', 'false');
  moreNav.focus({ preventScroll: true });
  guide.showModal();
  renderGuide();
};
$('#guide-close').onclick = () => guide.close();
$('#guide-back').onclick = () => {
  if (guideStep > 0) {
    guideStep--;
    renderGuide();
  }
};
$('#guide-next').onclick = () => {
  if (guideStep === guideSteps.length - 1) guide.close();
  else {
    guideStep++;
    renderGuide();
  }
};
$('#guide-try').onclick = () => guide.close();
guide.addEventListener('close', () => (innerWidth <= 820 ? $('#mobile-more-open') : moreNav).focus({ preventScroll: true }));
moreNav.onclick = openMore;
addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  $('#install').hidden = false;
});
$('#install').onclick = async () => {
  await installPrompt?.prompt();
  $('#install').hidden = true;
};
const compact = new URLSearchParams(location.search).has('compact');
const homeFoldState = new Map();
function homePanelOpen(id) {
  if (!homeFoldState.has(id)) {
    try { homeFoldState.set(id, localStorage.getItem('journal-home-fold:' + id) !== 'closed'); }
    catch { homeFoldState.set(id, true); }
  }
  return homeFoldState.get(id) ? 'open' : '';
}
$('#view').addEventListener('toggle', event => {
  const panel = event.target;
  if (!panel.matches?.('details[data-home-fold]') || !panel.isConnected) return;
  homeFoldState.set(panel.id, panel.open);
  try { localStorage.setItem('journal-home-fold:' + panel.id, panel.open ? 'open' : 'closed'); } catch {}
}, true);
if (compact) {
  document.body.classList.add('compact');
  $('#compact-footer').hidden = false;
  $('#view').tabIndex = 0;
  $('#view').setAttribute('role', 'region');
  $('#view').setAttribute('aria-label', '今日行程與待辦，可用滾輪或方向鍵捲動');
  $('#add').textContent = '＋';
  $('#add').setAttribute('aria-label', '快速記錄');
}
const homeLayout = wireHomeLayout({ changed: () => {
  if (state && !compact && (!location.hash || location.hash === '#today')) render();
} });
$('#compact').onclick = async () => {
  try {
    await request('desktop', {});
  } catch (error) {
    showError(error);
  }
};

async function request(path, data) {
  if (data !== undefined && ['local-ai', 'health-photo'].includes(path)) return statusUI.track(() => offlineRequest(path, data), path === 'health-photo' ? path : data.mode);
  return offlineRequest(path,data);
}

function showError(error) {
  $('#message').textContent = error.message;
}

async function refresh() {
  if (syncing) return;
  syncing = true;
  const previousRevision = revision;
  try {
    const next = await request('state');
    if (previousRevision !== revision) return;
    if (financeCacheVersion !== next.financeVersion) {
      try {
        const finance = await request('finance');
        financeCache = finance.data; financeCacheVersion = finance.version;
      } catch (error) {
        if (error.status === 401) throw error;
        // Keep core notes available; the sync banner reports the failed finance read.
      }
      if (previousRevision !== revision) return;
    }
    const changed = JSON.stringify({...next,android:undefined}) !== JSON.stringify(state?{...state,android:undefined}:state);
    state = next;
    void productUI.upgrade();
    $('#login').hidden = true;
    $('#journal').hidden = false;
    guideOpen.hidden = compact;
    $('#sync').textContent = syncLabel();
    syncAndroid(state,financeCache);
    void androidUI.route();
    const deadlineChanged = renderedOverdue !== overdueKey();
    if (changed || deadlineChanged || renderAfterSettingsEdit) {
      if ((settingsDraft && $('#settings')) || (backupUI.editing() && $('#backup-panel')) || $('#view form')?.contains(document.activeElement)) {
        renderAfterSettingsEdit = true;
        return;
      }
      if (document.activeElement?.id === 'notes-search') $('#notes-results').innerHTML = notesResults();
      else render();
    }
  } catch (error) {
    if (error.status === 401 || !state) {
      if(error.status===401){dispatchEvent(new Event('journal-auth-lost'));document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());try{window.JournalAndroid?.update(JSON.stringify({day:dayKey(),updatedAt:0,pendingWrites:0,offline:true,next:null,count:0,upcoming:[],reminders:[],alarms:[]}));window.JournalAndroid?.disable();}catch{}}
      $('#login').hidden = false;
      $('#journal').hidden = true;
      guideOpen.hidden = true;
      if (error.status !== 401) $('#login-error').textContent = '暫時無法連線。請確認筆記服務已啟動。';
    }
    $('#sync').textContent = syncLabel();
  } finally {
    syncing = false;
  }
}

$('#login-form').onsubmit = async event => {
  event.preventDefault();
  try {
    await request('login', { code: event.target.elements.code.value });
    event.target.reset();
    $('#login-error').textContent = '';
    await refresh();
  } catch (error) {
    $('#login-error').textContent = error.message;
  }
};

const byTime = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') ||
  (a.time || '00:00').localeCompare(b.time || '00:00') || a.created.localeCompare(b.created);
const shortDate = day => day.slice(5).replace('-', '/');
const weekday = day => '週' + '日一二三四五六'[new Date(day + 'T00:00:00Z').getUTCDay()];
const dateLabel = day => `${Number(day.slice(5, 7))} 月 ${Number(day.slice(-2))} 日 · ${weekday(day)}`;
const deadlineLabel = item => item.dueDate
  ? '截止 ' + (item.dueDate.slice(0, 4) === state.day.slice(0, 4) ? shortDate(item.dueDate) : item.dueDate) +
    (item.dueTime ? ' ' + item.dueTime : '')
  : '';

function canMoveToTomorrow(item, today) {
  return item?.type === 'T' && !item.recurrence && item.status !== 'done' && (item.date || item.dueDate || '') <= today &&
    (!item.dueDate || item.dueDate > today);
}

function itemRow(item, actions = false) {
  const occurrenceDay=item.type==='T'&&item.recurrence?(item.occurrenceDay||nextOccurrenceDay(item,state.day)||nextOccurrenceDay(item,item.date)):'';
  const hasStatus = ['T', 'P'].includes(item.type);
  const meta = [item.type === 'A' ? meetingKinds[item.meetingKind ?? 'meeting']?.label : ['E','T'].includes(item.type)?eventLabel(item):types[item.type], item.date && shortDate(item.date), item.time, deadlineLabel(item),
    occurrenceDay&&'本次 '+shortDate(occurrenceDay), item.priority && '優序 ' + item.priority, hasStatus && statuses[item.status]].filter(Boolean).join(' · ');
  const buttons = actions && item.type === 'T' && item.status !== 'done' && (!item.recurrence||occurrenceDay) ? `
    ${canMoveToTomorrow(item, state.day) ? `<button class="quiet" data-action="tomorrow" data-id="${item.id}">移到明天</button>` : ''}
    <button class="quiet done-button" data-action="done" data-id="${item.id}" data-day="${occurrenceDay}" aria-label="完成${item.recurrence?'本次 ': ' '}${escape(item.title)}">✓ <span>${item.recurrence?'完成本次':'完成'}</span></button>` : '';
  const project = state.items.find(parent => parent.id === item.parentId);
  return `<li class="entry ${hasStatus && item.status === 'done' ? 'finished' : ''}">
    <span class="entry-dot type-${item.type}" aria-hidden="true"></span>
    <button class="entry-main" data-action="edit" data-id="${item.id}">
      <strong>${escape(item.title)}</strong><small>${escape(meta)}${project ? ' · ' + escape(project.title) : ''}</small>
      ${['E','T'].includes(item.type)&&(item.recurrence||item.endTime||['class','meeting'].includes(item.eventKind))?`<span class="next-text">${escape(eventScheduleText(item))}</span>`:''}
      ${taskProgressText(item) ? `<span class="task-progress-text">${escape(taskProgressText(item))}</span>` : ''}
      ${item.next ? `<span class="next-text">${item.type === 'T' ? '下次繼續：' : ''}${escape(item.next)}</span>` : ''}
      ${item.sourceMeetingId ? `<small>來源紀錄 · ${escape(state.items.find(source => source.id === item.sourceMeetingId)?.title || '來源已移至垃圾桶或刪除')}</small>` : ''}
    </button>${buttons}</li>`;
}

function entryList(items, message, actions, order = byTime) {
  return items.length ? `<ul class="entries">${[...items].sort(order).map(item => itemRow(item, actions)).join('')}</ul>` : empty(message);
}

const isEvent = item => item.type === 'E' || item.type === 'M';

function compactEvents(events, emptyMessage) {
  return events.length ? `<ul class="compact-list">${[...events].sort(byTime).map(item => `<li>
    <button data-action="edit" data-id="${item.id}">
      <span class="event-time">${item.time ? item.time+(item.endTime?'–'+item.endTime:'') : item.recurrence?'時間待定':'全天'}</span><strong>${escape(item.title)}</strong>
    </button></li>`).join('')}</ul>` : empty(emptyMessage);
}

function compactFuture(items) {
  const plans = items.filter(item => item.month && !item.date && !item.archived && item.status !== 'done');
  const months = [...new Set(plans.map(item => item.month))].sort();
  return `<details id="compact-future" class="compact-section">
    <summary>未來誌 <span>${plans.length} 件待排程</span></summary>
    ${months.length ? months.map(month => `<section class="compact-day">
      <h3>${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月</h3>
      <ul class="entries">${plans.filter(item => item.month === month).sort(byTime).map(item => `<li class="entry">
        <button class="entry-main" data-action="schedule" data-id="${item.id}">
          <strong>${escape(item.title)}</strong><small>${types[item.type]}</small>
        </button>
      </li>`).join('')}</ul>
    </section>`).join('') : empty('沒有待排程的計畫')}
  </details>`;
}

function compactToday() {
  const { day, items } = state;
  const { today, next, focus, overdue } = agenda(items, day);
  const tasks = today.filter(item => item.type === 'T' && item.status !== 'done');
  const captures = items.filter(item => item.type === 'C' && !item.archived && item.status !== 'done');
  const weekEnd = shift(sunday(day), 6);
  const upcoming = expandEventItems(items,day,weekEnd).filter(item => isEvent(item) && !item.archived && item.date > day && item.date <= weekEnd);
  const days = [...new Set(upcoming.map(item => item.date))].sort();
  return `<section class="compact-events" aria-labelledby="compact-events-heading">
    <h2 id="compact-events-heading">今日事件</h2>
    ${compactEvents(today.filter(isEvent), '今天沒有事件')}
  </section>
  ${next ? `<section class="compact-next">
    <button class="compact-task" data-action="edit" data-id="${next.id}">
      <span>${focus ? '今日焦點' : '下一件事'}</span>
      <strong>${escape(next.title)}</strong>
      ${next.dueDate ? `<small>${escape(deadlineLabel(next))}</small>` : ''}
      ${taskProgressText(next) ? `<small>${escape(taskProgressText(next))}</small>` : ''}
      ${next.next ? `<small>下次繼續：${escape(next.next)}</small>` : ''}
    </button>
    <button class="quiet" data-action="done" data-id="${next.id}" aria-label="完成${next.recurrence?'本次 ':' '}${escape(next.title)}">✓</button>
  </section>` : ''}
  <details id="compact-tasks" class="compact-section">
    <summary>今日待辦 <span>${tasks.length} 件未完成</span></summary>
    ${entryList(tasks, '今天沒有未完成的待辦', true, (a, b) =>
      Number(b.id === focus?.id) - Number(a.id === focus?.id) || byTaskPriority(a, b))}
    <button class="quiet compact-add-task" data-action="new-today">＋ 新增今日待辦</button>
  </details>
  <details id="compact-week" class="compact-section">
    <summary>本週接下來的行程 <span>${upcoming.length} 件</span></summary>
    ${days.length ? days.map(date => `<section class="compact-day">
      <h3>${weekday(date)} ${shortDate(date)}</h3>
      ${compactEvents(upcoming.filter(item => item.date === date), '')}
    </section>`).join('') : empty('本週沒有其他行程')}
  </details>
  ${overdue.length ? `<details id="compact-overdue" class="compact-section">
    <summary>逾期未完成 <span>${overdue.length} 件</span></summary>
    ${entryList(overdue, '', true)}
  </details>` : ''}
  ${recurringList(day, true)}
  ${compactFuture(items)}
  <details id="compact-inbox" class="compact-section">
    <summary>捕捉箱 <span>${captures.length} 件待整理</span></summary>
    ${entryList(captures, '沒有待整理的捕捉', false, (a, b) => b.created.localeCompare(a.created))}
  </details>`;
}

function todayView() {
  if (compact) return compactToday();
  const { today, overdue, focus, next } = agenda(state.items, state.day);
  const events = today.filter(isEvent), tasks = today.filter(i=>i.type==='T');
  const stats=state.financeSummary;
  const notes=state.items.filter(i=>['N','I','R','J','A'].includes(i.type)&&!i.archived).sort((a,b)=>(b.updated||b.created||'').localeCompare(a.updated||a.created||'')).slice(0,3);
  const blocks = {
    focus: `<section class="paper-focus"><small>${focus?'今日焦點':'下一件事'}</small>${next?`<div class="focus-content"><button class="focus-title" data-action="edit" data-id="${next.id}">${next.time||''} ${escape(next.title)}</button>${taskProgressText(next) ? `<small class="focus-continuation">${escape(taskProgressText(next))}</small>` : ""}${next.next ? `<small class="focus-continuation">下次繼續：${escape(next.next)}</small>` : ""}</div><button class="focus-action" data-action="done" data-id="${next.id}">✓ ${next.recurrence?'完成本次':'完成'}</button>`:'<strong>今天沒有待執行的任務</strong><button class="quiet" data-action="new-today">＋ 新增任務</button>'}</section>`,
    events: `<section class="panel events"><h2>今日行程 <span>24 小時制</span></h2>${entryList(events,'今天沒有排定行程。')}</section>`,
    tasks: `<section class="panel tasks"><h2>今日待辦 <span>${tasks.filter(i=>i.status!=='done').length} 項未完成</span></h2>${entryList(tasks,'今天尚無待辦。',true)}</section>`,
    overdue: overdue.length ? `<section class="panel overdue"><h2>逾期未完成 <span>${overdue.length}</span></h2>${entryList(overdue,'',true)}</section>` : '',
    recurring: recurringList(state.day,true), goals: routineGoals(state.rules||[],{onlyQuota:true}),
    money: `<details id="home-money" class="panel home-fold" data-home-fold ${homePanelOpen('home-money')}><summary><h2>收支摘要</h2></summary><div class="home-fold-body"><div class="home-fold-actions"><button type="button" class="quiet" data-finance="transaction">記一筆</button></div><div class="money-summary"><div><span>今日支出</span><strong>${money(stats?.today||0)}</strong></div><div><span>本月預算</span><strong>${stats?.budget==null?'尚未設定':money(stats.budget)}</strong></div><div><span>本月已用</span><strong>${money(stats?.expenses||0)}</strong></div><div><span>剩餘預算</span><strong>${stats?.remaining==null?'—':money(stats.remaining)}</strong></div><div><span>代繳費用</span><strong>${money(stats?.pending||0)}</strong></div></div><a class="paper-note" href="#finance">查看完整帳務 →</a></div></details>`,
    notes: `<details id="home-notes" class="panel home-fold" data-home-fold ${homePanelOpen('home-notes')}><summary><h2>最新筆記</h2></summary><div class="home-fold-body">${notes.map(i=>`<button class="paper-note entry-main" data-action="edit" data-id="${i.id}">${escape(i.title)}</button>`).join('')||'<p class="empty">尚無筆記</p>'}</div></details>`
  };
  const layout = homeLayout.current(), labels = new Map(HOME_BLOCKS.map(block => [block.id, block.title]));
  const visible = layout.order.filter(id => !layout.hidden.includes(id) && blocks[id]);
  return `<div class="paper-home home-custom-grid" data-home-columns="${layout.columns}">${visible.map(id => `<div class="home-block ${['recurring','goals','money','notes'].includes(id) ? 'paper-support' : 'paper-main'}" data-home-block="${id}" aria-label="${labels.get(id)}">${blocks[id]}</div>`).join('') || '<section class="panel home-layout-empty"><p>首頁目前沒有顯示區塊。</p><button type="button" class="quiet" data-action="customize-home">自訂首頁</button></section>'}</div>`;
}

function inboxView() {
  const items = state.items.filter(item => inboxMode === 'archived' ? item.archived : !item.archived);
  return `<div class="toolbar">
    <button data-action="inbox-open" class="quiet ${inboxMode === 'open' ? 'selected' : ''}">使用中</button>
    <button data-action="inbox-archived" class="quiet ${inboxMode === 'archived' ? 'selected' : ''}">已封存</button>
    <button data-action="inbox-trash" class="quiet ${inboxMode === 'trash' ? 'selected' : ''}">垃圾桶</button>
  </div>${inboxMode === 'trash' ? trashView() : Object.entries(types).map(([key, label]) => {
    const group = items.filter(item => item.type === key);
    if (key === 'T' && inboxMode === 'open') return inboxTasks(group);
    return group.length ? `<section class="panel spaced"><h2>${label} <span>${group.length}</span></h2>${entryList(group, '', true)}</section>` : '';
  }).join('') || empty('這裡還沒有筆記。')}`;
}

function inboxTasks(tasks) {
  const { today, overdue } = agenda(tasks, state.day);
  const todayIds = new Set(today.filter(task=>task.status!=='done').map(task => task.id));
  const overdueIds = new Set(overdue.map(task => task.id));
  const groups = { all: tasks, today: [], overdue: [], upcoming: [], unscheduled: [] };
  for (const task of tasks) {
    if (task.status === 'done') continue;
    if (overdueIds.has(task.id)) groups.overdue.push(task);
    else if (todayIds.has(task.id)) groups.today.push(task);
    else if (task.date > state.day || task.dueDate > state.day || task.recurrence&&(!task.recurrence.until||task.recurrence.until>state.day)) groups.upcoming.push(task);
    else if (!task.date && !task.dueDate) groups.unscheduled.push(task);
  }
  const visible = groups[taskFilter];
  return `<section class="panel spaced"><h2>任務 <span>${visible.length}</span></h2>
    <div class="toolbar" role="group" aria-label="任務篩選">
      ${Object.entries(taskFilters).map(([key, label]) => `<button type="button" class="quiet ${key === taskFilter ? 'selected' : ''}"
        data-action="task-filter" data-filter="${key}" aria-pressed="${key === taskFilter}">${label}</button>`).join('')}
    </div>
    ${entryList(visible, '目前沒有符合的任務。', true)}
  </section>`;
}

function trashView() {
  const rows = (state.trash || []).map(record => {
    const category = record.kind ? 'rule' : 'item';
    const label = record.kind === 'routine' ? '日常' : record.kind === 'birthday' ? '生日' : types[record.type];
    const expiry = record.deletedDay ? ' · ' + trashExpiry(record.deletedDay) + ' 00:00 永久刪除' : '';
    return `<li class="entry"><div class="entry-main"><strong>${escape(record.title)}</strong><small>${escape(label + expiry)}</small></div>
      <button class="quiet" data-action="restore-trash" data-id="${record.id}" data-category="${category}">復原</button></li>`;
  });
  return `<section class="panel spaced"><h2>垃圾桶</h2><p class="muted">移入當天算第 1 天，第 4 天 00:00 永久刪除（台北時間）。</p>${rows.length ? `<ul class="entries">${rows.join('')}</ul>` : empty('垃圾桶是空的。')}</section>`;
}

function projectTimeline(projectId, tasks) {
  const timelineId = 'project-timeline-' + projectId;
  const deadlineOnly = deadlineOnlyTimelines.has(timelineId);
  const milestones = tasks.flatMap(task => [
    { task, date: task.date, time: task.time, label: '排程' },
    { task, date: task.dueDate, time: task.dueTime, label: '截止' }
  ]).filter(event => event.date && (!deadlineOnly || event.label === '截止'));
  // Date-only schedules start the day, while date-only deadlines end it.
  const eventTime = event => event.time || (event.label === '截止' ? '24:00' : '00:00');
  milestones.sort((a, b) => a.date.localeCompare(b.date) ||
    eventTime(a).localeCompare(eventTime(b)) || a.label.localeCompare(b.label) ||
    a.task.title.localeCompare(b.task.title));
  return `<details id="${timelineId}" class="project-timeline">
    <summary>時間軸</summary>
    <div class="timeline-controls">
      <button type="button" class="quiet" data-action="timeline-filter" aria-pressed="${deadlineOnly}">只看截止</button>
      <button type="button" class="quiet" data-action="timeline-today" ${milestones.length ? '' : 'disabled'}>跳到今天</button>
    </div>
    ${milestones.length ? `<ol class="entries timeline-track" tabindex="0" aria-label="專案時間軸，可左右捲動">${milestones.map(({ task, date, time, label }) => `<li class="entry timeline-point ${task.status === 'done' ? 'finished' : ''}" data-date="${date}">
      <span class="timeline-marker ${label === '截止' ? 'is-deadline' : ''}" aria-hidden="true"></span>
      <button class="entry-main" data-action="edit" data-id="${task.id}" title="${escape(task.title)}">
        <small><span class="${label === '截止' ? 'timeline-deadline' : ''}">${label}</span> <time datetime="${date}${time ? 'T' + time + '+08:00' : ''}"${date === state.day ? ' aria-current="date"' : ''}>${date}${time ? ' ' + time : ''}</time></small>
        <strong>${escape(task.title)}</strong>
      </button>
    </li>`).join('')}</ol>` : empty(deadlineOnly ? '這個專案目前沒有截止日期。' : '子任務加上排程或截止日期後，就會顯示在這裡。')}
  </details>`;
}

function jumpToTimelineToday(button) {
  const track = button.closest('.project-timeline').querySelector('.timeline-track');
  const point = [...track.children].find(entry => entry.dataset.date >= state.day) ?? track.lastElementChild;
  track.scrollLeft = point.offsetLeft - track.firstElementChild.offsetLeft;
}

function toggleTimelineFilter(button) {
  const id = button.closest('.project-timeline').id;
  if (deadlineOnlyTimelines.has(id)) deadlineOnlyTimelines.delete(id);
  else deadlineOnlyTimelines.add(id);
  render(id);
  document.getElementById(id).querySelector('[data-action="timeline-filter"]').focus({ preventScroll: true });
}

function projectBuckets(id) {
  const children = state.items.filter(item => item.parentId === id && !item.deleted && ['T', 'N'].includes(item.type));
  return [
    { key: 'pending', label: '未完成任務', rows: children.filter(item => item.type === 'T' && !item.archived && item.status !== 'done').sort(byTaskPriority) },
    { key: 'completed', label: '已完成任務', rows: children.filter(item => item.type === 'T' && !item.archived && item.status === 'done').sort(byTime) },
    { key: 'notes', label: '專案筆記', rows: children.filter(item => item.type === 'N' && !item.archived).sort(byTime) },
    { key: 'archived', label: '已封存', rows: children.filter(item => item.archived).sort(byTime) }
  ];
}
function projectsView() {
  const projects = state.items.filter(item => item.type === 'P' && !item.archived).sort(byTime);
  return `<div class="toolbar"><button class="quiet selected" data-action="new-project">＋ 新增專案</button></div>
    ${projects.map(project => {
      const buckets = projectBuckets(project.id);
      const completed = buckets[1].rows.length;
      const activeTasks = [...buckets[0].rows, ...buckets[1].rows];
      const progress = projectProgress(state.items, project.id);
      const next = activeTasks.filter(task => task.status !== 'done').sort(byTaskPriority)[0];
      return `<details id="project-${project.id}" class="panel spaced project-tree">
        <summary><strong>${escape(project.title)}</strong><span>${progress.total ? `整體 ${progress.percent}% · ` : ''}已完成 ${completed} / ${activeTasks.length}</span></summary>
        <div class="project-counts" aria-label="專案內容總覽">${buckets.map(bucket => `<span>${bucket.label} <strong>${bucket.rows.length}</strong></span>`).join('')}</div>
        ${project.notes ? `<p class="project-description">${escape(project.notes)}</p>` : ''}
        ${activeTasks.length ? `<div class="project-progress"><progress value="${progress.percent}" max="100" aria-label="專案整體完成度 ${progress.percent}%"></progress><small>整體 ${progress.percent}% · 各子任務等比計算，包含部分進度；筆記、封存與刪除項目不計入。</small></div>` : ''}
        ${next ? `<div class="project-next">
          <h3>下一個任務</h3>
          <button class="entry-main" data-action="edit" data-id="${next.id}">
            <strong>${escape(next.title)}</strong>
            ${taskProgressText(next) ? `<small>${escape(taskProgressText(next))}</small>` : ''}
            ${next.next ? `<small>下次繼續：${escape(next.next)}</small>` : ''}
            ${next.date ? `<small>排程 ${escape([next.date, next.time].filter(Boolean).join(' '))}</small>` : ''}
          </button>
        </div>` : ''}
        ${projectTimeline(project.id, activeTasks)}
        ${buckets.map(bucket => `<section class="project-bucket" data-project-bucket="${bucket.key}"><h3>${bucket.label} <span>${bucket.rows.length}</span></h3>${entryList(bucket.rows, '目前沒有' + bucket.label + '。', bucket.key === 'pending', bucket.key === 'pending' ? byTaskPriority : byTime)}</section>`).join('')}
        <div class="toolbar project-actions">
          <button class="quiet selected" data-action="new-subtask" data-id="${project.id}">＋ 新增子任務</button>
          <button class="quiet" data-action="new-project-note" data-id="${project.id}">＋ 新增專案筆記</button>
          <button class="quiet" data-action="edit" data-id="${project.id}">編輯專案</button>
        </div>
      </details>`;
    }).join('') || empty('目前沒有使用中的專案。')}`;
}

function weekView() {
  const start = shift(sunday(state.day), weekOffset * 7);
  const days = Array.from({ length: 7 }, (_, index) => shift(start, index));
  const items = state.items.filter(item => !item.archived);
  return `<div class="toolbar timeline">
    <button class="quiet" data-action="prior-week" aria-label="上一週">‹</button><strong>${shortDate(start)} – ${shortDate(days[6])}</strong>
    <button class="quiet" data-action="next-week" aria-label="下一週">›</button><button class="quiet" data-action="this-week">回本週</button><button class="quiet" type="button" data-product="review">每日／每週回顧</button>
  </div><div class="week">${days.map(day => `<section class="day ${day === state.day ? 'is-today' : ''}">
    <header><h2>${weekday(day)} <span>${shortDate(day)}</span></h2><button class="quiet" data-action="new-day" data-day="${day}" aria-label="新增 ${shortDate(day)} 的行程">＋</button></header>
    ${calendarDayEntries(items, day)}
  </section>`).join('')}</div>`;
}

function calendarDayEntries(items, day) {
  const entries = items.flatMap(item=>(item.type==='E'||item.type==='T'&&item.recurrence)?eventOnDay(item,day)?[occurrenceItem(item,day)]:[]:item.date===day||(item.type==='T'&&item.dueDate===day)?[item]:[]);
  const recurring = recurringList(day);
  return (entries.length ? entryList(entries, '') : '') + recurring || empty('—');
}

function shiftMonth(month, offset) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function futureView() {
  const month = futureMonth || state.day.slice(0, 7);
  const year = month.slice(0, 4);
  const yearly = futureMode === 'year';
  const items = state.items.filter(item => !item.archived);
  const onDay = day => items.filter(item => item.date === day || (item.type === 'T' && item.dueDate === day));
  const rules = state.rules || [];
  const monthPlans = month => items.filter(item => item.month === month && !item.date);
  const monthDays = month => {
    const next = shiftMonth(month, 1) + '-01';
    const days = Number(shift(next, -1).slice(-2));
    return Array.from({ length: days }, (_, index) => shift(month + '-01', index));
  };
  const toolbar = `<div class="toolbar timeline">
    <button class="quiet" data-action="prior-period" aria-label="${yearly ? '上一年' : '上個月'}">‹</button>
    <strong>${year} 年${yearly ? '' : ' ' + Number(month.slice(5)) + ' 月'}</strong>
    <button class="quiet" data-action="next-period" aria-label="${yearly ? '下一年' : '下個月'}">›</button>
    <button class="quiet" data-action="current-month">回本月</button>
    <button class="quiet ${yearly ? 'selected' : ''}" data-action="future-mode" aria-pressed="${yearly}">${yearly ? '月份日曆' : '全年總覽'}</button>
  </div>`;
  if (yearly) {
    const months = Array.from({ length: 12 }, (_, index) => shiftMonth(year + '-01', index));
    return toolbar + `<div class="months">${months.map((key, index) => {
      const days = monthDays(key);
      const plans = monthPlans(key).length;
      const daysWithItems = days.filter(day => onDay(day).length || recurringOn(rules, day).length).length;
      return `<button type="button" class="day year-month" data-action="open-month" data-month="${key}">
        <strong>${index + 1} 月</strong><small>${daysWithItems} 天有安排 · ${plans} 筆月規劃</small>
      </button>`;
    }).join('')}</div>`;
  }
  const days = monthDays(month);
  const todayInMonth = state.day.startsWith(month + '-');
  const selected = days.includes(futureDay) ? futureDay : todayInMonth ? state.day : days[0];
  const blanks = new Date(days[0] + 'T00:00:00Z').getUTCDay();
  const plans = monthPlans(month);
  const rows = days.map(day => {
    const records = onDay(day);
    const recurring = recurringOn(rules, day);
    const count = records.length + recurring.length;
    const names = [...records.map(item => item.title), ...recurring.map(({ rule }) => rule.title)];
    return `<button type="button" class="month-date ${day === state.day ? 'is-today' : ''}" data-action="select-month-day"
      data-day="${day}" aria-pressed="${day === selected}" aria-label="${dateLabel(day)}${count ? '，' + count + ' 筆' : ''}">
      <span>${Number(day.slice(-2))}</span>
      ${count ? `<span class="month-count">${count} 筆</span><small class="month-name">${escape(names[0])}</small>` : ''}
    </button>`;
  });
  const dailyEntries = onDay(selected);
  const recurring = recurringList(selected);
  return toolbar + `<div class="month-grid" aria-label="${year} 年 ${Number(month.slice(5))} 月日曆">
    ${[...'日一二三四五六'].map(day => `<div class="month-weekday">週${day}</div>`).join('')}
    ${'<span aria-hidden="true"></span>'.repeat(blanks)}${rows.join('')}
  </div>
  <section class="panel spaced"><div class="toolbar"><h2>${dateLabel(selected)}</h2>
    <button class="quiet" data-action="new-day" data-day="${selected}">＋ 新增事件</button></div>
    ${(dailyEntries.length ? entryList(dailyEntries, '') : '') + recurring || empty('當天沒有安排。')}
  </section>
  <section class="panel spaced"><div class="toolbar"><h2>本月規劃</h2>
    <button class="quiet" data-action="new-month" data-month="${month}">＋ 新增月規劃</button></div>
    ${entryList(plans, '目前沒有只指定月份的規劃。')}
  </section>`;
}

function recurringList(day, today = false, rules = state.rules || []) {
  const occurrences = recurringOn(rules, day);
  if (!occurrences.length) return '';
  const rows = occurrences.map(({ rule, id, time }) => {
    const status = state.marks?.[id];
    const buttons = today && rule.kind === 'routine' ? (status
      ? '<button class="quiet" data-action="recurring-mark" data-status="">復原</button>'
      : '<button class="quiet" data-action="recurring-mark" data-status="done">完成</button><button class="quiet" data-action="recurring-mark" data-status="skip">略過</button>') : '';
    const label = rule.kind === 'birthday' ? '生日 · ' + shortDate(day) : time;
    return `<li class="entry" data-occurrence="${id}">
      <button class="entry-main" data-action="edit-rule" data-id="${rule.id}">
        <strong>${escape(rule.title)}</strong><small>${label}${status ? ' · ' + (status === 'done' ? '已完成' : '已略過') : ''}</small>
      </button>${buttons}</li>`;
  }).join('');
  const list = `<ul class="entries">${rows}</ul>`;
  return today ? `<section class="panel"><h2>今日日常與生日</h2>${list}</section>` : list;
}

function routineGoals(rules, { history = false, onlyQuota = false } = {}) {
  const cards = rules.filter(rule => rule.kind === 'routine' && (!onlyQuota || rule.frequency === 'quota')).map(rule => {
    const marks = state.routineCounts?.[rule.id] || [];
    const weeks = routineWeeks(rule, marks, state.day);
    const { done, target, percent } = weeks.at(-1);
    const quota = rule.frequency === 'quota';
    const timing = quota ? '每週自選時間' : ({
      daily: '每天', weekly: rule.days.map(day => '週' + '日一二三四五六'[day]).join('、'),
      monthly: '每月 ' + rule.days.join('、') + ' 日'
    })[rule.frequency] + ' · ' + rule.times.join('、');
    const countToday = marks.filter(day => day === state.day).length;
    const unit = rule.targetUnit === 'days' ? '天' : '次';
    const label = target ? `${done} / ${target} ${unit} · ${percent}%` : `${done} ${unit} · ${rule.paused ? '已暫停' : '本週無排程'}`;
    const controls = quota && !rule.paused ? `<div class="routine-controls">
      <button class="quiet" data-action="routine-count" data-id="${rule.id}" data-change="1" ${unit === '天' && countToday ? 'disabled' : ''} aria-label="${unit === '天' ? '今天完成' : '記一次'} ${escape(rule.title)}">${unit === '天' ? (countToday ? '✓ 今天已完成' : '＋ 今天完成') : '＋ 記一次'}</button>
      <button class="quiet" data-action="routine-count" data-id="${rule.id}" data-change="-1" ${countToday ? '' : 'disabled'} aria-label="撤銷一次 ${escape(rule.title)}">撤銷一次</button>
    </div>` : '';
    return `<article class="routine-goal">
      <button class="entry-main" data-action="edit-rule" data-id="${rule.id}"><strong>${escape(rule.title)}</strong><small>${escape(timing)}${rule.paused ? ' · 已暫停' : ''}</small></button>
      <p>${label}</p>
      ${target ? `<progress value="${Math.min(done, target)}" max="${target}" aria-label="本週目標完成度"></progress>` : ''}
      ${controls}
      ${history ? `<details id="routine-history-${rule.id}"><summary>近 8 週完成率</summary>
        <ul class="routine-history">${weeks.map(week => `<li><span>${shortDate(week.start)} 起</span>
          <progress value="${Math.min(week.percent || 0, 100)}" max="100" aria-label="${shortDate(week.start)} 完成率"></progress>
          <span>${week.percent == null ? '—' : week.done + '/' + week.target + ' · ' + week.percent + '%'}</span></li>`).join('')}</ul>
      </details>` : ''}
    </article>`;
  });
  if (!cards.length) return '';
  const content = `<div class="routine-goal-list">${cards.join('')}</div>`;
  return onlyQuota ? `<details id="home-goals" class="panel home-fold" data-home-fold ${homePanelOpen('home-goals')}><summary><h2>本週日常目標 <span>週日到週六</span></h2></summary><div class="home-fold-body">${content}</div></details>`
    : `<section class="panel spaced"><h2>本週日常目標 <span>週日到週六</span></h2>${content}</section>`;
}

let healthRows = null;
let healthLoading = false;
let healthLoadError = '';
let healthMetric = 'weight';
const healthEditor = $('#health-editor');
const healthForm = $('#health-form');
const healthDay = healthForm.elements.day;
const healthPhoto = healthForm.elements.photo;
const healthFeedback = $('#health-feedback');
const healthRead = $('#health-read');
const healthDelete = $('#health-delete');
const healthClose = $('#health-close');
let healthBusy = false;
let editedHealthReading = null;
$('#health-values').innerHTML = Object.entries(healthMetrics).map(([name, { label, unit, max }]) =>
  `<label>${label}${unit ? '（' + unit + '）' : ''}<input name="${name}" type="number" min="${name === 'weight' ? '.01' : 0}" max="${max}" step="any" inputmode="decimal"></label>`).join('');

async function loadHealth() {
  if (healthLoading) return;
  healthLoading = true;
  healthLoadError = '';
  try {
    healthRows = await request('health-readings');
  } catch (error) {
    healthLoadError = error.message;
  } finally {
    if (location.hash === '#health') render();
    healthLoading = false;
  }
}

function healthChart() {
  const { label, unit } = healthMetrics[healthMetric];
  const data = healthRows.filter(row => row.values[healthMetric] != null).slice(0, 30).reverse();
  if (!data.length) return empty('這項數值還沒有紀錄。');
  const values = data.map(row => row.values[healthMetric]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const dateX = day => Date.parse(day + 'T00:00:00Z');
  const first = dateX(data[0].day);
  const last = dateX(data.at(-1).day);
  const points = data.map((row, index) => [
    last === first ? 160 : 18 + (dateX(row.day) - first) / (last - first) * 284,
    low === high ? 67 : 114 - (values[index] - low) / (high - low) * 94
  ]);
  return `<figure class="health-chart">
    <svg viewBox="0 0 320 132" role="img" aria-label="${label}歷史趨勢圖">
      <polyline points="${points.map(point => point.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" />
      ${points.map(([x, y], index) => `<circle cx="${x}" cy="${y}" r="3.6" fill="currentColor"><title>${data[index].day} · ${values[index]} ${unit}</title></circle>`).join('')}
    </svg>
    <figcaption><span>${data[0].day}</span><strong>最新 ${values.at(-1)} ${unit}</strong><span>${data.at(-1).day}</span></figcaption>
    ${low !== high ? `<small>範圍 ${low}–${high} ${unit}</small>` : ''}
  </figure>`;
}

function healthView() {
  return `<div class="toolbar"><button class="primary" data-action="new-health">＋ 新增量測</button>
    <button class="quiet" data-action="refresh-health">重新整理</button></div>
    ${healthLoadError ? `<p role="alert">${escape(healthLoadError)}</p>` : ''}
    ${healthRows ? `<section class="panel spaced"><h2>量測趨勢 <span>最近 30 筆</span></h2>
      <div class="toolbar" role="group" aria-label="量測指標">${Object.entries(healthMetrics).map(([key, { label }]) =>
        `<button class="quiet ${healthMetric === key ? 'selected' : ''}" data-action="health-metric" data-metric="${key}" aria-pressed="${healthMetric === key}">${label}</button>`).join('')}</div>
      ${healthChart()}</section>
      <section class="panel spaced"><h2>歷史紀錄</h2>${healthRows.length ? `<ul class="entries">${healthRows.map(row =>
        `<li class="entry"><button class="entry-main" data-action="edit-health" data-day="${row.day}"><strong>${row.day}</strong>
          <small>${Object.entries(healthMetrics).filter(([key]) => row.values[key] != null).map(([key, metric]) =>
            `${metric.label} ${row.values[key]}${metric.unit}`).join(' · ')}</small></button></li>`).join('')}</ul>` : empty('尚未新增量測。')}</section>` :
      healthLoadError ? '' : '<p role="status">載入量測紀錄中…</p>'}`;
}

function openHealth(row) {
  editedHealthReading = row || null;
  healthForm.reset();
  healthDay.max = state.day;
  healthDay.value = row?.day || state.day;
  healthDay.readOnly = Boolean(row);
  healthDelete.hidden = !row;
  healthFeedback.textContent = '';
  for (const name of Object.keys(healthMetrics)) healthForm.elements[name].value = row?.values[name] ?? '';
  healthEditor.showModal();
}

async function healthAction(callback) {
  if (healthBusy) return;
  healthBusy = true;
  for (const button of healthForm.querySelectorAll('button')) button.disabled = true;
  healthFeedback.textContent = '';
  try {
    await callback();
  } catch (error) {
    healthFeedback.textContent = error.message;
  } finally {
    healthBusy = false;
    for (const button of healthForm.querySelectorAll('button')) button.disabled = false;
  }
}

healthClose.onclick = () => healthEditor.close();
healthEditor.addEventListener('cancel', event => {
  if (healthBusy) event.preventDefault();
});
healthRead.onclick = () => void healthAction(async () => {
  const file = healthPhoto.files[0];
  if (!file || !file.type.startsWith('image/') || file.size > 20000000) throw new Error('請選擇 20 MB 以內的圖片。');
  healthFeedback.textContent = '正在用電腦上的本地 AI 辨識…';
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('無法開啟這張圖片。請改用 JPG 或 PNG 截圖。');
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const image = canvas.toDataURL('image/jpeg', .9).split(',')[1];
  const { values } = await request('health-photo', { image });
  for (const name of Object.keys(healthMetrics)) healthForm.elements[name].value = values[name] ?? '';
  if (!healthDay.readOnly) healthDay.value = '';
  healthFeedback.textContent = '請核對辨識結果並自行填寫量測日期，再儲存。';
});
healthForm.onsubmit = event => {
  event.preventDefault();
  void healthAction(async () => {
    let version = editedHealthReading?.version || 0;
    if (!healthDay.readOnly) {
      const rows = await request('health-readings');
      const existing = rows.find(row => row.day === healthDay.value);
      if (existing) {
        if (!confirm('這天已有量測紀錄，要覆蓋嗎？')) return;
        version = existing.version;
      }
    }
    const values = Object.fromEntries(Object.keys(healthMetrics).flatMap(name => {
      const value = healthForm.elements[name].value;
      return value === '' ? [] : [[name, Number(value)]];
    }));
    await request('health-readings', { day: healthDay.value, values, version });
    healthEditor.close();
    await loadHealth();
  });
};
healthDelete.onclick = () => {
  if (!confirm('確定刪除這筆健康紀錄？')) return;
  void healthAction(async () => {
    await request('health-readings', { day: healthDay.value, version: editedHealthReading.version, remove: true });
    healthEditor.close();
    await loadHealth();
  });
};

function routinesView() {
  const rules = state.rules || [];
  return `<div class="toolbar">
    <button class="quiet selected" data-action="new-routine">＋ 新增日常</button>
    <button class="quiet" data-action="new-birthday">＋ 新增生日</button>
  </div>
  ${routineGoals(rules, { history: true })}
  ${recurringList(state.day, true, rules.filter(rule => rule.kind === 'routine'))}
  ${[['birthday', '生日']].map(([kind, label]) => {
    const rows = rules.filter(rule => rule.kind === kind).map(rule => {
      const timing = kind === 'birthday' ? rule.monthDay.replace('-', '/') + ' · 每年' :
        ({ daily: '每天', weekly: rule.days.map(day => '週' + '日一二三四五六'[day]).join('、'),
          monthly: '每月 ' + rule.days.join('、') + ' 日' })[rule.frequency] + ' · ' + rule.times.join('、');
      return `<li class="entry"><button class="entry-main" data-action="edit-rule" data-id="${rule.id}">
        <strong>${escape(rule.title)}</strong><small>${escape(timing)}${rule.paused ? ' · 已暫停' : ''}</small>
      </button></li>`;
    }).join('');
    return `<section class="panel spaced"><h2>${label}</h2>${rows ? `<ul class="entries">${rows}</ul>` : empty('目前沒有設定。')}</section>`;
  }).join('')}`;
}

let notesQuery = '';
function notesResults() {
  const terms = notesQuery.trim().toLocaleLowerCase().split(/\s+/);
  return [['J', '日誌'], ['N', '筆記']].map(([type, title]) => {
    const entries = state.items.filter(item => !item.archived && (type==='N'?['N','I','R'].includes(item.type):item.type===type) &&
      terms.every(term => [item.title, item.notes].some(value => value.toLocaleLowerCase().includes(term))));
    return `<section class="panel spaced"><h2>${title}</h2>${entryList(entries, '沒有符合的記錄。', false, (a, b) => byTime(b, a))}</section>`;
  }).join('');
}

function notesView() {
  return `<div class="toolbar notes-toolbar"><button type="button" class="quiet" data-product="review">每日／每週回顧</button>
    <button class="quiet selected" data-action="new-journal">＋ 新增日誌</button>
    <button class="quiet" data-action="new-note">＋ 新增筆記</button>
    <input id="notes-search" type="search" value="${escape(notesQuery)}" aria-label="搜尋日誌與筆記" placeholder="搜尋標題與內容">
  </div><div id="notes-results">${notesResults()}</div>`;
}

let meetingFilter = '';
function meetingsView() {
  const entries = state.items.filter(item => item.type === 'A' && !item.archived &&
    (!meetingFilter || (item.meetingKind ?? 'meeting') === meetingFilter));
  const filters = [['', '全部'], ...Object.entries(meetingKinds).map(([id, kind]) => [id, kind.label])];
  return `<div class="toolbar" role="group" aria-label="篩選紀錄類別">${filters.map(([id, label]) =>
    `<button class="quiet ${meetingFilter === id ? 'selected' : ''}" data-action="meeting-filter" data-kind="${id}" aria-pressed="${meetingFilter === id}">${label}</button>`).join('')}</div>
    <div class="toolbar">${Object.entries(meetingKinds).map(([k,v])=>`<button class="quiet" type="button" data-action="new-meeting" data-kind="${k}">＋ 新增${v.label}紀錄</button>`).join('')}</div>
    <section class="panel spaced">${entryList(entries, '尚未新增會議紀錄。', false, (a, b) => byTime(b, a))}</section>`;
}

let aiStatusMessage = '';
let pushFeedback = '', subscribing = false;
function pushProgress(text) { pushFeedback = text; const el = $('#push-feedback'); if (el) el.textContent = text; }
function alertView() {
  const settings = state.settings;
  const pushText = state.pushDevice === device ? '這台是主要接收裝置。' :
    state.pushDevice ? '目前由另一台裝置接收系統推播。' : '尚未指定主要接收裝置。';
  return `<div class="alert-grid">
    <section class="panel spaced"><h2>提醒時間 <span>台北時間</span></h2>
      <form id="settings">
        <label>每日摘要<input name="daily" type="time" value="${settings.daily}"></label>
        <label>未完成事項<input name="review" type="time" value="${settings.review}"></label>
        <label>週日行程與未來規劃<input name="weekly" type="time" value="${settings.weekly}"></label>
        <p class="muted">將時間清空即可停用該類提醒。</p><p id="settings-draft-status" class="muted" role="status"></p><button class="primary">儲存提醒</button>
        <button type="button" class="quiet" data-action="settings-reset">載入已儲存設定</button>
      </form>
    </section>
    <section class="panel spaced"><h2>系統推播</h2><p class="muted">${state.pushKey ? pushText : '這個服務尚未啟用背景推播。提醒會顯示在下方紀錄。'}</p>
      ${notificationPanel(pushFeedback)}
      ${window.JournalAndroid ? '<p class="muted">Android App 使用原生提醒，不需要建立瀏覽器推播訂閱。</p>' : ''}
      <div class="toolbar"><button class="quiet" data-action="subscribe" ${subscribing || (!state.pushKey && !window.JournalAndroid) ? 'disabled' : ''}>${subscribing ? '設定中…' : window.JournalAndroid ? '開啟 Android 提醒' : '用這台接收'}</button>
      <button class="quiet" data-action="push-test" ${state.pushDevice === device || window.JournalAndroid ? '' : 'disabled'}>${window.JournalAndroid ? '測試提醒' : '測試推播'}</button></div>
    </section>
  </div>
  ${runtimePanel()}<section class="panel spaced"><h2>本地 AI 連線檢查</h2>
    <p class="muted">${state.localAI ? '已設定模型 ' + escape(state.aiModel || '') : '尚未啟用，請先設定 Ollama 模型。'}</p>
    <button class="quiet" data-action="ai-status">測試 AI 連線</button>
    <p id="ai-status-result" role="status">${escape(aiStatusMessage)}</p>
  </section>
  <section class="panel spaced"><h2>提醒紀錄</h2>
    ${state.notices.length ? `<ul class="entries">${state.notices.map(notice => `<li class="notice"><strong>${escape(notice.title)}</strong><small>${escape(notice.body)}</small>
      <small>${escape(deliveryState(notice.delivery))}
      ${notice.delivery?.attempts ? ' · 已嘗試 ' + notice.delivery.attempts + ' 次' : ''}</small>
      ${notice.delivery?.error ? `<small>${escape(notice.delivery.error)}</small>` : ''}
      ${notice.createdAt ? `<small>建立時間：${escape(new Date(notice.createdAt).toLocaleString('zh-TW',{hour12:false}))}</small>` : ''}
      ${['queued','waiting'].includes(notice.delivery?.status) && notice.delivery.nextAt ? `<small>下次重試：${escape(new Date(notice.delivery.nextAt).toLocaleString('zh-TW',{hour12:false}))}</small>` : ''}
      ${['failed', 'waiting', 'queued'].includes(notice.delivery?.status) ? `<button class="quiet" data-action="retry-notice" data-notice="${escape(notice.id)}">重新發送</button>` : ''}</li>`).join('')}</ul>` : empty('目前沒有到時間的提醒。')}
  </section>${productPanel(state)}${androidPanel()}${offlinePanel()}${backupPanel()}`;
}

const recurringEditor = $('#recurring-editor');
const recurringForm = $('#recurring-form');
addNumericFields(recurringForm);
const recurringClose = $('#recurring-close');
const deleteRule = $('#delete-rule');
const numbers = (length, first = 1) => Array.from({ length }, (_, index) => first + index);
const padDate = number => String(number).padStart(2, '0');
let ruleDraft;
recurringForm.querySelector('.weekday-options').innerHTML = [...'日一二三四五六'].map((day, index) =>
  `<label><input name="weekday" type="checkbox" value="${index}">週${day}</label>`).join('');
recurringForm.elements.birthdayMonth.innerHTML = numbers(12).map(number =>
  `<option value="${padDate(number)}">${number} 月</option>`).join('');

function syncRecurringFields() {
  const fields = recurringForm.elements;
  const isBirthday = ruleDraft.kind === 'birthday';
  const monthly = !isBirthday && fields.frequency.value === 'monthly';
  const quota = !isBirthday && fields.frequency.value === 'quota';
  $('#routine-target').hidden = !quota;
  fields.target.disabled = !quota;
  fields.targetUnit.disabled = !quota;
  fields.target.max = fields.targetUnit.value === 'days' ? 7 : 99;
  $('#routine-times').hidden = isBirthday || quota;
  $('#recurring-time-hint').hidden = isBirthday || quota;
  $('#recurring-weekdays').hidden = isBirthday || fields.frequency.value !== 'weekly';
  $('#recurring-monthdays').hidden = !monthly;
  $('#monthdays-hint').hidden = !monthly;
  if (!isBirthday) return;
  const selected = Number(fields.birthdayDay.value) || 1;
  const last = new Date(Date.UTC(2000, Number(fields.birthdayMonth.value), 0)).getUTCDate();
  fields.birthdayDay.innerHTML = numbers(last).map(number =>
    `<option value="${padDate(number)}">${number} 日</option>`).join('');
  fields.birthdayDay.value = padDate(Math.min(selected, last));
}

function openRule(kind, rule) {
  ruleDraft = rule ?? { id: uuid(), version: 0, kind };
  const fields = recurringForm.elements;
  const isBirthday = kind === 'birthday';
  $('#recurring-title').textContent = (rule ? '編輯' : '新增') + (isBirthday ? '生日' : '日常');
  deleteRule.hidden = !rule;
  recurringForm.reset();
  syncNumericFields(recurringForm, true);
  fields.title.value = rule?.title || '';
  fields.frequency.value = rule?.frequency || 'daily';
  fields.target.value = rule?.target ?? 4;
  fields.targetUnit.value = rule?.targetUnit || 'times';
  fields.monthdays.value = rule?.frequency === 'monthly' ? rule.days.join('、') : '';
  for (const checkbox of recurringForm.querySelectorAll('[name="weekday"]')) {
    checkbox.checked = rule?.frequency === 'weekly' && rule.days.includes(Number(checkbox.value));
  }
  fields.times.value = rule?.times.join('、') || '';
  const [month, day] = (rule?.monthDay || state.day.slice(5)).split('-');
  fields.birthdayMonth.value = month;
  fields.birthdayTime.value = rule?.times[0] || '09:00';
  fields.lead.value = String(rule?.lead ?? 0);
  fields.paused.checked = rule?.paused || false;
  recurringForm.querySelectorAll('[data-routine]').forEach(element => { element.hidden = isBirthday; });
  recurringForm.querySelector('[data-birthday]').hidden = !isBirthday;
  syncRecurringFields();
  fields.birthdayDay.value = day;
  $('#recurring-error').textContent = '';
  recurringEditor.showModal();
  fields.title.focus();
}

const splitOptions = value => value.trim().split(/[、，,\s]+/).filter(Boolean);
recurringForm.elements.frequency.onchange = syncRecurringFields;
recurringForm.elements.targetUnit.onchange = syncRecurringFields;
recurringForm.elements.birthdayMonth.onchange = syncRecurringFields;
recurringClose.onclick = () => recurringEditor.close();
recurringEditor.addEventListener('cancel', event => {
  if (recurringClose.disabled) event.preventDefault();
});
recurringForm.onsubmit = async event => {
  event.preventDefault();
  if (!applyNumericFields(recurringForm)) return;
  const fields = recurringForm.elements;
  const submit = recurringForm.querySelector('footer .primary');
  if (submit.disabled) return;
  const frequency = fields.frequency.value;
  const monthdays = frequency === 'monthly' ? splitOptions(fields.monthdays.value.normalize('NFKC')) : [];
  if (ruleDraft.kind === 'routine' && monthdays.some(day => !/^\d{1,2}$/.test(day))) {
    $('#recurring-error').textContent = '每月日期請填 1 到 31 的整數，例如 1、15、28。';
    return;
  }
  const days = frequency === 'weekly' ? new FormData(recurringForm).getAll('weekday').map(Number) : monthdays.map(Number);
  const schedule = ruleDraft.kind === 'birthday'
    ? { monthDay: fields.birthdayMonth.value + '-' + fields.birthdayDay.value, lead: Number(fields.lead.value), times: [fields.birthdayTime.value] }
    : { frequency, days, target: frequency === 'quota' ? Number(fields.target.value) : undefined,
        targetUnit: frequency === 'quota' ? fields.targetUnit.value : undefined,
        times: frequency === 'quota' ? [] : splitOptions(fields.times.value).map(value => parseNumericTime(value) || value) };
  submit.disabled = recurringClose.disabled = deleteRule.disabled = true;
  try {
    await request('recurring', { ...ruleDraft, ...schedule, title: fields.title.value, paused: fields.paused.checked });
    recurringEditor.close();
    await refreshAfterWrite();
  } catch (error) {
    $('#recurring-error').textContent = error.message;
  } finally {
    submit.disabled = recurringClose.disabled = deleteRule.disabled = false;
  }
};

async function refreshAfterWrite() {
  revision++;
  // A refresh that began before the write discards its stale response.
  if (syncing) {
    setTimeout(refresh, 300);
    return;
  }
  await refresh();
}

async function moveToTrash(record, category, dialog, errorBox) {
  const buttons = [...dialog.querySelectorAll('button:not(:disabled)')];
  if (!buttons.length) return;
  for (const button of buttons) button.disabled = true;
  errorBox.textContent = '';
  dialog.dataset.deleting = '';
  try {
    await request('trash', { id: record.id, version: record.version, category, deleted: true });
    if (dialog === editor) entryDraft.clear();
    dialog.close();
    $('#message').textContent = '已移到垃圾桶，可以在捕捉箱復原。';
    await refreshAfterWrite();
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    delete dialog.dataset.deleting;
    for (const button of buttons) button.disabled = false;
  }
}
deleteRule.onclick = () => moveToTrash(ruleDraft, 'rule', recurringEditor, $('#recurring-error'));
deleteEntry.onclick = () => moveToTrash(draft, 'item', editor, $('#editor-error'));

const overdueKey = () => agenda(state.items, state.day).overdue.map(item => item.id).join(',');

function render(resetTimelineId) {
  if (!state) return;
  renderAfterSettingsEdit = false;
  renderedOverdue = overdueKey();
  const tab = !compact && Object.hasOwn(titles, location.hash.slice(1)) ? location.hash.slice(1) : 'today';
  document.querySelectorAll('nav a').forEach(link => {
    if (link.hash === '#' + tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  $('#date-label').textContent = dateLabel(state.day);
  $('#home-settings-open').hidden = compact || tab !== 'today';
  $('#page-title').textContent = titles[tab];
  $('#voice-add').hidden = compact || !['today', 'inbox', 'notes', 'finance','projects','calendar','week','routines'].includes(tab);
  $('#add').hidden = ['health', 'meetings', 'tasks', 'glossary', 'finance'].includes(tab);
  const view = $('#view');
  const compactScroll = compact ? view.scrollTop : 0;
  const expanded = [...view.querySelectorAll('details[id][open]')].map(section => section.id);
  const timelineScroll = new Map([...view.querySelectorAll('.project-timeline[open] .timeline-track')]
    .map(track => [track.parentElement.id, track.scrollLeft]));
  view.innerHTML = { today: todayView, inbox: inboxView, projects: projectsView, week: weekView, future: futureView,
    calendar: () => calendarUI.view(), finance: financeView, alerts: alertView, routines: routinesView, notes: notesView, meetings: meetingsView,
    tasks: () => '<div id="task-list"><p class="muted">正在載入任務…</p></div>', health: healthView, glossary: glossaryView }[tab]();
  if (tab === 'glossary') void glossaryUI.load();
  if (tab === 'finance') void financeUI.load();
  if (tab === 'tasks') void taskUI.load();
  if (['alerts', 'tasks'].includes(tab)) void statusUI.refresh();
  if(tab==='alerts')void backupUI.updateStatus();
  if (tab === 'health' && healthRows === null && !healthLoading) void loadHealth();
  const settingsForm = view.querySelector('#settings');
  if (settingsForm) {
    addNumericFields(settingsForm);
    settingsForm.dataset.version = settingsDraft?.version ?? state.settingsVersion;
    if (settingsDraft) {
      for (const [name, value] of Object.entries(settingsDraft.values || settingsDraft)) {
        if (settingsForm.elements[name]) settingsForm.elements[name].value = value;
      }
      $('#settings-draft-status').textContent = '已恢復此裝置尚未儲存的提醒設定。';
    }
  }
  for (const id of expanded) {
    const section = document.getElementById(id);
    if (section) section.open = true;
  }
  if (compact) view.scrollTop = compactScroll;
  for (const [id, left] of timelineScroll) {
    if (id === resetTimelineId) continue;
    const track = document.getElementById(id)?.querySelector('.timeline-track');
    if (track) track.scrollLeft = left;
  }
}

const scheduleHints = {
  T: '預計哪天、幾點做，可提早開始。未設期限時，排程跨日仍未完成會列為逾期。',
  E: '設定事件開始日期與時間；課程、會議及固定行程的時間待定可留空。',
  J: '填寫日誌記錄的日期，時間可留白。'
};

function syncFields() {
  const fields = form.elements;
  $('#polish-notes').hidden = !state.localAI;
  const canReview = state.localAI && fields.type.value === 'J';
  journalAI.hidden = !canReview;
  if (!canReview) journalAIResult.hidden = true;
  for (const button of quickTypes.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.type === fields.type.value));
  }
  const type = fields.type.value;
  const isTask = type === 'T',isHabit=type==='D';
  $('#entry-habit').hidden=!isHabit;$('#entry-note-kind').hidden=type!=='N';
  for(const f of $('#entry-habit').querySelectorAll('[name]'))f.disabled=!isHabit;
  const quota=fields.habitFrequency.value==='quota';
  for(const element of form.querySelectorAll('[data-habit-quota]'))element.hidden=!quota;
  for(const element of form.querySelectorAll('[data-habit-days]'))element.hidden=fields.habitFrequency.value!=='monthly';
  $('#entry-habit-weekdays').hidden=fields.habitFrequency.value!=='weekly';
  fields.habitTarget.max=fields.habitUnit.value==='days'?7:99;fields.habitTarget.disabled=fields.habitUnit.disabled=!isHabit||!quota;
  fields.time.closest('label').hidden=isHabit||['N','J','P'].includes(type);
  fields.date.closest('label').hidden=type==='N';
  $('#schedule-hint').hidden=isHabit||type==='N';
  if(isHabit)fields.date.closest('label').firstChild.textContent='開始日期';
  const fixedTask=isTask&&fields.eventRepeat.checked;
  $('#end-series').hidden=!(draft?.version&&fixedTask);$('#end-series').textContent=draft?.status==='done'?'重新啟用整組':'結束整組';
  $('#entry-occurrence-summary').hidden=!fixedTask;
  $('#entry-occurrence-summary').textContent=fixedTask?`已完成 ${(draft?.occurrenceDone||[]).length} 次${draft?.occurrenceDone?.length?' · 最近：'+draft.occurrenceDone.slice(-5).join('、'):''}。完成本次不會結束後續安排。`:'';
  fields.status.querySelector('[value=done]').disabled=fixedTask&&draft?.status!=='done';

  const isEventType=['E','T'].includes(type);
  fields.date.closest('label').firstChild.textContent=isEventType||isHabit?'開始日期':'排程日期';fields.time.closest('label').firstChild.textContent=isEventType?'開始時間':'排程時間';
  $('#entry-event-schedule').hidden=!isEventType;
  if(isEventType&&!['event','class','meeting'].includes(fields.eventKind.value))fields.eventKind.value='event';
  fields.eventKind.disabled=fields.endTime.disabled=fields.eventRepeat.disabled=!isEventType;
  const repeating=isEventType&&fields.eventRepeat.checked;
  $('#entry-event-repeat').hidden=!repeating;fields.eventUntil.disabled=!repeating;
  for(let n=0;n<7;n++)fields['recDay'+n].disabled=!repeating;

  $('#entry-next-label').textContent = isTask ? '下次從哪裡繼續' : '下一步';
  fields.next.placeholder = isTask ? '例如：從右邊第二格抽屜開始' : '';
  $('#entry-progress').hidden = !isTask||fixedTask;
  fields.trackProgress.disabled = !isTask||fixedTask;
  const tracking = isTask && !fixedTask && fields.trackProgress.checked;
  $('#entry-progress-fields').hidden = !tracking;
  for (const key of ['progressDone', 'progressTotal', 'progressUnit']) fields[key].disabled = !tracking;
  fields.progressDone.required = fields.progressTotal.required = tracking;
  updateProgressPreview();
  const hasStatus = isTask || type === 'P';
  const hasScheduleReminder = ['C', 'T', 'E', 'P', 'M'].includes(type);
  const fieldVisibility = {
    status: hasStatus,
    parentId: isTask || type === 'N',
    priority: isTask || type==='P',
    next: ['C', 'T', 'P'].includes(type),
    month: !fields.date.value && (['C', 'T', 'E', 'P', 'I', 'M'].includes(type) || Boolean(fields.month.value)),
    remind: hasScheduleReminder,
    focus: isTask
  };
  for (const [name, visible] of Object.entries(fieldVisibility)) fields[name].closest('label').hidden = !visible;
  form.classList.toggle('journal-entry', type === 'J');
  form.classList.toggle('entry-without-status', !hasStatus);
  fields.status.disabled = !hasStatus;
  quickSchedule.hidden = editor.dataset.quick!=='true' || (!isTask && type !== 'E');
  for (const button of quickSchedule.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(fields.date.value === shift(state.day, Number(button.dataset.offset))));
  }
  for (const element of form.querySelectorAll('[data-deadline]')) element.hidden = !isTask;
  fields.dueDate.disabled = !isTask;
  fields.dueTime.disabled = !isTask || !fields.dueDate.value;
  fields.dueRemind.disabled = fields.dueTime.disabled;
  const purpose = scheduleHints[type] || '設定這筆記錄要顯示在哪一天。時間可留白。';
  $('#schedule-hint').textContent = purpose + (hasScheduleReminder ? ' 排程提醒須先填時間。' : '');
  fields.focus.disabled = fields.type.value !== 'T' || fields.date.value !== state.day || fields.status.value === 'done';
  if (fields.focus.disabled) fields.focus.checked = false;
  fields.time.disabled = !fields.date.value;
  if (fields.time.disabled) fields.time.value = '';
  fields.remind.disabled = !fields.time.value;
  if (fields.remind.disabled) fields.remind.value = '';
  fields.parentId.disabled = !['T', 'N'].includes(fields.type.value);
  if (fields.parentId.disabled) fields.parentId.value = '';
  if(isHabit){fields.time.disabled=true;fields.remind.disabled=true;}
  syncNumericFields(form);
  renderEditorProjectItems();
}
form.onchange = syncFields;
function progressFromForm() {
  const fields = form.elements;
  return fields.type.value === 'T' && fields.trackProgress.checked
    ? { done: fields.progressDone.value.trim() === '' ? NaN : Number(fields.progressDone.value),
        total: fields.progressTotal.value.trim() === '' ? NaN : Number(fields.progressTotal.value), unit: fields.progressUnit.value }
    : null;
}
function updateProgressPreview() {
  const out = $('#entry-progress-preview');
  if (form.elements.type.value !== 'T' || !form.elements.trackProgress.checked) { out.textContent = '未設定數量時，以任務完成狀態計算專案進度。'; return; }
  try {
    const value = { type: 'T', status: form.elements.status.value, progress: progressFromForm() };
    const normalized = normalizeEntryProgress(value);
    out.textContent = taskProgressText({ ...value, ...normalized }) + (normalized.status === 'done' ? ' · 儲存後為完成' : '');
  } catch (error) { out.textContent = error.message; }
}
form.addEventListener('input', event => { if (['progressDone', 'progressTotal', 'progressUnit'].includes(event.target.name)) updateProgressPreview(); });
quickTypes.onclick = event => {
  const button = event.target.closest('button[data-type]');
  if (!button) return;
  form.elements.type.value = button.dataset.type;
  syncFields();
};
quickSchedule.onclick = event => {
  const button = event.target.closest('button[data-offset]');
  if (!button) return;
  form.elements.date.value = shift(state.day, Number(button.dataset.offset));
  form.elements.date.dispatchEvent(new Event('change', { bubbles: true }));
};
const entryDraft = protectDraft({
  form, dialog: editor, namespace: 'entry', status: $('#entry-draft-status'),
  read: () => ({ ...draft, ...Object.fromEntries([...form.elements].filter(field => field.name).map(field =>
    [field.name, field.type === 'checkbox' ? field.checked : field.value])) }),
  apply: saved => {
    draft = saved;
    for (const field of form.elements) {
      if (!field.name) continue;
      if (field.type === 'checkbox') field.checked = Boolean(saved[field.name]);
      else field.value = saved[field.name] ?? '';
    }
    syncFields();
  }
});
function renderEditorProjectItems() {
  const box = $('#entry-project-items');
  const project = form.elements.type.value === 'P'
    ? state.items.find(item => item.id === draft?.id && item.type === 'P')
    : state.items.find(item => item.id === form.elements.parentId.value && item.type === 'P');
  box.hidden = !project;
  if (!project) { box.innerHTML = ''; return; }
  if (form.elements.type.value !== 'P') {
    box.innerHTML = `<button type="button" class="quiet" data-related-id="${project.id}">← 返回專案：${escape(project.title)}</button>`;
    return;
  }
  const buckets = projectBuckets(project.id);
  const progress = projectProgress(state.items, project.id);
  const group = ({ key, label, rows }) => {
    return `<section class="project-bucket" data-project-bucket="${key}"><h4>${label} <span>${rows.length}</span></h4>${rows.length ? `<ul>${rows.map(item => `<li>
      <button type="button" class="project-child" data-related-id="${item.id}">
        <strong>${escape(item.title)}</strong><small>${escape([item.type === 'T' ? statuses[item.status] : '筆記', item.archived ? '已封存' : '', item.date ? '排程 ' + item.date : '', item.dueDate ? deadlineLabel(item) : ''].filter(Boolean).join(' · '))}</small>
        ${taskProgressText(item) ? `<small>${escape(taskProgressText(item))}</small>` : ''}${item.type === 'T' && item.next ? `<small>下次繼續：${escape(item.next)}</small>` : ''}
      </button></li>`).join('')}</ul>` : `<p class="empty">尚無${label}</p>`}</section>`;
  };
  box.innerHTML = `<h3>專案內容總覽 <span>${buckets.reduce((sum, bucket) => sum + bucket.rows.length, 0)}</span></h3>${progress.total ? `<div class="project-progress"><strong>整體完成度 ${progress.percent}%</strong><progress value="${progress.percent}" max="100" aria-label="專案整體完成度 ${progress.percent}%"></progress><small>已完成 ${progress.completed}／${progress.total} 項；各任務等比計算，包含部分進度，筆記及封存不計入。</small></div>` : '<p class="muted">尚無使用中的子任務，新增後顯示整體完成度。</p>'}<p class="muted">點選項目可編輯；已封存的事項也會列出。</p>
    ${buckets.map(group).join('')}
    <div class="toolbar"><button type="button" class="quiet" data-related-new="T" data-project-id="${project.id}">＋ 子任務</button><button type="button" class="quiet" data-related-new="N" data-project-id="${project.id}">＋ 專案筆記</button></div>`;
}
$('#entry-project-items').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  entryDraft.persist();
  if (button.dataset.relatedId) {
    const item = state.items.find(item => item.id === button.dataset.relatedId);
    if (item) openEditor(item);
  } else if (['T', 'N'].includes(button.dataset.relatedNew)) {
    openEditor(null, { type: button.dataset.relatedNew, parentId: button.dataset.projectId });
  }
  editor.scrollTop = 0;
};
function openEditor(item, initial = {}, { quick = false, restoreDraft = true } = {}) {
  syncNumericFields(form, true);
  resetPolish();
  journalReviewRequest++;
  journalAI.disabled = false;
  journalAIResult.hidden = true;
  draft = item ?? { id: uuid(), version: 0, type: 'T', status: 'open', archived: false, ...initial };
  form.elements.type.innerHTML=Object.entries({...captureTypes,...(!captureTypes[draft.type]?{[draft.type]:types[draft.type]||'待分類'}:{})}).map(([key,label])=>`<option value="${key}" ${key==='D'&&draft.version?'disabled':''}>${label}</option>`).join('');
  const options = state.items.filter(project => project.type === 'P' && (!project.archived || project.id === draft.parentId));
  form.elements.parentId.innerHTML = '<option value="">無</option>' + options.map(project => `<option value="${project.id}">${escape(project.title)}</option>`).join('');
  for (const field of form.elements) {
    if (!field.name) continue;
    if (field.type === 'checkbox') field.checked = Boolean(draft[field.name]);
    else field.value = draft[field.name] ?? '';
  }
  form.elements.trackProgress.checked = Boolean(draft.progress);
  form.elements.progressDone.value = draft.progress?.done ?? '0';
  form.elements.progressTotal.value = draft.progress?.total ?? '';
  form.elements.progressUnit.value = draft.progress?.unit ?? '';
  form.elements.habitFrequency.value=draft.habitFrequency||'quota';form.elements.habitTarget.value=draft.habitTarget||5;form.elements.habitUnit.value=draft.habitUnit||'days';form.elements.habitDays.value=draft.habitDays||'';form.elements.habitTimes.value=draft.habitTimes||'';
  form.elements.eventKind.value=draft.eventKind||'event';form.elements.endTime.value=draft.endTime||'';form.elements.eventRepeat.checked=Boolean(draft.recurrence);form.elements.eventUntil.value=draft.recurrence?.until||'';for(let n=0;n<7;n++)form.elements['recDay'+n].checked=draft.recurrence?.days.includes(n)||false;
  quickTypes.hidden=true;editor.dataset.quick=String(quick);
  saveContinue.hidden = !quick;
  openBatch.hidden = !quick;
  entryVoice.reset();
  entryVoiceBox.hidden = !quick;
  syncFields();
  $('#editor-title').textContent = item ? '編輯筆記' : '快速記錄';
  $('#editor-hint').textContent = '';
  $('#voice-source').hidden = true;
  $('#voice-source').open = false;
  $('#voice-source-text').textContent = '';
  $('#voice-corrected').hidden = true;
  $('#voice-corrected').open = false;
  $('#voice-corrected p').textContent = '';
  $('#archive').hidden = !item;
  deleteEntry.hidden = !item;
  $('#archive').textContent = (draft.archived ? '解除封存' : '封存')+(draft.recurrence?'整組':'');deleteEntry.textContent=draft.recurrence?'刪除整組固定行程':'刪除';
  $('#editor-error').textContent = '';
  const source = state.items.find(record => record.id === draft.sourceMeetingId && record.type === 'A');
  $('#entry-meeting-source').hidden = !draft.sourceMeetingId;
  $('#entry-meeting-source').disabled = !source;
  $('#entry-meeting-source').textContent = source ? '開啟來源紀錄 · ' + source.title : '來源紀錄已移至垃圾桶或刪除';
  $('#entry-save-copy').hidden = $('#entry-load-latest').hidden = true;
  entryDraft.begin(item?.id || 'new', { restore: restoreDraft });
  if (!editor.open) editor.showModal();
  form.elements.title.focus();
}

const undoUI = wireUndo({ restore: async action => {
  const latest = await request('state');
  const current = latest.items.find(item => item.id === action.id);
  if (!current || current.version !== action.version) throw new Error('這筆內容後來已被修改或移除，請重新開啟核對；沒有覆蓋目前資料。');
  const patch = { ...action.patch };
  if (patch.focus && latest.items.some(item => item.id !== current.id && item.focus && item.date === latest.day)) patch.focus = false;
  return save({ ...current, ...patch }, { recordUndo: false });
} });
async function save(data, { recordUndo = true } = {}) {
  const previous = state.items.find(item => item.id === data.id);
  data = { ...data, ...normalizeEntryProgress(data, previous), ...normalizeEventSchedule(data, previous) };
  const item = await request('item', data);
  revision++;
  state.items = state.items.filter(existing => existing.id !== item.id).concat(item);
  if (item.focus) {
    for (const other of state.items.filter(existing => existing.id !== item.id && existing.focus && existing.date === item.date)) {
      other.focus = false;
      other.version++;
    }
  }
  render();
  if (recordUndo) {
    const change = undoableChange(previous, item);
    if (change) undoUI.show(change);
    else undoUI.invalidate(item.id);
  }
  return item;
}

const batchEditor = $('#batch-editor');
const batchForm = $('#batch-form');
const batchSave = $('#batch-save');
const batchReview = $('#batch-review');
const batchClose = $('#batch-close');
const batchAI = $('#batch-ai');
const batchVoiceBox = $('#batch-voice');
const batchVoice = wireVoiceInput(batchVoiceBox, batchForm.elements.tasks, batchEditor, '\n');
let batchTasks = [];
let batchProject = null;
const batchList = $('#batch-list');
const batchProjectDetails = $('#batch-project');
const taskDates = [['date', '開始日期', 'date'], ['time', '開始時間', 'time'],
  ['dueDate', '截止日期', 'date'], ['dueTime', '截止時間', 'time']];

function taskSummary(task) {
  const dates = taskDates.filter(([key]) => !task[key]).map(([, label]) => label);
  const start = [task.date, task.time].filter(Boolean).join(' ');
  const deadline = [task.dueDate, task.dueTime].filter(Boolean).join(' ');
  return task.title + (start ? ' · 開始 ' + start : '') + (deadline ? ' · 截止 ' + deadline : '') +
    (dates.length ? ' · 待確認 ' + dates.join('、') : '');
}

function showBatchPreview(tasks, projectName = '', structured = false) {
  batchTasks = tasks.map((task, index) => ({ id: batchTasks[index]?.id || uuid(), ...task }));
  batchProject = projectName ? { id: uuid(), title: projectName } : null;
  batchProjectDetails.hidden = !batchProject;
  batchProjectDetails.open = false;
  $('#batch-project-name').value = projectName;
  batchProjectDetails.querySelector('summary').textContent = '新專案 · ' + projectName;
  $('#batch-count').textContent = batchProject ? `1 個專案 · ${tasks.length} 筆子任務` : `${tasks.length} 筆任務`;
  batchList.innerHTML = structured ? batchTasks.map((task, index) => `<li><details data-task-index="${index}">
    <summary>${escape(taskSummary(task))}</summary>
    <label>任務名稱<input data-key="title" maxlength="160" value="${escape(task.title)}"></label>
    <div class="fields">${taskDates.map(([key, label, type]) => `<label>${label}<input data-key="${key}" type="${type}" value="${escape(task[key])}"></label>`).join('')}</div>
    </details></li>`).join('') : tasks.map(task => `<li>${escape(task.title)}</li>`).join('');
  addNumericFields(batchList);
  $('#batch-preview').hidden = false;
  $('#batch-error').textContent = structured && tasks.some(task => taskDates.some(([key]) => !task[key]))
    ? '要安排哪天、幾點開始與截止？點開「待確認」的任務補填，也可以留白。' : '';
  batchSave.disabled = false;
}

batchList.oninput = event => {
  const details = event.target.closest('[data-task-index]');
  if (!details || !event.target.dataset.key) return;
  const task = batchTasks[Number(details.dataset.taskIndex)];
  task[event.target.dataset.key] = event.target.value;
  details.querySelector('summary').textContent = taskSummary(task);
};
$('#batch-project-name').oninput = event => {
  if (!batchProject) return;
  batchProject.title = event.target.value;
  batchProjectDetails.querySelector('summary').textContent = '新專案 · ' + batchProject.title;
};
function clearBatchPreview() {
  batchTasks = [];
  batchProject = null;
  $('#batch-preview').hidden = true;
  $('#batch-error').textContent = '';
  batchSave.disabled = true;
}
openBatch.onclick = () => {
  entryVoice.reset();
  batchForm.reset();
  clearBatchPreview();
  batchVoiceBox.hidden = false;
  batchVoice.reset();
  batchAI.hidden = !state.localAI;
  batchEditor.showModal();
  batchForm.elements.tasks.focus();
};
batchClose.onclick = () => batchEditor.close();
batchEditor.addEventListener('cancel', event => {
  if (batchClose.disabled) event.preventDefault();
});
batchForm.elements.tasks.oninput = clearBatchPreview;
batchAI.onclick = async () => {
  const textarea = batchForm.elements.tasks;
  if (!textarea.value.trim() || batchClose.disabled) return;
  if (batchVoice.listening()) {
    $('#batch-error').textContent = '請先停止語音輸入，再使用 AI 拆分。';
    return;
  }
  const original = textarea.value;
  batchAI.disabled = batchReview.disabled = batchClose.disabled = textarea.disabled = true;
  clearBatchPreview();
  $('#batch-error').textContent = '正在用本地 AI 整理…';
  try {
    const { tasks, project } = await request('local-ai', { mode: 'plan', text: original });
    if (!tasks.length && !project) throw new Error('找不到可新增的項目，請補充後再試。');
    showBatchPreview(tasks, project, true);
  } catch (error) {
    $('#batch-error').textContent = error.message;
  } finally {
    batchAI.disabled = batchReview.disabled = batchClose.disabled = textarea.disabled = false;
  }
};
batchReview.onclick = () => {
  if (batchVoice.listening()) {
    $('#batch-error').textContent = '請先停止語音輸入，再預覽清單。';
    return;
  }
  const titles = batchForm.elements.tasks.value.split(/\r?\n/)
    .map(line => line.trim().replace(/^(?:[-*•]|\d+[.)、])\s+/u, '').trim()).filter(Boolean);
  if (titles.length < 1 || titles.length > 50 || titles.some(title => title.length > 160)) {
    $('#batch-error').textContent = '請輸入 1 到 50 筆任務，每筆最多 160 個字。';
    return;
  }
  showBatchPreview(titles.map(title => ({ title })));
};
batchForm.onsubmit = async event => {
  event.preventDefault();
  if (!applyNumericFields(batchForm)) return;
  if ((!batchTasks.length && !batchProject) || batchSave.disabled || batchVoice.listening()) return;
  batchSave.disabled = batchReview.disabled = batchClose.disabled = batchAI.disabled = batchForm.elements.tasks.disabled = true;
  try {
    const { count, projectId } = await request('task-batch', { tasks: batchTasks, project: batchProject });
    clearBatchPreview();
    batchEditor.close();
    editor.close();
    $('#message').textContent = projectId ? `已新增專案與 ${count} 筆子任務，可在「專案」查看。` : `已新增 ${count} 筆任務。`;
    await refreshAfterWrite();
  } catch (error) {
    $('#batch-error').textContent = error.message;
  } finally {
    batchSave.disabled = !batchTasks.length && !batchProject;
    batchReview.disabled = batchClose.disabled = batchAI.disabled = batchForm.elements.tasks.disabled = false;
  }
};
const polishButton = $('#polish-notes');
const polishPreview = $('#polish-preview');
const polishText = $('#polish-text');
const polishApply = $('#polish-apply');
const polishStatus = $('#polish-status');
let polishRequest = 0;
let polishSource = '';
function resetPolish() {
  polishRequest++;
  polishButton.disabled = false;
  polishPreview.hidden = true;
  polishApply.disabled = true;
}
polishButton.onclick = async () => {
  const source = form.elements.notes.value;
  const requestId = ++polishRequest;
  polishPreview.hidden = false;
  polishText.value = '';
  polishApply.disabled = true;
  if (!source.trim()) {
    polishStatus.textContent = '先在「筆記」欄輸入要修飾的文字。';
    return;
  }
  polishButton.disabled = true;
  polishStatus.textContent = '正在修飾語句…';
  try {
    const result = await request('local-ai', { mode: 'polish', text: source });
    if (requestId !== polishRequest) return;
    polishSource = source;
    polishText.value = result.text;
    polishStatus.textContent = '可先編輯建議，再按「套用修飾」。';
    polishApply.disabled = false;
  } catch (error) {
    if (requestId === polishRequest) polishStatus.textContent = error.message;
  } finally {
    if (requestId === polishRequest) polishButton.disabled = false;
  }
};
polishApply.onclick = () => {
  if (form.elements.notes.value !== polishSource || !polishText.value.trim()) {
    polishStatus.textContent = '原稿已變更或建議為空，請重新修飾。';
    return;
  }
  form.elements.notes.value = polishText.value;
  resetPolish();
  form.elements.notes.focus();
};
journalAI.onclick = async () => {
  const text = form.elements.notes.value;
  if (!text.trim()) {
    journalAIResult.hidden = false;
    journalAIResult.textContent = '先輸入日誌內容。';
    return;
  }
  const currentRequest = ++journalReviewRequest;
  journalAI.disabled = true;
  journalAIResult.hidden = false;
  journalAIResult.textContent = '正在產生日誌回顧…';
  try {
    const result = await request('local-ai', { mode: 'review', text });
    if (currentRequest === journalReviewRequest) journalAIResult.textContent = result.text;
  } catch (error) {
    if (currentRequest === journalReviewRequest) journalAIResult.textContent = error.message;
  } finally {
    if (currentRequest === journalReviewRequest) journalAI.disabled = false;
  }
};

form.onsubmit = async event => {
  event.preventDefault();
  if (savingEntry) return;
  if (!applyNumericFields(form)) return;
  if (entryVoice.listening()) {
    $('#editor-error').textContent = '請先停止語音輸入，再儲存。';
    return;
  }
  const keepRecording = event.submitter === saveContinue;
  const inputs = Object.fromEntries(new FormData(form));
  const data = { ...draft, ...inputs, status: inputs.status || draft.status || 'open', time: inputs.time || '', remind: inputs.remind || '',
    dueDate: inputs.dueDate || '', dueTime: inputs.dueTime || '', dueRemind: inputs.dueRemind || '',
    parentId: inputs.parentId || '', focus: form.elements.focus.checked };
  data.progress = progressFromForm();
  data.endTime=inputs.endTime||'';data.eventKind=inputs.eventKind||'';data.recurrence=['E','T'].includes(inputs.type)&&form.elements.eventRepeat.checked?{frequency:'weekly',days:Array.from({length:7},(_,n)=>n).filter(n=>form.elements['recDay'+n].checked),until:inputs.eventUntil||''}:null;
  for(const name of ['habitFrequency','habitTarget','habitUnit','habitDays','habitTimes',...Array.from({length:7},(_,n)=>'habitDay'+n),'eventRepeat','eventUntil',...Array.from({length:7},(_,n)=>'recDay'+n)])delete data[name];
  for (const key of ['trackProgress', 'progressDone', 'progressTotal', 'progressUnit']) delete data[key];
  const buttons = form.querySelectorAll('button[type="submit"], #end-series, #close, #archive, #open-batch, #delete-entry, #voice-skip, #voice-edit-transcript');
  savingEntry = true;
  buttons.forEach(button => { button.disabled = true; });
  $('#editor-error').textContent = '';
  try {
    if(inputs.type==='D'){
      const rule=validateRoutine({...routineFrom(data,state.day),start:inputs.date||state.day,frequency:inputs.habitFrequency,target:Number(inputs.habitTarget),targetUnit:inputs.habitUnit,days:inputs.habitFrequency==='weekly'?Array.from({length:7},(_,n)=>n).filter(n=>form.elements['habitDay'+n].checked):(inputs.habitDays||'').split(/[,，、\s]+/).filter(Boolean).map(Number),times:(inputs.habitTimes||'').split(/[,，、\s]+/).filter(Boolean)});
      if(draft.captureRequestId)await forceReconnect();draft.captureRequestId??=uuid();entryDraft.persist();await request('quick-batch',{requestId:draft.captureRequestId,rows:[{kind:'routine',data:rule}]});await refreshAfterWrite();
    }else await save(data);
    entryDraft.clear();
    if (voiceDrafts && voiceDrafts.index + 1 < voiceDrafts.entries.length) {
      voiceDrafts.index++;
      showVoiceDraft();
      editor.scrollTop = 0;
      return;
    }
    if (keepRecording) {
      openEditor(null, { type: data.type }, { quick: true });
      editor.scrollTop = 0;
      return;
    }
    editor.close();
    if (compact && draft.version === 0 && data.type === 'C') {
      $('#compact-inbox').open = true;
    }
  } catch (error) {
    $('#editor-error').textContent = inputs.type==='D'&&!error.status?'日常尚未確認儲存，草稿已保留；請連線後重試。':error.message;
    if (error.status === 409) {
      entryDraft.persist();
      $('#entry-save-copy').hidden = $('#entry-load-latest').hidden = false;
    }
  } finally {
    savingEntry = false;
    buttons.forEach(button => { button.disabled = false; });
  }
};
$('#entry-save-copy').onclick = () => {
  draft = { ...draft, id: uuid(), version: 0, focus: false };
  form.elements.focus.checked = false;
  form.requestSubmit();
};
$('#entry-load-latest').onclick = async () => {
  entryDraft.persist();
  try {
    const latest = await request('state');
    const item = latest.items.find(item => item.id === draft.id);
    if (!item) throw new Error('這筆資料已刪除，可將草稿另存新筆。');
    if (!confirm('載入最新版本後，此次修改仍保存在此裝置的草稿。繼續？')) return;
    state = latest;
    openEditor(item, {}, { restoreDraft: false });
  } catch (error) { $('#editor-error').textContent = error.message; }
};
$('#end-series').onclick=async()=>{
  if(savingEntry||!draft?.recurrence)return;
  const ending=draft.status!=='done';if(ending&&!confirm('結束整組會停止後續的固定任務，已完成的日期仍保留。確定結束？'))return;
  savingEntry=true;$('#end-series').disabled=true;
  try{draft=await save({...draft,status:ending?'done':'open',endSeries:ending,progress:null});entryDraft.clear();editor.close();}catch(error){$('#editor-error').textContent=error.message;}finally{savingEntry=false;$('#end-series').disabled=false;}
};
$('#archive').onclick = async () => {
  try {
    await save({ ...draft, archived: !draft.archived });
    entryDraft.clear();
    $('#editor').close();
  } catch (error) {
    $('#editor-error').textContent = error.message;
  }
};
$('#add').onclick = () => openEditor(null, {}, { quick: !compact });
const voiceEditor = $('#voice-editor');
const voiceForm = $('#voice-form');
const voiceText = voiceForm.elements.transcript;
const voiceClose = $('#voice-close');
const voiceError = $('#voice-error');
const voiceRecord = $('#home-voice button');
const voiceSubmit = voiceForm.querySelector('[type="submit"]');
const voiceLanguage = $('#voice-language');
const voiceTerms = $('#voice-terms');
const voiceGlossaryKey = 'journal-voice-glossary';
voiceTerms.defaultValue = localStorage.getItem(voiceGlossaryKey) || '';
voiceTerms.value = voiceTerms.defaultValue;
voiceTerms.addEventListener('input', () => {
  try {
    parseVoiceGlossary(voiceTerms.value);
  } catch {
    return;
  }
  localStorage.setItem(voiceGlossaryKey, voiceTerms.value);
  voiceTerms.defaultValue = voiceTerms.value;
});
voiceText.addEventListener('input',()=>{try{draftStore('voice-input').write('current',{text:voiceText.value});}catch{}});
addEventListener('journal-quick-source',event=>{voiceText.value=String(event.detail||'');voiceText.dispatchEvent(new Event('input',{bubbles:true}));});
addEventListener('journal-quick-saved',()=>{draftStore('voice-input').remove('current');voiceText.value='';});
const voiceInput = wireManualSpeech($('#home-voice'), voiceText, voiceEditor, voiceLanguage);
const insertDatasheet = $('#voice-insert-datasheet');
insertDatasheet.onclick = () => {
  const wasListening = voiceInput.listening();
  const insert = () => {
    const start = wasListening ? voiceText.value.length : voiceText.selectionStart;
    const end = wasListening ? start : voiceText.selectionEnd;
    const before = start && !/\s/u.test(voiceText.value[start - 1]) ? ' ' : '';
    const after = end < voiceText.value.length && !/\s/u.test(voiceText.value[end]) ? ' ' : '';
    const word = before + 'datasheet' + after;
    if (voiceText.value.length - (end - start) + word.length > voiceText.maxLength) {
      voiceError.textContent = '辨識文字已達長度上限，請先縮短內容。';
      return;
    }
    voiceText.setRangeText(word, start, end, 'end');
    voiceText.dispatchEvent(new Event('input', { bubbles: true }));
    voiceError.textContent = '';
    if (wasListening) $('#home-voice button').focus();
    else voiceText.focus();
  };
  if (wasListening) voiceInput.stop(false, insert);
  else insert();
};
const voiceProofread = $('#voice-proofread');
const voiceProofreadResult = $('#voice-proofread-result');
const voiceProofreadText = $('#voice-proofread-text');
const voiceProofreadIssues = $('#voice-proofread-issues');
const voiceProofreadStatus = $('#voice-proofread-status');

function setVoiceBusy(busy) {
  for (const control of [voiceClose, voiceRecord, voiceSubmit, voiceText, voiceLanguage, insertDatasheet, voiceProofread]) {
    control.disabled = busy;
  }
}

function clearVoiceProofread() {
  voiceProofreadResult.hidden = true;
  voiceProofreadText.replaceChildren();
  voiceProofreadIssues.replaceChildren();
  voiceProofreadStatus.textContent = '';
}

voiceText.addEventListener('input', clearVoiceProofread);
voiceForm.addEventListener('reset', clearVoiceProofread);

function showVoiceProofread(transcript, issues, unmatched) {
  voiceProofreadText.replaceChildren();
  voiceProofreadIssues.replaceChildren();
  voiceProofreadResult.hidden = !issues.length;
  voiceProofreadStatus.textContent = [
    issues.length ? `有 ${issues.length} 處建議核對。` : '',
    unmatched ? `另有 ${unmatched} 處建議無法定位，請直接核對原文。` : '',
    !issues.length && !unmatched ? '未找出明顯不通順或疑似誤聽的片段。' : ''
  ].filter(Boolean).join(' ');
  if (!issues.length) return;
  let cursor = 0;
  for (const [index, issue] of issues.entries()) {
    const { start, end, reason, suggestion } = issue;
    const quote = transcript.slice(start, end);
    const mark = document.createElement('mark');
    mark.textContent = quote;
    voiceProofreadText.append(transcript.slice(cursor, start), mark);
    cursor = end;

    const item = document.createElement('li');
    item.append(`「${quote}」 ${reason}`);
    if (suggestion) {
      const proposed = document.createElement('div');
      proposed.textContent = '建議改為「' + suggestion + '」';
      item.append(proposed);
    }
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'quiet';
    action.textContent = suggestion ? '套用建議' : '定位原文';
    action.setAttribute('aria-label', action.textContent + '「' + quote + '」');
    action.onclick = () => {
      if (voiceText.disabled || voiceInput.listening() || voiceText.value !== transcript) return;
      if (suggestion && voiceText.value.length + suggestion.length - quote.length > voiceText.maxLength) {
        voiceProofreadStatus.textContent = '套用後會超出長度上限，請先縮短辨識文字。';
        return;
      }
      if (suggestion) {
        voiceText.setRangeText(suggestion, start, end, 'select');
        const delta = suggestion.length - quote.length;
        const remaining = issues.filter(part => part !== issue).map(part => part.start > start
          ? { ...part, start: part.start + delta, end: part.end + delta } : part);
        showVoiceProofread(voiceText.value, remaining, unmatched);
        if (!remaining.length && !unmatched) voiceProofreadStatus.textContent = '已套用所有修改建議。';
      } else {
        voiceText.setSelectionRange(start, end);
      }
      voiceText.focus();
    };
    item.append(action);
    if (suggestion && quote.length <= 80 && suggestion.length <= 120 && quote !== suggestion) {
      const remember = document.createElement('button');
      remember.type = 'button'; remember.className = 'quiet'; remember.textContent = '套用並記住詞彙';
      remember.onclick = () => glossaryUI.openCorrection({ heard: quote, correct: suggestion, onSaved: () => action.click() });
      item.append(remember);
    }
    voiceProofreadIssues.append(item);
  }
  voiceProofreadText.append(transcript.slice(cursor));
}

voiceProofread.onclick = async () => {
  if (voiceInput.listening()) {
    voiceInput.stop(false, () => voiceProofread.click());
    return;
  }
  clearVoiceProofread();
  voiceError.textContent = '';
  const transcript = voiceText.value;
  if (!transcript.trim()) {
    voiceProofreadStatus.textContent = '請先說出或輸入要檢查的文字。';
    return;
  }
  setVoiceBusy(true);
  voiceProofreadStatus.textContent = '本地 AI 正在檢查語句…';
  try {
    const { issues, unmatched } = await request('local-ai', { mode: 'proofread', text: transcript });
    showVoiceProofread(transcript, issues, unmatched);
  } catch (error) {
    voiceProofreadStatus.textContent = error.message || '語句檢查暫時無法使用。';
  } finally {
    setVoiceBusy(false);
  }
};

let voiceDrafts = null;
const voiceSkip = $('#voice-skip');
const voiceEditTranscript = $('#voice-edit-transcript');
voiceEditTranscript.onclick = () => {
  if (savingEntry || voiceDrafts?.index !== 0) return;
  const { transcript } = voiceDrafts;
  editor.close();
  const language = voiceLanguage.value;
  voiceForm.reset();
  voiceLanguage.value = language;
  voiceInput.reset();
  voiceText.value = transcript;
  voiceError.textContent = '';
  voiceEditor.showModal();
  voiceText.focus();
};
voiceSkip.onclick = () => {
  if (savingEntry || !voiceDrafts || voiceDrafts.index + 1 >= voiceDrafts.entries.length) return;
  voiceDrafts.index++;
  showVoiceDraft();
  editor.scrollTop = 0;
};
function showVoiceDraft() {
  const { entries, index, transcript, hint, corrected } = voiceDrafts;
  const entry = entries[index];
  openEditor(null, {
    ...entry, date: entry.date || (entry.type === 'J' ? state.day : ''),
    notes: entry.notes ?? transcript
  });
  $('#editor-title').textContent = entries.length > 1 ? '語音預覽 ' + (index + 1) + ' / ' + entries.length : '語音預覽';
  $('#editor-hint').textContent = hint || (index + 1 < entries.length ?
    '確認這筆後儲存，即可預覽下一筆。' : '請確認項目、筆記和日期後再儲存。');
  $('#voice-source-text').textContent = transcript;
  $('#voice-source').hidden = false;
  $('#voice-corrected').hidden = !corrected;
  $('#voice-corrected p').textContent = corrected;
  voiceSkip.hidden = index + 1 >= entries.length;
  voiceEditTranscript.hidden = index !== 0;
}
editor.addEventListener('close', () => {
  if (editor.open) return;
  voiceDrafts = null;
  voiceSkip.hidden = true;
  voiceEditTranscript.hidden = true;
});

$('#voice-add').onclick = () => {
  if(location.hash==='#finance'){void financeUI.open('voice');return;}
  const language = voiceLanguage.value;
  const saved = draftStore('voice-input').read('current');
  voiceForm.reset();
  voiceLanguage.value = language;
  voiceText.value = saved?.text || '';
  voiceError.textContent = '';
  voiceInput.reset();
  voiceEditor.showModal();
  voiceText.focus();
};
voiceClose.onclick = () => voiceEditor.close();
voiceEditor.addEventListener('cancel', event => {
  if (voiceClose.disabled) event.preventDefault();
});

const voiceRoutines = $('#voice-routines');
const voiceRoutineForm = $('#voice-routine-form');
const voiceRoutineList = $('#voice-routine-list');
const voiceRoutineError = $('#voice-routine-error');
const voiceRoutineClose = $('#voice-routines-close');
const voiceRoutineSave = voiceRoutineForm.querySelector('[type="submit"]');
function previewVoiceRoutines(goals) {
  voiceRoutineError.textContent = '';
  voiceRoutineList.innerHTML = goals.map((goal, index) => `<fieldset data-id="${uuid()}">
    <legend>日常 ${index + 1}</legend>
    <label>名稱<input name="title" value="${escape(goal.title)}" maxlength="160" required></label>
    <div class="fields"><label>每週目標<input name="target" type="number" value="${goal.target}" min="1" max="${goal.targetUnit === 'days' ? 7 : 99}" required></label>
    <label>計算方式<select name="targetUnit"><option value="days" ${goal.targetUnit === 'days' ? 'selected' : ''}>天</option>
    <option value="times" ${goal.targetUnit === 'times' ? 'selected' : ''}>次</option></select></label></div>
  </fieldset>`).join('');
  voiceRoutines.showModal();
}
voiceRoutineList.onchange = event => {
  if (event.target.name !== 'targetUnit') return;
  event.target.closest('fieldset').querySelector('[name="target"]').max = event.target.value === 'days' ? 7 : 99;
};
voiceRoutineClose.onclick = () => voiceRoutines.close();
voiceRoutines.addEventListener('cancel', event => {
  if (voiceRoutineSave.disabled) event.preventDefault();
});
voiceRoutineForm.onsubmit = async event => {
  event.preventDefault();
  if (voiceRoutineSave.disabled) return;
  const goals = [...voiceRoutineList.querySelectorAll('fieldset')].map(row => ({
    id: row.dataset.id, title: row.querySelector('[name="title"]').value,
    target: Number(row.querySelector('[name="target"]').value), targetUnit: row.querySelector('[name="targetUnit"]').value
  }));
  voiceRoutineError.textContent = '';
  voiceRoutineSave.disabled = voiceRoutineClose.disabled = true;
  try {
    const { count } = await request('routine-batch', { goals });
    voiceRoutines.close();
    if (location.hash !== '#routines') location.hash = 'routines';
    else $('#message').textContent = `已新增 ${count} 個日常目標。`;
    await refreshAfterWrite();
  } catch (error) {
    voiceRoutineError.textContent = error.message;
  } finally {
    voiceRoutineSave.disabled = voiceRoutineClose.disabled = false;
  }
};

function classifyVoiceText(text) {
  const type = [
    ['P', /^(?:新[增建]|建立|開啟).*專案/u],
    ['J', /^(?:新增|寫|記錄|今天的)?日誌|^日記/u],
    ['R', /^(?:寫|新增)?反思/u],
    ['N', /^(?:寫|新增|記錄)?筆記/u],
    ['I', /^(?:新增)?(?:想法|點子)|^我想到/u],
    ['M', /^(?:新增)?重要日子/u],
    ['T', /^(?:新增)?(?:任務|待辦)|(?:要記得|記得|截止|之前要|要交|得完成)/u],
    ['E', /(?:開會|會議|聚餐|約診|行程|活動)/u],
    ['T', /(?:要|請)(?:買|寄|交|完成|整理|準備|回覆)|^(?:買|寄|交|整理|準備|回覆)/u]
  ].find(([, pattern]) => pattern.test(text))?.[0] ?? 'C';
  const relative = text.match(/今天|今日|明天|明日|後天|後日|昨天|昨日/u)?.[0];
  const offset = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 後天: 2, 後日: 2, 昨天: -1, 昨日: -1 }[relative];
  const explicit = text.match(/\b(\d{4})[/-](\d{1,2})[/-](\d{1,2})\b/u);
  const date = explicit
    ? parseNumericDate(explicit[1] + explicit[2].padStart(2, '0') + explicit[3].padStart(2, '0'), state.day)
    : offset !== undefined || type === 'J' ? shift(state.day, offset ?? 0) : '';
  const clock = text.match(/(?:^|\D)(\d{1,2})[:：](\d{2})(?!\d)/u);
  const chineseClock = text.match(/(凌晨|早上|上午|中午|下午|晚上)\s*([0-9]{1,2}|十二|十一|[一二兩三四五六七八九十])[點点](半|整|[0-9]{1,2}分)?/u);
  let time = date && clock ? parseNumericTime(clock[1].padStart(2, '0') + clock[2]) : '';
  if (date && !time && chineseClock) {
    const [, period, hourText, minuteText] = chineseClock;
    const hour = Number(hourText) || ({ 兩: 2, 十一: 11, 十二: 12 }[hourText] ?? '零一二三四五六七八九十'.indexOf(hourText));
    const minutes = minuteText === '半' ? 30 : Number.parseInt(minuteText, 10) || 0;
    if (hour >= 1 && hour <= 12) {
      const pm = ['下午', '晚上'].includes(period) || (period === '中午' && hour !== 11);
      time = parseNumericTime(String(hour % 12 + (pm ? 12 : 0)).padStart(2, '0') + String(minutes).padStart(2, '0'));
    }
  }
  const title = text.split(/[。！？\r\n]/u)[0].trim().slice(0, 160) || text.slice(0, 160);
  if (type === 'T' && /截止|之前要|前要交/u.test(text)) return { type, title, dueDate: date, dueTime: time };
  return { type, title, date, time };
}

voiceForm.onsubmit = async event => {
  event.preventDefault();
  const transcript = voiceText.value.trim();
  if (voiceSubmit.disabled) return;
  if(voiceInput.listening()){voiceInput.stop(false,()=>voiceForm.requestSubmit());return;}
  if (!transcript) {
    voiceError.textContent = '請先說出或輸入想新增的內容。';
    return;
  }
  const revised = reviseVoiceTranscript(transcript);
  let terms;
  try {
    terms = parseVoiceGlossary(voiceTerms.value);
  } catch (error) {
    terms = new Map();
  }
  for (const term of applicableTerms(revised.text, state.glossary || [])) {
    for (const heard of terms.keys()) if (termKey(heard) === termKey(term.heard)) terms.delete(heard);
    terms.set(term.heard, term.correct);
  }
  const activeText = correctVoiceTerms(transcript, terms);
  if (!activeText) {
    voiceError.textContent = '這次語音的項目已取消。可以修改文字或繼續說。';
    return;
  }
  voiceEditor.close();quickUI.open(activeText,transcript);
};
$('#close').onclick = () => editor.close();
editor.addEventListener('cancel', event => {
  if (savingEntry || editor.hasAttribute('data-deleting')) event.preventDefault();
});

async function subscribe() {
  if (subscribing) return;
  subscribing = true;
  const button = $('#view [data-action="subscribe"]');
  if (button) { button.disabled = true; button.textContent = '設定中…'; }
  const wait = async (promise, milliseconds, message) => {
    let timer;
    try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })]); }
    finally { clearTimeout(timer); }
  };
  try {
    if (window.JournalAndroid) {
      pushProgress('正在要求 Android 啟用通知，請查看系統權限視窗…');
      window.JournalAndroid.enable();
      pushProgress('已提出啟用要求。若系統詢問，請允許通知；下方 Android 狀態會回報實際權限，並非代表已收到提醒。');
      return;
    }
    if (!isSecureContext) throw new Error('請以 HTTPS 或電腦本機 localhost 開啟；目前網址不允許背景推播。');
    if (!window.Notification || !window.PushManager || !registration) throw new Error('這個瀏覽器不支援網頁推播。Android App 請改用原生通知，或在支援推播的 Chrome 中開啟 HTTPS 網址。');
    if (Notification.permission === 'denied') throw new Error('通知已被封鎖。請到瀏覽器的網站通知設定允許後，再按「用這台接收」。');
    pushProgress('正在申請通知權限，請查看網址列旁的權限詢問視窗…');
    const permission = Notification.permission === 'granted' ? 'granted' : await wait(Notification.requestPermission(), 30000, '尚未收到權限回應，請檢查瀏覽器是否顯示通知詢問視窗，再重試。');
    if (permission !== 'granted') throw new Error('通知尚未允許，請在瀏覽器的網站通知設定開啟。');
    pushProgress('通知已允許，正在啟動背景服務…');
    const worker = await wait(registration, 10000, '背景服務註冊逾時，請重新整理後再試。');
    if (!worker) throw new Error('背景服務啟動失敗，請重新整理頁面並確認使用 HTTPS。');
    const ready = await wait(navigator.serviceWorker.ready, 10000, '背景服務尚未就緒，請重新整理後再試。');
    const key = state.pushKey.replace(/-/g, '+').replace(/_/g, '/');
    const applicationServerKey = Uint8Array.from(atob(key.padEnd(Math.ceil(key.length / 4) * 4, '=')), char => char.charCodeAt(0));
    pushProgress('正在向推播服務建立此裝置的訂閱…');
    const subscription = await wait(ready.pushManager.getSubscription().then(existing => existing || ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })), 20000, '推播訂閱逾時。請檢查網路能否連到瀏覽器的推播服務後重試。');
    pushProgress('正在把接收裝置儲存到筆記服務…');
    await wait(request('push', { device, subscription: subscription.toJSON() }), 10000, '儲存接收裝置逾時，請檢查服務電腦連線後再試。');
    pushProgress('這台已設為主要接收裝置。可按「測試推播」，確認裝置是否真的出現通知。');
    await refresh();
  } catch (error) {
    const message = error.name === 'NotAllowedError' ? '瀏覽器拒絕建立通知訂閱，請檢查網站通知權限與系統通知設定。' : error.message;
    pushProgress('設定失敗：' + message);
    throw new Error(message);
  } finally {
    subscribing = false;
    const current = $('#view [data-action="subscribe"]');
    if (current) { current.disabled = !state.pushKey && !window.JournalAndroid; current.textContent = window.JournalAndroid ? '開啟 Android 提醒' : '用這台接收'; }
    void statusUI.notification();
  }
}

const openMeeting = createMeetingEditor({
  glossaryUpdated: result => { state.glossary = result.terms; state.glossaryVersion = result.version; revision++; },
  glossary: () => state.glossary || [], rememberTerm: options => glossaryUI.openCorrection(options),
  request, uuid, today: () => state.day, refresh: refreshAfterWrite,
  projects: () => state.items.filter(item => item.type === 'P' && !item.archived),
  tasks: () => state.items.filter(item => item.type === 'T'),
  numericFields: addNumericFields, applyNumericFields,
  tasksCreated: result => {
    revision++;
    const updated = [result.meeting, ...result.tasks];
    state.items = state.items.filter(item => !updated.some(record => record.id === item.id)).concat(updated);
    render();
  },
  openTask: id => { const item = state.items.find(item => item.id === id); if (item) openEditor(item); }
});
$('#entry-meeting-source').onclick = async () => {
  const id = draft.sourceMeetingId;
  if (!id) return;
  entryDraft.persist();
  editor.close();
  try { await openMeeting(id); } catch (error) { showError(error); }
};
const statusUI = wireStatus({state: () => state, request, device});
wireSearch({ getState: () => state, showError, openItem: async id => {
  let item = state.items.find(item => item.id === id);
  if (!item) { await refresh(); item = state.items.find(item => item.id === id); }
  if (!item) throw new Error('這筆內容已移除或尚未同步，請重新搜尋。');
  if (item.type === 'A') { await openMeeting(item.id); return; }
  if (item.type === 'P' && !item.archived && !compact) {
    location.hash = 'projects'; render();
    const project = document.getElementById('project-' + item.id);
    project.open = true; project.scrollIntoView({ block: 'start' });
  } else openEditor(item);
} });
const taskUI = wireTaskCenter({ request, openResult: job => openMeeting(undefined, job.input.record.meetingKind, job) });
$('#view').onclick = async event => {
  const button = event.target.closest('[data-action]');
  if (!button || !state) return;
  const { action, id, day, month } = button.dataset;
  if (action === 'timeline-filter') {
    toggleTimelineFilter(button);
    return;
  }
  if (action === 'timeline-today') {
    jumpToTimelineToday(button);
    return;
  }
  const item = state.items.find(entry => entry.id === id);
  $('#message').textContent = '';
  try {
    switch (action) {
      case 'customize-home': homeLayout.open(); break;
      case 'retry-notice':
        await request('notice-retry', { id: button.dataset.notice });
        await refreshAfterWrite();
        break;
      case 'settings-reset':
        if (settingsDraft && !confirm('捨棄提醒設定草稿，載入目前已儲存的設定？')) break;
        settingsDraft = null;
        settingsStore.remove('current');
        render();
        break;
      case 'edit': if (item?.type === 'A') await openMeeting(item.id); else openEditor(item); break;
      case 'new-meeting': await openMeeting(undefined, button.dataset.kind || meetingFilter || 'meeting'); break;
      case 'meeting-filter':
        meetingFilter = button.dataset.kind;
        render();
        $('#view').querySelector('[data-action="meeting-filter"][aria-pressed="true"]')?.focus();
        break;
      case 'new-routine': openRule('routine'); break;
      case 'routine-count': {
        button.disabled = true;
        try {
          await request('routine-count', { id, day: state.day, change: Number(button.dataset.change) });
          await refreshAfterWrite();
        } finally {
          button.disabled = false;
        }
        break;
      }
      case 'new-health': openHealth(); break;
      case 'edit-health': openHealth(healthRows.find(row => row.day === day)); break;
      case 'refresh-health': void loadHealth(); break;
      case 'health-metric':
        if (Object.hasOwn(healthMetrics, button.dataset.metric)) {
          healthMetric = button.dataset.metric;
          render();
          $('#view [data-metric="' + healthMetric + '"]').focus();
        }
        break;
      case 'new-birthday': openRule('birthday'); break;
      case 'edit-rule': {
        const rule = state.rules.find(entry => entry.id === id);
        if (rule) openRule(rule.kind, rule);
        break;
      }
      case 'recurring-mark':
        await request('recurring-mark', { id: button.closest('[data-occurrence]').dataset.occurrence, status: button.dataset.status });
        await refreshAfterWrite();
        break;
      case 'new-journal': openEditor(null, { type: 'J', date: state.day }); break;
      case 'new-note': openEditor(null, { type: 'N' }); break;
      case 'new-project': openEditor(null, { type: 'P' }); break;
      case 'new-subtask':
        if (item) openEditor(null, { type: 'T', parentId: item.id });
        break;
      case 'new-project-note':
        if (item?.type === 'P') openEditor(null, { type: 'N', parentId: item.id });
        break;
      case 'schedule':
        if (item) {
          openEditor(item);
          form.elements.date.focus();
        }
        break;
      case 'new-today': openEditor(null, { type: 'T', date: state.day }); break;
      case 'new-day': openEditor(null, { type: 'E', date: day }); break;
      case 'new-month': openEditor(null, { month }); break;
      case 'done': await save(item.recurrence?completeOccurrence(item,button.dataset.day||nextOccurrenceDay(item,state.day)||nextOccurrenceDay(item,item.date)):{ ...item, status: 'done' });break;
      case 'tomorrow':
        if (canMoveToTomorrow(item, state.day)) await save({ ...item, date: shift(state.day, 1), focus: false });
        break;
      case 'prior-week': weekOffset--; render(); break;
      case 'next-week': weekOffset++; render(); break;
      case 'this-week': weekOffset = 0; render(); break;
      case 'prior-period':
      case 'next-period': {
        const direction = action === 'prior-period' ? -1 : 1;
        futureMonth = shiftMonth(futureMonth || state.day.slice(0, 7), direction * (futureMode === 'year' ? 12 : 1));
        futureDay = '';
        render();
        break;
      }
      case 'current-month':
        futureMonth = futureDay = '';
        futureMode = 'month';
        render();
        break;
      case 'future-mode':
        futureMode = futureMode === 'month' ? 'year' : 'month';
        render();
        break;
      case 'open-month':
        futureMonth = month;
        futureDay = '';
        futureMode = 'month';
        render();
        break;
      case 'select-month-day':
        futureDay = day;
        render();
        document.querySelector(`[data-action="select-month-day"][data-day="${day}"]`)?.focus({ preventScroll: true });
        break;
      case 'inbox-open': inboxMode = 'open'; render(); break;
      case 'task-filter': {
        const filter = button.dataset.filter;
        if (!Object.hasOwn(taskFilters, filter)) break;
        taskFilter = filter;
        render();
        document.querySelector(`[data-action="task-filter"][data-filter="${filter}"]`)?.focus({ preventScroll: true });
        break;
      }
      case 'inbox-archived': inboxMode = 'archived'; render(); break;
      case 'ai-status': {
        $('#ai-status-result').textContent = aiStatusMessage = '檢查中…';
        try {
          const { status } = await request('ai-status', {});
          aiStatusMessage = { ready: '已連線，模型可用。', disabled: '尚未設定模型。',
            offline: '無法連到 Ollama，請確認 Ollama 已啟動。', missing: 'Ollama 已連線，但找不到已設定的模型。' }[status];
        } catch (error) {
          aiStatusMessage = error.message;
        }
        const result = $('#ai-status-result');
        if (result) result.textContent = aiStatusMessage;
        break;
      }
      case 'inbox-trash': inboxMode = 'trash'; render(); break;
      case 'restore-trash': {
        const category = button.dataset.category;
        const record = state.trash.find(row => row.id === id && (row.kind ? 'rule' : 'item') === category);
        if (!record) break;
        button.disabled = true;
        try {
          await request('trash', { id, version: record.version, category, deleted: false });
          await refreshAfterWrite();
          $('#message').textContent = '已復原。';
        } finally {
          button.disabled = false;
        }
        break;
      }
      case 'subscribe':
        try { await subscribe(); } finally { void statusUI.notification(); }
        break;
      case 'push-test': {
        button.disabled = true;
        try {
          if (window.JournalAndroid) {
            if (!window.JournalAndroid.testNotification) throw new Error('請更新 Android App，才能發送原生測試提醒。');
            window.JournalAndroid.testNotification();
            pushProgress('已要求 Android 顯示測試提醒，請核對通知列；若沒有出現，請檢查通知權限與到點提醒管道。');
            break;
          }
          pushProgress('正在送出測試推播…');
          const result = await request('push-test', { device });
          $('#message').textContent = result.message;
          pushProgress(result.message);
        } catch (error) { pushProgress('測試失敗：'+error.message); throw error; }
        finally { await refresh(); void statusUI.refresh(); button.disabled = false; }
        break;
      }
    }
  } catch (error) {
    showError(error);
  }
};
$('#view').onsubmit = async event => {
  if (event.target.id !== 'settings') return;
  event.preventDefault();
  if (!applyNumericFields(event.target)) return;
  try {
    state.settings = await request('settings', { ...Object.fromEntries(new FormData(event.target)), version: Number(event.target.dataset.version) });
    state.settingsVersion = Number(event.target.dataset.version) + 1;
    settingsDraft = null;
    settingsStore.remove('current');
    revision++;
    $('#message').textContent = '已儲存提醒時間。';
    render();
  } catch (error) {
    showError(error);
  }
};
$('#view').addEventListener('input', event => {
  if (event.target.closest('#settings')) {
    const settings = event.target.closest('form');
    settingsDraft = { values: Object.fromEntries(new FormData(settings)), version: Number(settings.dataset.version) };
    try {
      settingsStore.write('current', settingsDraft);
      $('#settings-draft-status').textContent = '設定尚未儲存，草稿已保存在此裝置。';
    } catch { $('#settings-draft-status').textContent = '草稿無法保存，請儲存提醒設定。'; }
  }
  if (event.target.id !== 'notes-search') return;
  notesQuery = event.target.value;
  $('#notes-results').innerHTML = notesResults();
});
addEventListener('hashchange', () => {
  $('#message').textContent = '';
  render();
  if (location.hash === '#health') void loadHealth();
});
addEventListener('focus', () => {
  void refresh();
  if (state && location.hash === '#health') void loadHealth();
});
const backupUI = wireBackups({ request, restored: async () => {
  settingsDraft = null;
  settingsStore.remove('current');
  healthRows = null;
  await refreshAfterWrite();
} });
const productUI=wireProductivity({request,state:()=>state,finance:()=>financeCache,refresh:refreshAfterWrite,save,uuid});
const quickUI=wireQuickCapture({request,state:()=>state,uuid,refresh:refreshAfterWrite});

const glossaryUI = wireGlossary({ request, updated: result => {
  if (!state) return;
  state.glossary = result.terms; state.glossaryVersion = result.version; revision++;
} });
$('#voice-shared-glossary').onclick = () => glossaryUI.openCorrection();
const financeUI = wireFinance({request,today:()=>state.day,uuid,changed:async result=>{
  financeCache=result.data;financeCacheVersion=result.version;
  state.financeVersion=result.version;state.financeSummary=result.summary;revision++;
  await refreshAfterWrite();
}});
const calendarUI = wireCalendar({state:()=>state,request,render,edit:openEditor,save,finance:()=>financeCache});
const androidUI = wireAndroid({state:()=>state,open:openEditor,create:()=>openEditor(null,{type:'T',date:state.day})});
wireOffline(refreshAfterWrite);
const moreIcons = {
  inbox:'<path d="M4 4h16v16H4zM4 13h5l2 3h2l2-3h5"/>',
  projects:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M17 10V7h-7M7 10v7h7"/>',
  week:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-14 4h3m4 0h3"/>',
  routines:'<path d="M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 2M5 16a8 8 0 0 0 13 2"/>',
  notes:'<path d="M5 3h11l3 3v15H5zM8 10h8m-8 4h8m-8 4h5"/>',
  meetings:'<path d="M4 4h16v13H9l-5 4zM8 8h8m-8 4h5"/>',
  health:'<path d="M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-4 4 1 10 8 15 7-5 12-11 8-15zM3 12h5l2-4 3 8 2-4h6"/>',
  glossary:'<path d="M3 19 8 5l5 14M5 14h6m5-7h5m-3-3v3m-3 4h7m-6-4c0 6 2 9 6 12m0-12c0 6-2 9-7 12"/>',
  alerts:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9m4 12h4"/>',
  tasks:'<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  home:'<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="15" y="3" width="6" height="12" rx="1.5"/><rect x="3" y="15" width="8" height="6" rx="1.5"/><path d="M15 19h6"/>',
  guide:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3h.01"/>'
};
const moreGroups = [
  {title:'規劃與日常',subtitle:'讓事情有個去處',tone:'plan',items:[
    ['inbox','捕捉箱','先記下想法，稍後整理'],['projects','任務與專案','看清任務、筆記與進度'],['week','本週','掌握這週的時間安排'],['routines','日常','打卡習慣，累積每週目標']]},
  {title:'記錄與回顧',subtitle:'留下值得記住的內容',tone:'record',items:[
    ['notes','日誌與筆記','記下今天與靈光乍現'],['meetings','會議紀錄','錄音、逐字稿與重點整理'],['health','健康','記錄量測，查看歷史趨勢'],['glossary','共用詞彙表','讓校正過的術語被記住']]},
  {title:'設定與工具',subtitle:'調整成適合自己的樣子',tone:'tools',items:[
    ['alerts','提醒與通知','檢查權限、提醒與發送結果'],['tasks','AI 任務中心','查看進度、耗時與執行裝置'],['home','自訂首頁','調整區塊順序與顯示'],['guide','使用教學','跟著提示熟悉各項功能']]}
];
function openMore() {
  if (!state) return;
  const dialog = $('#mobile-more');
  dialog.querySelector('nav').innerHTML = moreGroups.map((group,index) => `<section class="more-group" data-tone="${group.tone}"><div class="more-group-heading"><span class="more-group-number">0${index+1}</span><h3>${group.title}</h3><small>${group.subtitle}</small></div><div class="more-card-grid">${group.items.map(([id,title,description]) => {
    const icon = id === 'glossary' ? '<span class="more-letter-icon">Aㄅ</span>' : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${moreIcons[id]}</svg>`;
    const content = `<span class="more-icon" aria-hidden="true">${icon}</span><strong>${title}</strong><small>${description}</small>`;
    return ['home','guide'].includes(id) ? `<button type="button" class="more-card" data-more-tool="${id}">${content}</button>` : `<a class="more-card" href="#${id}" ${location.hash==='#'+id?'aria-current="page"':''}>${content}</a>`;
  }).join('')}</div></section>`).join('');
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  moreNav.setAttribute('aria-expanded','true');
  $('#mobile-more-open').setAttribute('aria-expanded','true');
}
$('#mobile-more-open').setAttribute('aria-haspopup','dialog');
$('#mobile-more-open').setAttribute('aria-controls','mobile-more');
$('#mobile-more-open').onclick=openMore;
$('#mobile-more-close').onclick=()=>$('#mobile-more').close();
$('#mobile-more').addEventListener('close',()=>{moreNav.setAttribute('aria-expanded','false');$('#mobile-more-open').setAttribute('aria-expanded','false');});
$('#mobile-more').addEventListener('click',event=>{
  if(event.target.closest('a')){$('#mobile-more').close();return;}
  const button=event.target.closest('[data-more-tool]');if(!button)return;
  $('#mobile-more').close();
  if(button.dataset.moreTool==='home')homeLayout.open();
  if(button.dataset.moreTool==='guide')guideOpen.click();
});
setInterval(refresh, 3000);
await refresh();
