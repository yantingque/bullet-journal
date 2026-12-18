export const money = cents => 'NT$' + (cents / 100).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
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
  const ruleDates = new Set();
  for (const tx of f.transactions) {
    check(['expense','income','transfer','refund','adjust'].includes(tx.type) && date(tx.date) && amount(tx.amount) && tx.amount !== 0 &&
      (tx.type === 'adjust' || tx.amount > 0) && account(tx.accountId) && text(tx.note,1000), '收支日期、金額、帳戶或備註無效。');
    if (['expense','income'].includes(tx.type)) check(category(tx.categoryId,tx.type), '請選擇對應的收支分類。');
    if (tx.type === 'transfer') check(account(tx.toAccountId) && tx.toAccountId !== tx.accountId, '轉入與轉出帳戶必須不同。');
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
  if (['account','category','rule','transaction'].includes(input.op)) {
    check(row && id(row.id), '項目識別碼無效。');
    const key = {account:'accounts',category:'categories',rule:'rules',transaction:'transactions'}[input.op];
    const index = f[key].findIndex(item => item.id === row.id);
    if (index >= 0) f[key][index] = row; else f[key].push(row);
  } else if (input.op === 'batch-transactions') {
    check(Array.isArray(input.rows)&&input.rows.length>0&&input.rows.length<=50,'一次可新增 1 至 50 筆收支。');
    check(input.rows.every(row=>row&&id(row.id)&&!f.transactions.some(tx=>tx.id===row.id)), '批次帳目重複，請重新預覽。');
    f.transactions.push(...input.rows);
  } else if (input.op === 'delete-transaction') {
    check(!f.transactions.some(tx => tx.originId === input.id), '此支出已有退款，請先移除退款再刪除。');
    check(f.transactions.some(tx => tx.id === input.id), '找不到這筆收支。');
    f.transactions = f.transactions.filter(tx => tx.id !== input.id);
  } else if (input.op === 'budget') f.budgets[input.month] = input.budget;
  else throw new Error('不支援的記帳操作。');
  return validateFinance(f);
}
