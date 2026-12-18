import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync, readdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { meetingKinds } from './public/model.mjs';

const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
const mimeTypes = new Set(['audio/webm', 'video/webm', 'audio/wav', 'audio/x-wav', 'audio/mpeg',
  'audio/mp4', 'audio/x-m4a', 'video/mp4', 'audio/ogg', 'audio/opus', 'audio/flac', 'audio/x-flac', 'audio/aac', 'application/octet-stream']);
const audioLimit = 100 * 1024 * 1024;

export function createAIJobs({ db, folder, canRun, transcribe, summarize, onChange=()=>{} }) {
  const audioFolder = resolve(folder, 'audio');
  mkdirSync(audioFolder, { recursive: true });
  db.exec(`
    CREATE TABLE IF NOT EXISTS audio_files (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_jobs (id TEXT PRIMARY KEY, status TEXT NOT NULL, data TEXT NOT NULL);
  `);
  const get = id => {
    const row = db.prepare('SELECT data FROM ai_jobs WHERE id = ?').get(id);
    return row ? JSON.parse(row.data) : null;
  };
  const put = job => {
    const previous=get(job.id);
    job.updated = new Date().toISOString();
    db.prepare('INSERT OR REPLACE INTO ai_jobs VALUES (?, ?, ?)').run(job.id, job.status, JSON.stringify(job));
    if(previous?.status!==job.status)onChange();
    return job;
  };
  const audio = id => {
    if (!validId(id)) return null;
    const row = db.prepare('SELECT data FROM audio_files WHERE id = ?').get(id);
    return row ? JSON.parse(row.data) : null;
  };
  const active = () => db.prepare("SELECT COUNT(*) AS count FROM ai_jobs WHERE status IN ('queued', 'running')").get().count;
  const summary = job => {
    const { input, result, ...details } = job;
    return { ...details, model: details.model || result?.model || '', requestedDevice: input.device || 'auto', hasResult: Boolean(result), audio: input.audioId ? audio(input.audioId) : null };
  };
  for (const row of db.prepare("SELECT data FROM ai_jobs WHERE status = 'running'").all()) {
    put({ ...JSON.parse(row.data), status: 'failed', error: '服務曾重新啟動，請重試。已保存的音檔仍可使用。', finished: new Date().toISOString() });
  }
  // Uploads are committed to the database only after the file is fully received.
  for (const name of readdirSync(audioFolder)) {
    if (/^[a-f0-9-]{36}\.part$/.test(name)) void rm(resolve(audioFolder, name), { force: true }).catch(() => {});
  }
  let running;
  let closed = false;
  async function work() {
    if (closed || running) return;
    const row = db.prepare("SELECT data FROM ai_jobs WHERE status = 'queued' ORDER BY rowid LIMIT 1").get();
    if (!row) return;
    const job = JSON.parse(row.data);
    if (!canRun(job.kind)) return;
    const controller = new AbortController();
    running = { id: job.id, controller };
    put({ ...job, status: 'running', started: new Date().toISOString(), error: '', percent: null, stage: 'starting' });
    const progress = event => {
      const current = get(job.id);
      if (current?.status !== 'running') return;
      put({ ...current, stage: event.stage || current.stage, device: event.device || current.device,
        percent: Number.isFinite(event.percent) ? Math.min(99, Math.max(0, event.percent)) : null,
        detail: event.detail || '', model: event.model || current.model || '',
        processed: Number.isInteger(event.processed) ? event.processed : null,
        total: Number.isInteger(event.total) ? event.total : null });
    };
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(1800000)]);
      let result;
      if (job.kind === 'transcribe') {
        const source = audio(job.input.audioId);
        if (!source || !existsSync(resolve(audioFolder, source.id))) throw new Error('找不到已保存的音檔，請重新上傳。');
        result = await transcribe(resolve(audioFolder, source.id), signal, job.input.device, progress);
      } else result = await summarize(job.input, signal, progress);
      if (controller.signal.aborted) throw new Error('cancelled');
      put({ ...get(job.id), status: 'completed', result, device: result.device || get(job.id).device,
        stage: 'completed', percent: 100, finished: new Date().toISOString(), error: '' });
    } catch (error) {
      const cancelled = controller.signal.aborted;
      put({ ...get(job.id), status: cancelled ? 'cancelled' : 'failed',
        error: cancelled ? '已取消。音檔與原始內容仍保留。' : error.message || '處理失敗，請重試。',
        finished: new Date().toISOString() });
    } finally {
      running = undefined;
      if (!closed) queueMicrotask(() => void work());
    }
  }
  const timer = setInterval(() => void work(), 2000);
  timer.unref();
  function enqueue(input) {
    if (!validId(input.id) || !['transcribe', 'summarize'].includes(input.kind)) throw new Error('任務格式無效。');
    const record = input.record;
    if (!record || !validId(record.id) || !Number.isInteger(record.version) || record.version < 0 ||
      typeof record.title !== 'string' || !record.title.trim() || record.title.length > 160 ||
      typeof record.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
      !Number.isFinite(Date.parse(record.date)) || new Date(record.date).toISOString().slice(0, 10) !== record.date ||
      !Object.hasOwn(meetingKinds, record.meetingKind) ||
      typeof record.notes !== 'string' || record.notes.length > 12000 ||
      typeof record.transcript !== 'string' || record.transcript.length > 180000) throw new Error('請先填寫紀錄名稱和有效日期。');
    const device = input.device || 'auto';
    if (!['auto', 'cuda', 'cpu'].includes(device)) throw new Error('轉錄裝置無效。');
    const source = record.audioId || '';
    if (input.kind === 'transcribe' && !audio(source)) throw new Error('請先保存音檔。');
    if (input.kind === 'summarize' && !record.transcript.trim()) throw new Error('請先填寫逐字稿。');
    const clean = { record: { id: record.id, version: record.version, title: record.title.trim(), date: record.date,
      meetingKind: record.meetingKind, notes: record.notes, transcript: record.transcript, audioId: source },
      audioId: source, device };
    const prior = get(input.id);
    if (prior) {
      if (prior.kind !== input.kind || JSON.stringify(prior.input) !== JSON.stringify(clean)) throw new Error('任務識別碼已用於其他內容。');
      return summary(prior);
    }
    if (active() >= 20) throw new Error('已有 20 個等待或執行中的任務，請稍後再新增。');
    const job = put({ id: input.id, kind: input.kind, title: record.title.trim(), input: clean,
      status: 'queued', created: new Date().toISOString(), queuedAt: new Date().toISOString(), stage: 'queued', device: input.kind === 'transcribe' ? '待選擇' : 'Ollama 自動',
      percent: null, attempts: 1, error: '' });
    queueMicrotask(() => void work());
    return summary(job);
  }
  function action(id, action) {
    const job = get(id);
    if (!job) throw new Error('找不到任務。');
    if (action === 'cancel') {
      if (job.status === 'queued') put({ ...job, status: 'cancelled', finished: new Date().toISOString(), error: '已取消，原始內容仍保留。' });
      if (job.status === 'running') running?.id === id && running.controller.abort();
    } else if (action === 'retry') {
      if (!['failed', 'cancelled'].includes(job.status)) throw new Error('這個任務目前無需重試。');
      if (active() >= 20) throw new Error('等待中的任務已達上限。');
      put({ ...job, status: 'queued', stage: 'queued', percent: null, started: '', finished: '', result: null,
        error: '', device: 'unknown', model: '', detail: '', processed: null, total: null, queuedAt: new Date().toISOString(), attempts: job.attempts + 1 });
      queueMicrotask(() => void work());
    } else throw new Error('任務操作無效。');
    return summary(get(id));
  }
  const uploading = new Set();
  async function upload(req) {
    const url = new URL(req.url, 'http://localhost');
    const id = url.searchParams.get('id');
    if (!validId(id)) throw new Error('音檔識別碼無效。');
    const prior = audio(id);
    if (prior) { req.resume(); return prior; }
    if (uploading.has(id)) throw new Error('同一音檔正在上傳，請稍後再試。');
    const size = Number(req.headers['content-length']);
    const mime = (req.headers['content-type'] || 'application/octet-stream').split(';')[0];
    if (!Number.isSafeInteger(size) || size < 1 || size > audioLimit || req.headers['transfer-encoding'] || !mimeTypes.has(mime)) {
      throw new Error('請上傳不超過 100 MB 的音訊或會議錄影檔。');
    }
    const name = Array.from((url.searchParams.get('name') || '會議錄音').replace(/[\x00-\x1f\x7f]/g, '')).slice(0, 160).join('');
    const target = resolve(audioFolder, id);
    const partial = resolve(audioFolder, id + '.part');
    uploading.add(id);
    try {
      await pipeline(req, createWriteStream(partial, { flags: 'wx' }));
      if (statSync(partial).size !== size) throw new Error('音檔上傳不完整，請重試。');
      await rename(partial, target);
      const record = { id, name, mime, size, created: new Date().toISOString() };
      db.prepare('INSERT INTO audio_files VALUES (?, ?)').run(id, JSON.stringify(record));
      onChange();
      return record;
    } catch (error) {
      await rm(partial, { force: true }).catch(() => {});
      throw error;
    } finally { uploading.delete(id); }
  }
  function serve(req, res, id) {
    const record = audio(id);
    const file = record && resolve(audioFolder, record.id);
    if (!record || !existsSync(file)) throw new Error('找不到這個音檔。');
    const size = statSync(file).size;
    let start = 0;
    let end = size - 1;
    const range = req.headers.range;
    if (range) {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!match || (!match[1] && !match[2])) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return;
      }
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
      if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return;
      }
    }
    res.writeHead(range ? 206 : 200, { 'Content-Type': record.mime, 'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': (new URL(req.url, 'http://localhost').searchParams.has('download') ? 'attachment' : 'inline') +
        "; filename*=UTF-8''" + encodeURIComponent(record.name),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
    const stream = createReadStream(file, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }
  return {
    get, audio, upload, serve, enqueue, action, active, uploading:()=>uploading.size, describe: summary,
    list: () => db.prepare('SELECT data FROM ai_jobs ORDER BY rowid DESC LIMIT 100').all().map(row => summary(JSON.parse(row.data))),
    close() { closed = true; clearInterval(timer); running?.controller.abort(); }
  };
}
