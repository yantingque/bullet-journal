import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parseQuickCapture,applySpeechAnswer} from '../public/quick-capture-model.mjs';
import {normalizeEntryProgress,projectProgress} from '../public/task-progress.mjs';
import {emptyFinance,mutateFinance,financeSummary,isReconciled,withdrawalCashAccount} from '../public/finance-model.mjs';
import {filterTransactions} from '../public/finance-search.mjs';
import {startDemo} from '../scripts/demo-server.mjs';
const today='2026-12-21';
test('2.9 voice plans preserve parent, quantities, continuation and explicit dates',()=>{
 const {rows}=parseQuickCapture('明天整理房間分三天做，抽屜已整理兩格共五格，下次從第三格繼續',{today,uuid:randomUUID});
 assert.equal(rows.length,2);assert.equal(rows[0].data.type,'P');assert.equal(rows[0].planDays,3);
 assert.equal(rows[1].data.parentId,rows[0].data.id);assert.deepEqual(rows[1].data.progress,{done:2,total:5,unit:'格'});
 assert.equal(rows[1].data.next,'從第三格繼續');assert.equal(rows[1].data.date,'2026-12-22');assert.equal(rows[1].data.dueDate,'2026-12-24');
 const answer=applySpeechAnswer(rows[1],'已整理三格共五格，下次從第四格繼續',{today});assert.equal(answer.data.progress.done,3);assert.equal(answer.data.next,'從第四格繼續');
});
test('progress validates quantities, completes explicitly and excludes archived work',()=>{
 const partial={done:2,total:5,unit:'格'};assert.equal(normalizeEntryProgress({type:'T',status:'done',progress:partial}).progress.done,5);
 assert.throws(()=>normalizeEntryProgress({type:'T',status:'open',progress:{...partial,done:6}}));
 assert.deepEqual(projectProgress([{type:'T',parentId:'p',status:'active',progress:partial},{type:'T',parentId:'p',status:'done'},{type:'T',parentId:'p',status:'open'},{type:'N',parentId:'p'},{type:'T',parentId:'p',archived:true,status:'done'}],'p'),{total:3,completed:1,percent:47});
});
test('fees are atomic expenses and reconciliation is independent per account',()=>{
 let f=emptyFinance();f.accounts=[{id:'bank',name:'Demo bank',type:'bank',opening:200000},{id:'cash',name:'現金',type:'cash',opening:0}];
 const row={id:'withdraw',type:'transfer',transferKind:'withdrawal',accountId:'bank',toAccountId:'cash',date:today,amount:100000,note:'Synthetic withdrawal'},fee={id:'fee',amount:1500,accountId:'bank',categoryId:'',note:'Synthetic fee'};
 f=mutateFinance(f,{op:'transaction-with-fee',row,fee});assert.equal(withdrawalCashAccount(f).id,'cash');assert.equal(financeSummary(f,today).expenses,1500);assert.equal(financeSummary(f,today).balances.bank,98500);
 f=mutateFinance(f,{op:'reconcile',accountId:'bank',ids:['withdraw'],checked:true});assert(isReconciled(f.transactions[0],'bank'));assert(!isReconciled(f.transactions[0],'cash'));assert.equal(filterTransactions(f,{type:'fee'}).length,1);
 assert.throws(()=>mutateFinance(f,{op:'transaction-with-fee',row,fee:{...fee,amount:-1}}));assert.equal(f.transactions.length,2);
});
test('isolated demo starts seeded, requires its generated code, and replays a batch once',async t=>{
 const demo=await startDemo();t.after(()=>demo.stop());const state=await demo.api('state');assert(state.items.some(i=>i.title==='房間整理'));assert.equal((await demo.api('finance')).data.accounts.length,2);
 const unauthorized=await fetch(demo.origin+'/api/state');assert.equal(unauthorized.status,401);
 const rows=parseQuickCapture('整理書房分兩天做，抽屜已整理1格共4格，下次從第二格繼續',{today:state.day,uuid:randomUUID}).rows;
 const request={requestId:randomUUID(),rows:rows.map(({kind,data})=>({kind,data}))};await demo.api('quick-batch',request);await demo.api('quick-batch',request);
 const after=await demo.api('state');assert.equal(after.items.filter(i=>i.id===rows[1].data.id).length,1);assert.equal(after.items.find(i=>i.id===rows[1].data.id).progress.done,1);
});
