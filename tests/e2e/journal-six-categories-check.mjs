import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';import {resolve} from 'node:path';import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {captureTypes,categoryOf,switchCaptureCategory,validateRoutine} from '../../public/capture-category.mjs';
import {parseQuickCapture} from '../../public/quick-capture-model.mjs';
import {normalizeEventSchedule,completeOccurrence,expandEventItems,nextOccurrenceDay} from '../../public/event-schedule.mjs';
import {reviewData} from '../../public/productivity.mjs';
import {agenda,reminders,shift} from '../../public/model.mjs';
assert.deepEqual(Object.values(captureTypes),['任務','行程','日常','筆記','日誌','專案']);
const original=parseQuickCapture('新增任務，1月1號開始每週三跟五晚上8點到10點上課，是資料工程課程，到3/10號',{today:'2026-12-23'}).rows[0];
for(const type of ['E','T','D','N','D','T'])switchCaptureCategory(original,type,'2026-12-23');
assert.equal(original.data.endTime,'22:00');assert.deepEqual(original.data.recurrence.days,[3,5]);
assert.equal(categoryOf(original),'T');assert.equal(parseQuickCapture('新增想法，改善整理流程',{today:'2026-12-23'}).rows[0].data.type,'N');
assert.throws(()=>normalizeEventSchedule({...original.data,occurrenceDone:['2027-02-30']}));
const onceDone=completeOccurrence(original.data,'2027-01-01');assert.equal(onceDone.status,'open');assert.equal(onceDone.date,'2027-01-01');
assert.deepEqual(completeOccurrence(onceDone,'2027-01-01').occurrenceDone,['2027-01-01']);assert.equal(nextOccurrenceDay(onceDone,'2027-01-01'),'2027-01-06');
assert.equal(agenda([onceDone],'2027-01-01').next,undefined);assert.equal(agenda([onceDone],'2027-01-06').next.id,onceDone.id);
assert.equal(reminders([{...onceDone,remind:'0'}],{},new Date('2027-01-01T20:00:00+08:00')).length,0);
assert.equal(reviewData({items:[onceDone],rules:[]},null,'2027-01-01','2027-01-01').completed.length,1);
assert.equal(expandEventItems([onceDone],'2027-01-01','2027-01-06')[0].status,'done');
assert.throws(()=>validateRoutine({title:'測試',start:'2027-01-01',frequency:'quota',target:8,targetUnit:'days',times:[]}));
const directory=mkdtempSync(resolve('work/six-categories-')),key=randomUUID();
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,JOURNAL_DATA:directory,JOURNAL_KEY:key,JOURNAL_PORT:'0',JOURNAL_SKIP_TIMER:'1',JOURNAL_AI_MODEL:'',JOURNAL_CERT:'',JOURNAL_CERT_KEY:''},stdio:['ignore','pipe','inherit']});let browser;
try{
 const [out]=await once(server.stdout,'data'),origin=out.toString().match(/http:\/\/localhost:\d+/)[0];browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});await context.addInitScript(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;});
 await context.request.post(origin+'/api/login',{data:{code:key}});
 const api=async(path,data,status=200)=>{const r=await(data===undefined?context.request.get(origin+'/api/'+path):context.request.post(origin+'/api/'+path,{data})),body=await r.json();assert.equal(r.status(),status,JSON.stringify(body));return body;};
 const day=(await api('state')).day,weekday=new Date(day+'T00:00:00Z').getUTCDay(),laterDay=shift(day,2);
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(origin+'/#today');await page.locator('.paper-home').waitFor();await page.locator('#add').click();
 const editor=page.locator('#editor'),form=page.locator('#entry-form');
 assert.deepEqual(await form.locator('[name=type] option').allTextContents(),Object.values(captureTypes));
 for(const type of ['N','J','P','T','E','D']){
   await form.locator('[name=type]').selectOption(type);
   assert.equal(await page.locator('#entry-habit').isVisible(),type==='D');
   if(['N','J','P','D'].includes(type))assert.equal(await form.locator('[name=endTime]').isVisible(),false);
 }
 await form.locator('[name=title]').fill('展示英文習慣');await form.locator('[name=habitTarget]').fill('5');
 for(const width of [320,390,820,1440]){await page.setViewportSize({width,height:900});assert(await editor.evaluate(d=>d.scrollWidth<=d.clientWidth+1));}
 let lost=true;await page.route('**/api/quick-batch',async route=>{if(lost){lost=false;await route.fetch();await route.abort('failed');}else await route.continue();});
 await form.locator('[type=submit]').first().click();await page.waitForFunction(()=>document.querySelector('#editor-error').textContent.includes('草稿已保留'));assert.equal((await api('state')).rules.length,1);await page.unroute('**/api/quick-batch');await form.locator('[type=submit]').first().click();await editor.waitFor({state:'hidden'});
 let state=await api('state');assert.equal(state.items.length,0);assert.equal(state.rules[0].target,5);assert.equal(state.rules[0].kind,'routine');
 // All routine frequencies have usable controls and can be saved from quick capture.
 for(const frequency of ['daily','weekly','monthly']){
   await page.locator('#add').click();await form.locator('[name=type]').selectOption('D');await form.locator('[name=title]').fill('展示日常 '+frequency);await form.locator('[name=habitFrequency]').selectOption(frequency);
   await form.locator('[name=habitTimes]').fill('0800、2000');if(frequency==='weekly'){await form.locator('[name=habitDay0]').check();await form.locator('[name=habitDay3]').check();}if(frequency==='monthly')await form.locator('[name=habitDays]').fill('1、15、28');
   await form.locator('[type=submit]').first().click();await editor.waitFor({state:'hidden'});const rule=(await api('state')).rules.find(r=>r.title==='展示日常 '+frequency);assert.equal(rule.frequency,frequency);assert.deepEqual(rule.times,['08:00','20:00']);
 }
 // Each major category can be created manually without irrelevant required fields.
 for(const [type,title] of [['N','展示想法筆記'],['J','展示日誌'],['P','展示專案']]){
   await page.locator('#add').click();await form.locator('[name=type]').selectOption(type);await form.locator('[name=title]').fill(title);
   if(type==='N')await form.locator('[name=noteKind]').selectOption('idea');
   await form.locator('[type=submit]').first().click();await editor.waitFor({state:'hidden'});
 }
 assert.equal((await api('state')).items.find(i=>i.type==='N').noteKind,'idea');
 // Manually create a recurring task with blank end time and no end date.
 await page.locator('#add').click();await form.locator('[name=type]').selectOption('T');await form.locator('[name=title]').fill('展示固定課程');
 await form.locator('[name=date]').fill(day);await form.locator('[name=date]').dispatchEvent('change');await form.locator('[name=time]').fill('2000');await form.locator('[name=time]').dispatchEvent('change');
 await form.locator('[name=eventKind]').selectOption('class');await form.locator('[name=eventRepeat]').check();await form.locator('[name=recDay'+weekday+']').check();await form.locator('[name=recDay'+((weekday+2)%7)+']').check();
 assert.equal(await page.locator('#entry-progress').isVisible(),false);assert.equal(await form.locator('[name=eventUntil]').inputValue(),'');
 await form.locator('[type=submit]').first().click();await editor.waitFor({state:'hidden'});
 let task=(await api('state')).items.find(i=>i.title==='展示固定課程');assert(task.recurrence);assert.equal(task.endTime,'');
 // Complete only today's occurrence, undo, then complete again and reload.
 const done=()=>page.locator('[data-action=done][data-id="'+task.id+'"]');await done().first().click();
 await page.waitForFunction(()=>document.querySelector('#undo-toast').textContent.includes('完成本次'));
 let saved=(await api('state')).items.find(i=>i.id===task.id);assert.equal(saved.status,'open');assert.deepEqual(saved.occurrenceDone,[day]);
 await page.locator('[data-undo-apply]').click();await page.waitForFunction(()=>document.querySelector('#undo-toast').textContent.includes('已復原'));
 assert.deepEqual((await api('state')).items.find(i=>i.id===task.id).occurrenceDone,[]);await done().first().click();await page.waitForFunction(()=>document.querySelector('#undo-toast').textContent.includes('完成本次'));
 await page.reload();await page.locator('.paper-home').waitFor();saved=(await api('state')).items.find(i=>i.id===task.id);assert.equal(saved.status,'open');assert.equal(agenda([saved],laterDay).next.id,task.id);
 assert.equal(reminders([{...saved,remind:'0'}],{},new Date(day+'T20:00:00+08:00')).length,0);
 // Explicit series ending is separate and reversible.
 await page.goto(origin+'/#inbox');await page.locator('[data-action=edit][data-id="'+task.id+'"]').first().click();await page.locator('#end-series').click();await editor.waitFor({state:'hidden'});
 assert.equal((await api('state')).items.find(i=>i.id===task.id).status,'done');await page.locator('[data-undo-apply]').click();await page.waitForFunction(()=>document.querySelector('#undo-toast').textContent.includes('已復原'));
 assert.equal((await api('state')).items.find(i=>i.id===task.id).status,'open');
 // Legacy notification completion must not end a series.
 const legacy={...task,id:randomUUID(),version:0,title:'展示舊通知完成',occurrenceDone:[],date:day};await api('item',legacy);let l=(await api('state')).items.find(i=>i.id===legacy.id);l=await api('item',{...l,status:'done'});assert.equal(l.status,'open');assert(l.occurrenceDone.includes(day));
 await api('item',{...l,occurrenceDone:['2027-02-30']},400);await api('item',{...legacy,version:0,notes:'舊版本衝突'},409);
 // Voice preview shares six types, including routine conversion and preserved schedule.
 await page.goto(origin+'/#today');await page.locator('#voice-add').click();await page.locator('#voice-form [name=transcript]').fill('幫我記錄1月1號開始每週3跟五晚上8點到10點要上課，是資料工程課程，到3/10號');await page.locator('#voice-form [type=submit]').click();
 const preview=page.locator('#quick-capture-preview');await preview.waitFor();await preview.locator('.quick-row-edit').evaluate(d=>d.open=true);assert.equal(await preview.locator('[data-field=type] option').count(),6);
 for(const type of ['T','E','D','T']){await preview.locator('[data-field=type]').selectOption(type);if(type==='D'){assert(await preview.locator('[data-field=frequency]').isVisible());}else{assert.equal(await preview.locator('[data-field=endTime]').inputValue(),'22:00');assert(await preview.locator('[data-event-weekday][value="3"]').isChecked());}}
 await preview.locator('[data-quick-close]').click();
 await page.locator('#voice-add').click();await page.locator('#voice-form [name=transcript]').fill('明天讀英文');await page.locator('#voice-form [type=submit]').click();await preview.waitFor();await preview.locator('.quick-row-edit').evaluate(d=>d.open=true);
 await preview.locator('[data-field=type]').selectOption('D');await preview.locator('[data-field=target]').fill('4');
 for(const width of [320,390,820,1440]){await page.setViewportSize({width,height:900});assert(await preview.evaluate(d=>d.scrollWidth<=d.clientWidth+1));}
 await preview.locator('[type=submit]').click();await preview.waitFor({state:'hidden'});assert((await api('state')).rules.some(r=>r.target===4));
 // Offline task completion survives reload and replays with the original occurrence day.
 await page.goto(origin+'/#inbox');await page.locator('[data-action=done][data-id="'+task.id+'"]').waitFor();await context.setOffline(true);await page.locator('[data-action=done][data-id="'+task.id+'"]').click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('journal-write-queue-v2')||'[]').some(o=>o.input.occurrenceDone.length>1));
 await context.setOffline(false);await page.evaluate(async()=>{await(await import('/sync-engine.mjs')).forceReconnect();});
 assert((await api('state')).items.find(i=>i.id===task.id).occurrenceDone.length>=2);
 // Health CRUD uses de-identified fixtures; no personal screenshot or model accuracy claim.
 await api('health-readings',{day,version:0,values:{weight:70,bmi:24,fat:20,boneWeight:2.5,water:55,muscleRate:70}});assert.equal((await api('health-readings')).length,1);
 await api('health-readings',{day,version:1,values:{weight:-1}},400);await api('health-readings',{day,version:0,values:{weight:71}},409);
 await api('health-photo',{image:'iVBORw0KGgo='},503);
 // Full backup round-trip keeps per-day completions and routine goals.
 const backup=await api('backup-create',{}),document=await api('backup?name='+backup.name),restore=await api('backup-preview',{document});await api('backup-restore',{document,revision:restore.revision,confirm:'RESTORE'});
 assert((await api('state')).items.find(i=>i.id===task.id).occurrenceDone.length>=2);assert((await api('state')).rules.length>=2);
 assert.deepEqual(errors,[]);console.log('PASS: six manual/voice categories, routine quotas, note kinds, task/event/routine switching, dated completion and undo, later occurrences, explicit series ending, legacy Android completion guard, reminders, validation/concurrency, offline replay, backup restore and 320–1440px layouts.');
}finally{await browser?.close();const exit=once(server,'exit');server.kill();await exit;rmSync(directory,{recursive:true,force:true});}
