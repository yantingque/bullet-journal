import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {parseQuickCapture,spokenClock,spokenDate,applySpeechAnswer} from '../public/quick-capture-model.mjs';
import {quietUntil} from '../public/reminder-plan.mjs';
import {emptyFinance,cents,mutateFinance} from '../public/finance-model.mjs';

const today='2026-11-14';
const parse=text=>parseQuickCapture(text,{today,uuid:randomUUID});

test('mixed capture preserves a project and dated child tasks',()=>{
  const {rows}=parse('建立一個名為API文件整理的專案，第一個任務11月16日至17日核對欄位。第二個任務11月18日整理範例');
  assert.equal(rows.length,3);assert.equal(rows[0].data.type,'P');assert.equal(rows[0].data.title,'API文件整理');
  assert.equal(rows[1].data.parentId,rows[0].data.id);assert.equal(rows[2].data.parentId,rows[0].data.id);
  assert.equal(rows[1].data.date,'2026-11-16');assert.equal(rows[1].data.dueDate,'2026-11-17');
});

test('speech cancellation, routine quotas and multiple weekdays',()=>{
  for(const cancel of ['上一個不算','上一個取消','取消上一個'])assert.equal(parse('新增三個任務一個是明天買牛奶跟後天寄信還有今天回覆主管'+cancel).rows.length,2);
  assert.deepEqual(parse('新增兩個日常一個是每日飲水2000cc跟每日讀書').rows.map(r=>r.data.target),[7,7]);
  assert.deepEqual(parse('讀英文每週五天還有運動每週四天').rows.map(r=>r.data.target),[5,4]);
  assert.deepEqual(parse('每週二、四晚上八點讀英文').rows[0].data.days,[2,4]);
  assert.deepEqual(parse('每週一到五早上八點運動').rows[0].data.days,[1,2,3,4,5]);
  assert.deepEqual(parse('每月五號、十五號下午一點整理資料').rows[0].data.days,[5,15]);
});

test('24-hour clocks, Sunday-first weeks and follow-up answers',()=>{
  for(const [s,t]of [['下午一點','13:00'],['凌晨十二點','00:00'],['晚上八點半','20:30'],['時間1300','13:00']])assert.equal(spokenClock(s),t);
  assert.equal(spokenDate('下週日',today),'2026-11-15');
  const result=applySpeechAnswer(parse('新增任務整理資料').rows[0],'開始明天下午一點，截止下週五下午五點',{today});
  assert.equal(result.data.date,'2026-11-15');assert.equal(result.data.time,'13:00');
  assert.equal(result.data.dueDate,'2026-11-20');assert.equal(result.data.dueTime,'17:00');
  assert.equal(result.data.title,'整理資料');
});

test('quiet hours cross midnight and leave daytime unchanged',()=>{
  const prefs={quiet:true,start:'22:00',end:'08:00'},at=Date.parse('2026-11-14T23:00:00+08:00');
  assert.equal(quietUntil(at,prefs),Date.parse('2026-11-15T08:00:00+08:00'));
  const daytime=Date.parse('2026-11-14T13:00:00+08:00');assert.equal(quietUntil(daytime,prefs),daytime);
});

test('money uses integer cents and rejects malformed amounts',()=>{
  assert.equal(cents('0.10')+cents('0.20'),30);assert.equal(cents('1234.56'),123456);
  assert.throws(()=>cents('1.001'));assert.throws(()=>cents('NaN'));
  assert.throws(()=>mutateFinance(emptyFinance(),{op:'unknown'}));
});

async function start(t){
  const directory=await mkdtemp(join(tmpdir(),'journal-public-test-')),key=randomUUID();
  const process=spawn(globalThis.process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url))],{
    env:{...globalThis.process.env,JOURNAL_DATA:directory,JOURNAL_KEY:key,JOURNAL_HOST:'127.0.0.1',JOURNAL_PORT:'0',JOURNAL_SKIP_TIMER:'1',JOURNAL_AI_MODEL:'',JOURNAL_CERT:'',JOURNAL_CERT_KEY:'',JOURNAL_HTTPS:''},
    stdio:['ignore','pipe','pipe']
  });
  let stderr='';process.stderr.on('data',chunk=>{stderr+=chunk;});
  t.after(async()=>{if(process.exitCode===null){const done=once(process,'exit');process.kill();await done;}await rm(directory,{recursive:true,force:true,maxRetries:3});});
  const output=await Promise.race([once(process.stdout,'data').then(([out])=>out.toString()),once(process,'exit').then(()=>{throw Error('Test service stopped: '+stderr);})]);
  const origin=output.match(/http:\/\/localhost:\d+/)?.[0];assert(origin,'Test service should report its random port.');
  async function request(path,{data,cookie,bytes,expected=200}={}){
    const headers={...(cookie?{Cookie:cookie}:{}),...(data!==undefined?{'Content-Type':'application/json'}:bytes?{'Content-Type':'application/octet-stream'}:{})};
    const response=await fetch(origin+'/api/'+path,{method:data!==undefined||bytes?'POST':'GET',headers,body:data!==undefined?JSON.stringify(data):bytes,signal:AbortSignal.timeout(15000)});
    assert.equal(response.status,expected,`Unexpected status for ${path}`);return response;
  }
  const login=async name=>{const r=await request('login',{data:{code:key,name}});return r.headers.get('set-cookie').split(';')[0];};
  const cookie=await login('test-owner');
  return {directory,key,cookie,login,request,json:async(path,data,c=cookie)=>(await request(path,{data,cookie:c})).json()};
}

test('2.2.0 APIs protect batches, devices, recordings and full restore',async t=>{
  const service=await start(t),{json,request,cookie}=service;
  const capture=parse('建立一個名為API文件整理的專案，第一個任務明天核對欄位。第二個任務後天整理範例');
  const batch={requestId:randomUUID(),rows:capture.rows.map(({kind,data})=>({kind,data}))};

  await t.test('atomic capture and idempotent replay',async()=>{
    assert.equal((await json('quick-batch',batch)).count,3);assert.equal((await json('quick-batch',batch)).count,3);
    assert.equal((await json('state')).items.length,3);
    const valid=parse('明天整理資料').rows[0].data,invalid={...parse('後天寄信').rows[0].data,parentId:randomUUID()};
    await request('quick-batch',{cookie,data:{requestId:randomUUID(),rows:[{kind:'item',data:valid},{kind:'item',data:invalid}]},expected:400});
    assert.equal((await json('state')).items.length,3);
  });

  await t.test('revocation and single-use recovery',async()=>{
    const mobile=await service.login('test-mobile'),devices=await json('devices');
    await json('device-action',{action:'revoke',id:devices.devices.find(d=>d.name==='test-mobile').id});
    await request('state',{cookie:mobile,expected:401});
    const {code}=await json('device-action',{action:'recovery'});
    await request('login',{data:{code,name:'recovered-test-device'}});
    await request('login',{data:{code},expected:401});
  });

  const audioId=randomUUID(),bytes=Buffer.alloc(2*1024**2+17,77);
  await t.test('resumable audio parts preserve bytes and finalization is repeatable',async()=>{
    async function part(index){const chunk=bytes.subarray(index*2*1024**2,(index+1)*2*1024**2);await request('audio-part?'+new URLSearchParams({id:audioId,index:String(index),total:'2',bytes:String(bytes.length),mime:'audio/webm',name:'synthetic-storage-fixture.webm',hash:createHash('sha256').update(chunk).digest('hex')}),{cookie,bytes:chunk});}
    await part(0);await part(0);assert.equal(Object.keys((await json('audio-parts?id='+audioId)).parts).length,1);
    await part(1);await json('audio-parts-finish',{id:audioId});await json('audio-parts-finish',{id:audioId});
    assert(Buffer.from(await(await request('audio?id='+audioId,{cookie})).arrayBuffer()).equals(bytes));
  });

  await t.test('full backup restores into a second empty service and rejects damaged audio',async()=>{
    const backup=await json('full-backup-create',{client:{'journal-draft:entry:new':JSON.stringify({data:{title:'synthetic draft'}})}});
    const document=Buffer.from(await(await request('full-backup?name='+backup.name,{cookie})).arrayBuffer());
    assert.equal(document.subarray(0,8).toString(),'JOURNAL2');
    const target=await start(t),preview=await(await target.request('full-backup-stage',{cookie:target.cookie,bytes:document})).json();
    assert.equal(preview.entries,3);assert.equal(preview.audio,1);
    const restored=await target.json('full-backup-restore',{token:preview.token,confirm:'RESTORE'});
    assert(restored.client['journal-draft:entry:new']);assert.equal((await target.json('state')).items.length,3);
    const recovered=Buffer.from(await(await target.request('audio?id='+audioId,{cookie:target.cookie})).arrayBuffer());assert(recovered.equals(bytes));
    const damaged=Buffer.from(document);damaged[damaged.length-1]^=1;
    await request('full-backup-stage',{cookie,bytes:damaged,expected:400});
  });
});
