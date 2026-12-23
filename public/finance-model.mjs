export const money = cents => 'NT$' + (cents / 100).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
export const financeKinds={expense:'支出',income:'收入',transfer:'轉帳／繳卡費',withdrawal:'提領現金',refund:'退款',adjust:'餘額調整'};
export const transactionKind=tx=>tx.type==='transfer'&&tx.transferKind==='withdrawal'?'withdrawal':tx.type;
export const transactionAccounts=tx=>tx.type==='transfer'?[tx.accountId,tx.toAccountId]:[tx.accountId];
export const accountMovement=(tx,accountId)=>tx.type==='transfer'?(tx.accountId===accountId?-tx.amount:tx.toAccountId===accountId?tx.amount:0):tx.accountId===accountId?(tx.type==='expense'?-tx.amount:tx.amount):0;
export const isReconciled=(tx,accountId='')=>{const checked=id=>Object.hasOwn(tx.reconciled||{},id)&&Boolean(tx.reconciled[id]);return accountId?transactionAccounts(tx).includes(accountId)&&checked(accountId):transactionAccounts(tx).every(checked);};
export function withdrawalCashAccount(f){return f.accounts.find(a=>a.type==='cash'&&a.id===f.withdrawalAccountId)||f.accounts.find(a=>a.type==='cash'&&a.name.trim()==='現金')||f.accounts.find(a=>a.type==='cash');}
export function cents(value) {
  const text = String(value).trim();
  if (!/^-?\d{1,9}(?:\.\d{1,2})?$/.test(text)) throw new Error('金額請輸入數字，最多兩位小數。');
  const [whole, fraction = ''] = text.replace('-', '').split('.');
  const result = (Number(whole) * 100 + Number(fraction.padEnd(2, '0'))) * (text.startsWith('-') ? -1 : 1);
  if (!Number.isSafeInteger(result)) throw new Error('金額超出範圍。');
  return result;
}
const check = (condition, message) => { if (!condition) throw new Error(message); };
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
const text = (value, max) => typeof value === 'string' && value.length <= max;
const amount = value => Number.isSafeInteger(value) && Math.abs(value) <= 99999999999;
export function emptyFinance() {
  return { accounts: [], transactions: [], rules: [], budgets: {}, categories: [
    ...['飲食','交通','居住','購物','娛樂','學習','健康','其他'].map((name,index) => ({id:'expense-'+index,name,type:'expense'})),
    ...['薪資','獎金','其他'].map((name,index) => ({id:'income-'+index,name,type:'income'}))
  ] };
}
export function validateFinance(value) {
  const f = structuredClone(value);
  check(f && ['accounts','transactions','rules','categories'].every(key => Array.isArray(f[key])) && f.budgets && typeof f.budgets === 'object' && !Array.isArray(f.budgets), '記帳資料格式無效。');
  for (const [key,max] of [['accounts',100],['transactions',20000],['rules',200],['categories',200]]) {
    check(f[key].length <= max, '記帳項目超過上限。');
    const seen = new Set();
    for (const row of f[key]) { check(row && id(row.id) && !seen.has(row.id), '記帳項目識別碼重複或無效。'); seen.add(row.id); }
  }
  for (const account of f.accounts) check(text(account.name,60) && account.name.trim() && ['cash','bank','credit'].includes(account.type) && amount(account.opening) &&
    (!account.closingDay || Number.isInteger(account.closingDay) && account.closingDay >= 1 && account.closingDay <= 31) &&
    (!account.paymentDay || Number.isInteger(account.paymentDay) && account.paymentDay >= 1 && account.paymentDay <= 31), '帳戶名稱、類型、餘額或結帳日期無效。');
  for (const category of f.categories) check(text(category.name,40) && category.name.trim() && ['expense','income'].includes(category.type), '分類格式無效。');
  const account = key => f.accounts.some(row => row.id === key);
  const category = (key,type) => f.categories.some(row => row.id === key && row.type === type);
  const transactionMap=new Map(f.transactions.map(row=>[row.id,row])),refundTotals=new Map();
  if(f.withdrawalAccountId!==undefined)check(f.accounts.some(a=>a.id===f.withdrawalAccountId&&a.type==='cash'),'預設提領帳戶必須是現有的現金帳戶。');
  const feeParents=new Set();
  const ruleDates = new Set();
  for (const tx of f.transactions) {
    check(['expense','income','transfer','refund','adjust'].includes(tx.type) && date(tx.date) && amount(tx.amount) && tx.amount !== 0 &&
      (tx.type === 'adjust' || tx.amount > 0) && account(tx.accountId) && text(tx.note,1000), '收支日期、金額、帳戶或備註無效。');
    if (['expense','income'].includes(tx.type)) check(category(tx.categoryId,tx.type), '請選擇對應的收支分類。');
    if (tx.type === 'transfer') check(account(tx.toAccountId) && tx.toAccountId !== tx.accountId, '轉入與轉出帳戶必須不同。');
    if(tx.transferKind!==undefined){check(tx.type==='transfer'&&tx.transferKind==='withdrawal','提領標記只能用於帳戶轉帳。');check(f.accounts.find(a=>a.id===tx.accountId)?.type==='bank'&&f.accounts.find(a=>a.id===tx.toAccountId)?.type==='cash','提領需從銀行帳戶轉入現金帳戶。');}
    if(tx.balanceBefore!==undefined||tx.balanceAfter!==undefined)check(tx.type==='adjust'&&Number.isSafeInteger(tx.balanceBefore)&&amount(tx.balanceAfter)&&tx.balanceAfter-tx.balanceBefore===tx.amount,'餘額校正的前後差額不符。');
    if(tx.feeForId!==undefined){const parent=transactionMap.get(tx.feeForId);check(tx.type==='expense'&&parent?.type==='transfer'&&parent.id!==tx.id&&parent.date===tx.date&&!feeParents.has(parent.id),'手續費必須連回同日轉帳或提領，且每筆只能有一筆手續費。');feeParents.add(parent.id);}
    if(tx.reconciled!==undefined)check(tx.reconciled&&typeof tx.reconciled==='object'&&!Array.isArray(tx.reconciled)&&Object.entries(tx.reconciled).every(([key,at])=>transactionAccounts(tx).includes(key)&&typeof at==='string'&&at.length<=40&&Number.isFinite(Date.parse(at))),'對帳紀錄的帳戶或時間無效。');
    if (tx.type === 'refund') {const origin=transactionMap.get(tx.originId);check(origin?.type==='expense'&&origin.date<=tx.date,'退款須連回已存在的支出，且日期不能早於原消費。');refundTotals.set(tx.originId,(refundTotals.get(tx.originId)||0)+tx.amount);}
    if (tx.type === 'adjust') check(tx.note.trim(), '餘額調整請填寫原因。');
    if (tx.ruleId) {
      check(f.rules.some(rule => rule.id === tx.ruleId) && date(tx.ruleDate), '固定收支來源無效。');
      const key = tx.ruleId + ':' + tx.ruleDate; check(!ruleDates.has(key), '這筆固定收支已入帳。'); ruleDates.add(key);
    }
  }
  for (const origin of f.transactions.filter(tx => tx.type === 'expense')) {
    check((refundTotals.get(origin.id)||0) <= origin.amount, '累計退款不可超過原消費金額。');
  }
  for (const rule of f.rules) check(text(rule.name,80) && rule.name.trim() && ['income','expense'].includes(rule.type) && amount(rule.amount) && rule.amount > 0 &&
    account(rule.accountId) && category(rule.categoryId,rule.type) && Number.isInteger(rule.day) && rule.day >= 1 && rule.day <= 31 && date(rule.startDate), '固定收支欄位無效。');
  check(Object.keys(f.budgets).length <= 1200, '預算月份超過上限。');
  for (const [month,budget] of Object.entries(f.budgets)) {
    check(/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) && budget && amount(budget.total) && budget.total >= 0 && budget.categories && typeof budget.categories === 'object' && !Array.isArray(budget.categories), '預算格式無效。');
    for (const [key,value] of Object.entries(budget.categories)) check(category(key,'expense') && amount(value) && value >= 0, '分類預算無效。');
  }
  return f;
}
export function pendingBills(f, month) {
  const last = new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();
  const posted=new Set(f.transactions.filter(tx=>tx.ruleId).map(tx=>tx.ruleId+':'+tx.ruleDate));
  return f.rules.filter(rule => !rule.paused).map(rule => ({...rule,date:month+'-'+String(Math.min(rule.day,last)).padStart(2,'0')}))
    .filter(rule => rule.date >= rule.startDate && !posted.has(rule.id+':'+rule.date));
}
export function financeSummary(f, day) {
  const month = day.slice(0,7), txs = f.transactions.filter(tx => tx.date.startsWith(month));
  const net = rows => rows.reduce((sum,tx) => sum + (tx.type === 'expense' ? tx.amount : tx.type === 'refund' ? -tx.amount : 0),0);
  const expenses = net(txs), budget = f.budgets[month]?.total ?? null;
  const categories=Object.fromEntries(f.categories.filter(c=>c.type==='expense').map(c=>[c.id,0])),byId=new Map(f.transactions.map(tx=>[tx.id,tx]));
  for(const tx of txs){const category=tx.type==='refund'?byId.get(tx.originId)?.categoryId:tx.categoryId;if(tx.type==='expense'||tx.type==='refund')categories[category]=(categories[category]||0)+(tx.type==='refund'?-tx.amount:tx.amount);}
  const balances = Object.fromEntries(f.accounts.map(a => [a.id,a.opening]));
  for (const tx of f.transactions.filter(tx => tx.date <= day)) {
    balances[tx.accountId] += ['expense','transfer'].includes(tx.type) ? -tx.amount : tx.amount;
    if (tx.type === 'transfer') balances[tx.toAccountId] += tx.amount;
  }
  return {month,day,today:net(txs.filter(tx => tx.date === day)),expenses,budget,remaining:budget === null ? null : budget-expenses,
    income:txs.filter(tx => tx.type === 'income').reduce((sum,tx) => sum+tx.amount,0),pending:pendingBills(f,month).filter(r=>r.type==='expense').reduce((sum,r)=>sum+r.amount,0),categories,balances};
}
export function mutateFinance(prior, input) {
  const f = structuredClone(prior), row = input.row;
  function prepared(tx){const result={...tx},previous=f.transactions.find(t=>t.id===tx.id),same=previous&&['type','amount','date','accountId','toAccountId'].every(key=>(previous[key]||'')===(tx[key]||''));delete result.reconciled;if(same&&previous.reconciled)result.reconciled=structuredClone(previous.reconciled);return result;}
  if(input.op==='transaction-with-fee'){
    check(row&&id(row.id),'交易識別碼無效。');check(!row.feeForId,'請從原轉帳或提領修改手續費。');
    if(input.editing===true)check(f.transactions.some(tx=>tx.id===row.id),'原交易已被其他裝置刪除，請關閉編輯並重新核對。');
    const oldFee=f.transactions.find(tx=>tx.feeForId===row.id),fee=input.fee;
    if(fee){check(row.type==='transfer'&&id(fee.id)&&fee.id!==row.id&&(!f.transactions.some(tx=>tx.id===fee.id)||oldFee?.id===fee.id),'手續費識別碼或來源無效。');check(amount(fee.amount)&&fee.amount>0,'手續費金額必須大於零。');}
    if(oldFee&&!fee)check(!f.transactions.some(tx=>tx.originId===oldFee.id),'手續費已有退款，請先處理退款再移除手續費。');
    const main=prepared(row);let feeRow;
    if(fee){let categoryId=fee.categoryId;if(!categoryId){const existing=f.categories.find(c=>c.type==='expense'&&c.name==='手續費'&&!c.paused);categoryId=existing?.id||('fee-category-'+fee.id);if(!existing){let n=1;while(f.categories.some(c=>c.id===categoryId))categoryId='fee-category-'+fee.id+'-'+n++;f.categories.push({id:categoryId,name:'手續費',type:'expense'});}}feeRow=prepared({id:fee.id,type:'expense',amount:fee.amount,date:row.date,accountId:fee.accountId,categoryId,note:String(fee.note||'手續費').slice(0,1000),feeForId:row.id});}
    f.transactions=f.transactions.filter(tx=>tx.id!==row.id&&tx.feeForId!==row.id);f.transactions.push(main);if(feeRow)f.transactions.push(feeRow);
    if(main.transferKind==='withdrawal'&&!f.withdrawalAccountId)f.withdrawalAccountId=main.toAccountId;
    return validateFinance(f);
  }
  if(input.op==='reconcile'){
    check(f.accounts.some(a=>a.id===input.accountId)&&typeof input.checked==='boolean'&&Array.isArray(input.ids)&&input.ids.length>0&&input.ids.length<=200&&new Set(input.ids).size===input.ids.length,'請選帳戶並勾選 1 至 200 筆對帳項目。');
    check(input.ids.every(key=>f.transactions.some(tx=>tx.id===key&&transactionAccounts(tx).includes(input.accountId))),'對帳項目已變動或不屬於這個帳戶，尚未變更核對狀態。');const at=new Date().toISOString();
    for(const tx of f.transactions.filter(tx=>input.ids.includes(tx.id)))tx.reconciled=Object.fromEntries([...Object.entries(tx.reconciled||{}).filter(([key])=>key!==input.accountId),...(input.checked?[[input.accountId,at]]:[])]);
    return validateFinance(f);
  }
  if (['account','category','rule','transaction'].includes(input.op)) {
    check(row && id(row.id), '項目識別碼無效。');
    const key = {account:'accounts',category:'categories',rule:'rules',transaction:'transactions'}[input.op];
    const index = f[key].findIndex(item => item.id === row.id);
    const value=input.op==='transaction'?prepared(row):row;if (index >= 0) f[key][index] = value; else f[key].push(value);
    if(input.op==='transaction'&&row.transferKind==='withdrawal'&&!f.withdrawalAccountId)f.withdrawalAccountId=row.toAccountId;
  } else if (input.op === 'batch-transactions') {
    check(Array.isArray(input.rows)&&input.rows.length>0&&input.rows.length<=50,'一次可新增 1 至 50 筆收支。');
    check(input.rows.every(row=>row&&id(row.id)&&!f.transactions.some(tx=>tx.id===row.id)), '批次帳目重複，請重新預覽。');
    f.transactions.push(...input.rows.map(prepared));
  } else if (input.op === 'delete-transaction') {
    const affected=[input.id,...f.transactions.filter(tx=>tx.feeForId===input.id).map(tx=>tx.id)];check(!f.transactions.some(tx => affected.includes(tx.originId)), '此交易或手續費已有退款，請先移除退款再刪除。');
    check(f.transactions.some(tx => tx.id === input.id), '找不到這筆收支。');
    f.transactions = f.transactions.filter(tx => !affected.includes(tx.id));
  } else if(input.op==='reorder-accounts'){
    check(Array.isArray(input.ids)&&input.ids.length===f.accounts.length&&new Set(input.ids).size===input.ids.length&&input.ids.every(key=>f.accounts.some(a=>a.id===key)),'帳戶順序已變動，請重新載入後再排序。');
    f.accounts=input.ids.map(key=>f.accounts.find(a=>a.id===key));
  } else if(input.op==='balance'){
    check(row&&id(row.id)&&f.accounts.some(a=>a.id===row.accountId)&&date(row.date)&&amount(row.target)&&Number.isSafeInteger(row.expectedBalance)&&text(row.note,1000)&&row.note.trim(),'請填寫有效的帳戶、日期、實際餘額與調整原因。');
    check(!f.transactions.some(tx=>tx.id===row.id),'這筆餘額校正已存在，請核對後再操作。');
    const current=financeSummary(f,row.date).balances[row.accountId];check(current===row.expectedBalance,'帳戶餘額已更新，請重新核對調整差額。');
    const delta=row.target-current;check(delta!==0,'餘額沒有變動，不需要新增調整。');check(amount(delta),'調整差額超過可記錄範圍。');
    f.transactions.push({id:row.id,type:'adjust',date:row.date,accountId:row.accountId,amount:delta,note:row.note.trim(),balanceBefore:current,balanceAfter:row.target});
  } else if (input.op === 'budget') f.budgets[input.month] = input.budget;
  else throw new Error('不支援的記帳操作。');
  return validateFinance(f);
}
