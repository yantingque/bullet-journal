import {normalizeEventSchedule} from './public/event-schedule.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dayKey, types, statuses, meetingKinds, healthMetrics } from './public/model.mjs';
import { validateGlossary } from './public/glossary.mjs';
import { emptyFinance, validateFinance } from './public/finance-model.mjs';
import { validateTaskProgress } from './public/task-progress.mjs';

const limit = 20 * 1024 * 1024;
const filename = /^journal-(?:manual|daily|before-restore)-[0-9TZ.-]+-[a-f0-9-]+\.json$/;
const digest = payload => createHash('sha256').update(JSON.stringify(payload)).digest('hex');
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const id = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const text = (value, length) => typeof value === 'string' && value.length <= length;
const clock = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const version = value => Number.isSafeInteger(value) && value > 0;
function requireValid(valid) {
  if (!valid) throw new Error('備份內容不完整、格式不相容或校驗失敗，尚未變更資料。');
}
function unique(rows, key) {
  requireValid(Array.isArray(rows) && rows.length <= 100000 && rows.every(row => row && typeof row === 'object') &&
    new Set(rows.map(row => row[key])).size === rows.length);
}

export function createBackups(db, dataFolder) {
  const folder = resolve(dataFolder, 'backups');
  mkdirSync(folder, { recursive: true });
  const config = (key, fallback) => {
    const row = db.prepare('SELECT value FROM config WHERE name = ?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  };
  function snapshot() {
    const payload = {
      entries: db.prepare('SELECT data FROM entries ORDER BY id').all().map(row => JSON.parse(row.data)),
      rules: config('recurring', []),
      marks: db.prepare('SELECT * FROM recurring_marks ORDER BY id').all(),
      health: db.prepare('SELECT data FROM health_readings ORDER BY day').all().map(row => JSON.parse(row.data)),
      settings: config('settings', { daily: '08:00', review: '19:30', weekly: '08:00' }),
      glossary: config('sharedGlossary', []),
      finance: config('finance', emptyFinance()),
      productivity:{reminderPreferences:config('reminderPreferences',{}),noticeRead:config('noticeRead',[]),noticeSnoozes:config('noticeSnoozes',[])},
      notices: db.prepare('SELECT * FROM notices ORDER BY id').all()
    };
    return { format: 'bullet-journal-backup', schemaVersion: 1, createdAt: new Date().toISOString(), payload, checksum: digest(payload) };
  }
  function validate(document) {
    requireValid(document?.format === 'bullet-journal-backup' && document.schemaVersion === 1 &&
      typeof document.createdAt === 'string' && Number.isFinite(Date.parse(document.createdAt)));
    const p = document.payload;
    requireValid(p && document.checksum === digest(p));
    if (Object.hasOwn(p, 'glossary')) validateGlossary(p.glossary);
    if (Object.hasOwn(p, 'finance')) validateFinance(p.finance);
    if(p.productivity){const q=p.productivity;requireValid(q&&typeof q==='object'&&q.reminderPreferences&&typeof q.reminderPreferences==='object'&&Array.isArray(q.noticeRead)&&q.noticeRead.length<=1000&&q.noticeRead.every(s=>text(s,220))&&Array.isArray(q.noticeSnoozes)&&q.noticeSnoozes.length<=100);if(q.reminderPreferences.quiet)requireValid(clock(q.reminderPreferences.start)&&clock(q.reminderPreferences.end));for(const n of q.noticeSnoozes)requireValid(text(n.id,220)&&text(n.title,1000)&&text(n.body,12000)&&Number.isFinite(n.at));}
    for (const [table, key] of [['entries', 'id'], ['rules', 'id'], ['marks', 'id'], ['health', 'day'], ['notices', 'id']]) {
      unique(p[table], key);
    }
    for (const item of p.entries) {
      if(['E','T'].includes(item.type))normalizeEventSchedule(item);else requireValid(!item.recurrence&&!item.endTime);
      if (item.progress != null) { requireValid(item.type === 'T'); validateTaskProgress(item.progress); }
      requireValid(id(item.id) && Object.hasOwn(types, item.type) && Object.hasOwn(statuses, item.status) &&
        text(item.title, 160) && item.title.trim() && text(item.notes, 12000) && text(item.next, 300) &&
        text(item.date, 10) && (!item.date || date(item.date)) && text(item.time, 5) &&
        (!item.time || (item.date && clock(item.time))) && version(item.version) &&
        ['', '1', '2', '3'].includes(item.priority) && ['', '0', '5', '15', '30', '60'].includes(item.remind) &&
        text(item.month, 7) && (!item.month || /^\d{4}-(?:0[1-9]|1[0-2])$/.test(item.month)) &&
        (!item.dueDate || date(item.dueDate)) && (!item.dueTime || (item.dueDate && clock(item.dueTime))) &&
        (!item.dueRemind || ['0', '15', '60', '1440'].includes(item.dueRemind)) &&
        (item.deleted === undefined || typeof item.deleted === 'boolean') &&
        (item.archived === undefined || typeof item.archived === 'boolean') &&
        (item.focus === undefined || typeof item.focus === 'boolean') &&
        (!item.deletedDay || date(item.deletedDay)));
      if (item.parentId) {
        const parent = p.entries.find(row => row.id === item.parentId);
        // A trashed child may outlive its permanently removed parent.
        requireValid(['T', 'N'].includes(item.type) && (parent?.type === 'P' || (!parent && item.deleted)));
      }
      if (item.type === 'A') requireValid(text(item.transcript, 180000) &&
        Object.hasOwn(meetingKinds, item.meetingKind || 'meeting'));
      if (item.sourceMeetingId) requireValid(id(item.sourceMeetingId) && text(item.sourceQuote, 12000) &&
        typeof item.sourceActionKey === 'string' && /^[a-f0-9]{64}$/.test(item.sourceActionKey));
    }
    const validPlan = plan => {
      requireValid(plan && ['daily', 'weekly', 'monthly', 'quota'].includes(plan.frequency) &&
        Array.isArray(plan.times) && plan.times.every(clock));
      if (plan.frequency === 'quota') requireValid(['days', 'times'].includes(plan.targetUnit) &&
        Number.isInteger(plan.target) && plan.target >= 1 && plan.target <= (plan.targetUnit === 'days' ? 7 : 99));
      else requireValid(Array.isArray(plan.days) && plan.days.every(n => Number.isInteger(n) &&
        n >= (plan.frequency === 'monthly' ? 1 : 0) && n <= (plan.frequency === 'monthly' ? 31 : 6)));
    };
    for (const rule of p.rules) {
      requireValid(id(rule.id) && text(rule.title, 160) && rule.title.trim() && version(rule.version) &&
        date(rule.start) && ['routine', 'birthday'].includes(rule.kind) &&
        (!rule.deletedDay || date(rule.deletedDay)));
      if (rule.kind === 'birthday') requireValid(date('2000-' + rule.monthDay) &&
        [0, 1, 3, 7].includes(rule.lead) && Array.isArray(rule.times) && rule.times.length === 1 && rule.times.every(clock));
      else {
        validPlan(rule);
        if (rule.history) {
          requireValid(Array.isArray(rule.history));
          for (const plan of rule.history) { requireValid(date(plan.from)); validPlan(plan); }
        }
      }
    }
    for (const mark of p.marks) requireValid(text(mark.id, 180) && date(mark.day) && ['done', 'skip'].includes(mark.status));
    for (const row of p.health) {
      requireValid(date(row.day) && version(row.version) && row.values && typeof row.values === 'object');
      for (const [key, value] of Object.entries(row.values)) {
        requireValid((Object.hasOwn(healthMetrics, key) || key === 'muscle') && Number.isFinite(value) && value >= 0 &&
          value <= (healthMetrics[key]?.max || 700));
      }
    }
    requireValid(p.settings && ['daily', 'review', 'weekly'].every(key => p.settings[key] === '' || clock(p.settings[key])));
    for (const notice of p.notices) {
      requireValid(text(notice.id, 220) && typeof notice.created === 'string' && Number.isFinite(Date.parse(notice.created)) &&
        text(notice.data, 12000));
      const parsed = JSON.parse(notice.data);
      requireValid(parsed.id === notice.id && text(parsed.title, 1000) && text(parsed.body, 12000));
    }
    return p;
  }
  function preview(document) {
    const p = validate(document);
    return { createdAt: document.createdAt, entries: p.entries.length, rules: p.rules.length, health: p.health.length,
      marks: p.marks.length, notices: p.notices.length, glossary: p.glossary?.length ?? null, finance: p.finance?.transactions.length ?? null, checksum: document.checksum };
  }
  function create(kind = 'manual') {
    const document = snapshot();
    const json = JSON.stringify(document);
    if (Buffer.byteLength(json) > limit) throw new Error('資料量超過目前 20 MB 的備份上限，請先使用資料庫備份。');
    validate(document);
    const name = 'journal-' + kind + '-' + document.createdAt.replace(/:/g, '-') + '-' + randomUUID() + '.json';
    writeFileSync(resolve(folder, name), json, { encoding: 'utf8', flag: 'wx' });
    return { name, ...preview(document) };
  }
  function read(name) {
    if (typeof name !== 'string' || !filename.test(name)) throw new Error('備份檔名稱無效。');
    return JSON.parse(readFileSync(resolve(folder, name), 'utf8'));
  }
  function list() {
    return readdirSync(folder).filter(name => filename.test(name)).sort().reverse().flatMap(name => {
      try { return [{ name, ...preview(read(name)) }]; } catch { return []; }
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  function daily() {
    const today = dayKey();
    if (config('lastBackupDay', '') === today) return;
    create('daily');
    db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('lastBackupDay', JSON.stringify(today));
    const automatic = readdirSync(folder).filter(name => filename.test(name) && name.startsWith('journal-daily-')).sort().reverse();
    for (const name of automatic.slice(30)) {
      const target = resolve(folder, name);
      if (!target.startsWith(folder + (process.platform === 'win32' ? '\\' : '/'))) throw new Error('備份清理路徑無效。');
      unlinkSync(target);
    }
  }
  function restore(document, expectedRevision, extra = () => {}) {
    const p = validate(document);
    if (config('writeRevision', 0) !== expectedRevision) throw new Error('預覽後資料已有更新，請重新預覽再還原。');
    const safety = create('before-restore');
    const existing = new Map(db.prepare('SELECT id, data FROM entries').all().map(row => [row.id, JSON.parse(row.data).version || 0]));
    const rules = new Map(config('recurring', []).map(row => [row.id, row.version || 0]));
    const health = new Map(db.prepare('SELECT day, data FROM health_readings').all().map(row => [row.day, JSON.parse(row.data).version || 0]));
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of ['entries', 'recurring_marks', 'health_readings', 'notices', 'notice_delivery']) db.exec('DELETE FROM ' + table);
      for (const row of p.entries) db.prepare('INSERT INTO entries VALUES (?, ?)').run(row.id,
        JSON.stringify({ ...row, version: Math.max(row.version, existing.get(row.id) || 0) + 1 }));
      const restoredRules = p.rules.map(row => ({ ...row, version: Math.max(row.version, rules.get(row.id) || 0) + 1 }));
      db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('recurring', JSON.stringify(restoredRules));
      db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('settings', JSON.stringify(p.settings));
      if (Object.hasOwn(p, 'glossary')) {
        db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('sharedGlossary', JSON.stringify(validateGlossary(p.glossary)));
        db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('glossaryVersion', JSON.stringify(config('glossaryVersion', 0) + 1));
      }
      if (Object.hasOwn(p, 'finance')) {
        db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('finance', JSON.stringify(validateFinance(p.finance)));
        db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('financeVersion', JSON.stringify(config('financeVersion', 0)+1));
      }
      for (const row of p.marks) db.prepare('INSERT INTO recurring_marks VALUES (?, ?, ?)').run(row.id, row.day, row.status);
      for (const row of p.health) db.prepare('INSERT INTO health_readings VALUES (?, ?)').run(row.day,
        JSON.stringify({ ...row, version: Math.max(row.version, health.get(row.day) || 0) + 1 }));
      for (const row of p.notices) db.prepare('INSERT INTO notices VALUES (?, ?, ?)').run(row.id, row.created, row.data);
      db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('settingsVersion', JSON.stringify(config('settingsVersion', 0) + 1));
      db.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run('restoreEpoch', JSON.stringify(config('restoreEpoch', 0)+1));
      extra();
      if(p.productivity)for(const k of ['reminderPreferences','noticeRead','noticeSnoozes']){let value=p.productivity[k];if(k==='reminderPreferences')value={...value,version:Math.max(config(k,{}).version||0,value.version||0)+1};db.prepare('INSERT OR REPLACE INTO config VALUES (?,?)').run(k,JSON.stringify(value));}
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return { safetyBackup: safety.name };
  }
  return { create, read, list, daily, preview, restore, snapshot };
}
