const SHELL='journal-paper-v2.9.0';
const ASSETS=['/','/app.mjs','/model.mjs','/task-progress.mjs','/voice-work.mjs','/manual-speech.mjs','/capture-category.mjs','/event-schedule.mjs','/spoken-event.mjs','/style.css','/paper.css','/sync-engine.mjs','/sync-center.mjs','/status.mjs','/diagnostics-model.mjs','/undo.mjs','/home-layout.mjs','/search.mjs','/search-model.mjs','/finance-search.mjs','/finance-history.mjs','/finance-preferences.mjs','/finance-model.mjs','/finance.mjs','/finance-voice.mjs','/calendar.mjs','/android.mjs','/android-model.mjs','/offline.mjs','/drafts.mjs','/backups.mjs','/tasks.mjs','/meeting.mjs','/meeting-actions.mjs','/transcript-player.mjs','/transcript-diff.mjs','/transcript-corrections.mjs','/glossary.mjs','/glossary-ui.mjs','/manifest.webmanifest','/icon-192.png','/icon-512.png'];
ASSETS.push(...['productivity','reminder-plan','recording-store','quick-capture','quick-capture-model'].map(name=>'/'+name+'.mjs'));
self.addEventListener('install',event=>event.waitUntil(caches.open(SHELL).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('journal-paper-')&&key!==SHELL).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/downloads/'))return;
  event.respondWith(fetch(event.request).then(response=>{if(response.ok&&ASSETS.includes(url.pathname)){const copy=response.clone();event.waitUntil(caches.open(SHELL).then(cache=>cache.put(event.request,copy)));}return response;}).catch(async()=>{const cache=await caches.open(SHELL);return await cache.match(event.request)||await cache.match('/')||Response.error();}));
});
self.addEventListener('push', event => {
  if (!event.data) return;
  const { id, title, body } = event.data.json();
  const task=id.match(/^(?:entry|deadline):([a-f0-9-]{36}):/)?.[1];
  const page = task?'task='+task:id.startsWith('weekly:') ? 'calendar' : 'today';
  event.waitUntil(self.registration.showNotification(title, { body, tag: id, icon: '/icon-192.png', data: { page } }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const value=event.notification.data?.page;
    const page=typeof value==='string'&&/^(?:calendar|today|task=[a-f0-9-]{36})$/.test(value)?value:'today';
    const target = new URL('/#' + page, self.location.origin).href;
    if (windows.length) {
      await windows[0].navigate(target);
      return windows[0].focus();
    }
    return self.clients.openWindow(target);
  })());
});
