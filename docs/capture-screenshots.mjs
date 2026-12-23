// Screenshots always start a new isolated service and use invented fixtures.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {startDemo} from '../scripts/demo-server.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.PORTFOLIO_SCREENSHOT_DIR?resolve(process.env.PORTFOLIO_SCREENSHOT_DIR):join(root,'docs/screenshots');
mkdirSync(output,{recursive:true});
const demo=await startDemo();let browser;
try{
 const {origin,key:pairing,api,fixtures:{today,project,drawer,conflictNote}}=demo;
 browser=await chromium.launch(process.env.PORTFOLIO_CHROME?{executablePath:process.env.PORTFOLIO_CHROME}:{});
 const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,colorScheme:'light',serviceWorkers:'block'});
 await context.addInitScript(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;});
 assert.equal((await context.request.post(origin+'/api/login',{data:{code:pairing,name:'作品集模擬裝置'}})).status(),200);
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(12000);
 const files=[];
 async function capture(name){await page.evaluate(()=>document.fonts.ready);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));const path=join(output,name);await page.screenshot({path,fullPage:false,animations:'disabled'});files.push({file:name,sha256:createHash('sha256').update(readFileSync(path)).digest('hex'),width:1440,height:900});}
 await page.goto(origin+'/#today');await page.locator('.paper-home').waitFor();await page.waitForFunction(()=>document.querySelector('#sync').dataset.syncState==='synced');
 await page.locator('#home-money').evaluate(d=>d.open=true);await page.locator('#home-notes').evaluate(d=>d.open=true);
 await capture('01-main-dashboard.png');
 await page.locator('#voice-add').click();await page.locator('#voice-form [name=transcript]').fill('1月1號開始每週三跟五晚上八點到十點上課，課程是資料工程，到3/10號\n讀英文每週五天');await page.locator('#voice-form [type=submit]').click();await page.locator('#quick-capture-preview').waitFor();assert.equal(await page.locator('[data-field=type]').first().locator('option').count(),6);assert((await page.locator('#quick-capture-preview').textContent()).includes('20:00–22:00'));await capture('02-voice-classification-preview.png');await page.locator('[data-quick-close]').click();
 await page.goto(origin+'/#calendar');await page.locator('.calendar-month').waitFor();await page.locator('[data-calendar=mode][data-mode=week]').click();await page.locator('.calendar-week').waitFor();assert((await page.locator('.calendar-week').textContent()).includes('✓ 已完成'));await capture('03-recurring-task-calendar.png');
 await page.goto(origin+'/#finance');await page.locator('[data-finance=reconcile-list]').click();await page.locator('[data-reconcile-summary] h3').waitFor();const filters=page.locator('[data-history-filters]');await filters.locator('details').evaluate(d=>d.open=true);await filters.locator('[name=status]').selectOption('');await filters.locator('[type=submit]').click();await filters.locator('details').evaluate(d=>d.open=false);await page.locator('[data-reconcile-summary]').evaluate(e=>window.scrollTo({top:window.scrollY+e.getBoundingClientRect().top-20,behavior:'instant'}));await capture('04-finance-reconciliation.png');
 // Reproduce a real conflict using only a synthetic note.
 await page.goto(origin+'/#today');await page.waitForFunction(()=>document.querySelector('#sync').dataset.syncState==='synced');
 const engine=(action,data)=>page.evaluate(async({action,data})=>{const m=await import('/sync-engine.mjs');return action==='read'?m.offlineRequest('state'):action==='write'?m.offlineRequest('item',data):m.forceReconnect();},{action,data});
 const block=route=>route.abort('failed');await page.route('**/api/**',block);await engine('read');await engine('write',{...conflictNote,notes:'本機離線版本：保留、回收與捐贈分三區，先整理常用物品。'});
 await api('item',{...conflictNote,notes:'另一台展示裝置：新增暫存箱，核對後再決定物品是否保留。'});
 await page.unroute('**/api/**',block);await engine('retry');await page.locator('#sync').click();await page.locator('#offline-review').waitFor();await page.waitForFunction(()=>document.querySelector('[data-sync-groups]').textContent.includes('另一台展示裝置'));
 await page.locator('#offline-review').evaluate(d=>d.scrollTop=0);await capture('05-sync-conflict-comparison.png');assert.deepEqual(errors,[]);
 writeFileSync(join(output,'capture-manifest.json'),JSON.stringify({productVersion:JSON.parse(readFileSync(join(root,'package.json'))).version,releaseTag:'v2.9.0',seed:'scripts/demo-fixtures.mjs',renderer:'Playwright Chromium',sourceNormalization:'UTF-8 with LF newlines',sourceFiles:Object.fromEntries(['server.mjs','public/app.mjs','public/voice-work.mjs','public/finance-model.mjs','public/capture-category.mjs','public/event-schedule.mjs','public/quick-capture-model.mjs','public/manual-speech.mjs','docs/capture-screenshots.mjs','scripts/demo-fixtures.mjs','package-lock.json'].map(name=>[name,createHash('sha256').update(readFileSync(join(root,name),'utf8').replace(/\r\n/g,'\n')).digest('hex')])),mockOnly:true,source:'Isolated temporary SQLite database; synthetic API fixtures only.',viewport:{width:1440,height:900},files},null,2)+'\n');
 console.log('PASS: isolated application startup, synthetic fixtures, five 1440x900 screenshots, and actual offline conflict reproduction. No existing database or service used.');
}finally{await browser?.close();await demo.stop();}
