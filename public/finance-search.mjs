import {cents,financeKinds,transactionKind,isReconciled,transactionAccounts,accountMovement,financeSummary} from './finance-model.mjs';
import {shift} from './model.mjs';
export function monthRange(month){return {from:month+'-01',to:month+'-'+String(new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate()).padStart(2,'0')};}
const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export function filterTransactions(finance,input={}){
 const f={from:'',to:'',accountId:'',type:'',categoryId:'',query:'',min:'',max:'',status:'',sort:'date-desc',...input};
 if(f.from&&!validDate(f.from)||f.to&&!validDate(f.to)||f.from&&f.to&&f.from>f.to)throw Error('日期區間無效，結束日不能早於開始日。');
 if(f.accountId&&!finance.accounts.some(a=>a.id===f.accountId))throw Error('篩選帳戶已變更，請重新選擇。');
 if(f.type&&!Object.hasOwn(financeKinds,f.type)&&f.type!=='fee')throw Error('交易類型無效。');
 if(f.status&&!['checked','unchecked'].includes(f.status))throw Error('對帳狀態無效。');
 const min=f.min===''?null:cents(f.min),max=f.max===''?null:cents(f.max);if(min!==null&&min<0||max!==null&&max<0||min!==null&&max!==null&&min>max)throw Error('金額範圍請填正數，最大金額不能小於最小金額。');
 const query=String(f.query||'').normalize('NFKC').toLowerCase().trim();if(query.length>200)throw Error('關鍵字最多 200 字。');
 const transactions=new Map(finance.transactions.map(tx=>[tx.id,tx])),accounts=new Map(finance.accounts.map(a=>[a.id,a.name])),categories=new Map(finance.categories.map(c=>[c.id,c.name]));
 return finance.transactions.map((tx,index)=>({tx,index})).filter(({tx})=>{
  if(f.from&&tx.date<f.from||f.to&&tx.date>f.to||f.accountId&&!transactionAccounts(tx).includes(f.accountId))return false;
  if(f.type&&(f.type==='fee'?!tx.feeForId:transactionKind(tx)!==f.type))return false;
  const category=tx.type==='refund'?transactions.get(tx.originId)?.categoryId:tx.categoryId;
  if(f.categoryId&&category!==f.categoryId)return false;
  if(min!==null&&Math.abs(tx.amount)<min||max!==null&&Math.abs(tx.amount)>max)return false;
  if(f.status&&(isReconciled(tx,f.accountId)!==(f.status==='checked')))return false;
  return !query||[tx.note,accounts.get(tx.accountId),accounts.get(tx.toAccountId),categories.get(category),financeKinds[transactionKind(tx)],tx.feeForId?'手續費':'',transactions.get(tx.feeForId)?.note].filter(Boolean).join(' ').normalize('NFKC').toLowerCase().includes(query);
 }).sort((a,b)=>f.sort==='date-asc'?a.tx.date.localeCompare(b.tx.date)||a.index-b.index:f.sort==='amount-desc'?Math.abs(b.tx.amount)-Math.abs(a.tx.amount)||b.index-a.index:f.sort==='amount-asc'?Math.abs(a.tx.amount)-Math.abs(b.tx.amount)||b.index-a.index:b.tx.date.localeCompare(a.tx.date)||b.index-a.index).map(({tx})=>tx);
}
export function reconciliationSummary(finance,accountId,from,to){
 const account=finance.accounts.find(a=>a.id===accountId);if(!account)throw Error('請先選擇要核對的帳戶。');
 const rows=filterTransactions(finance,{accountId,from,to}),opening=from?financeSummary(finance,shift(from,-1)).balances[accountId]:account.opening;
 const change=rows.reduce((n,tx)=>n+accountMovement(tx,accountId),0),checked=rows.filter(tx=>isReconciled(tx,accountId)).length;
 return {opening,closing:opening+change,incoming:rows.reduce((n,tx)=>n+Math.max(0,accountMovement(tx,accountId)),0),outgoing:rows.reduce((n,tx)=>n-Math.min(0,accountMovement(tx,accountId)),0),total:rows.length,checked,unchecked:rows.length-checked};
}
