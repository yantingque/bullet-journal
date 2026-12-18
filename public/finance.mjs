import { cents, money, financeSummary, pendingBills } from './finance-model.mjs';
import { parseFinanceVoice } from './finance-voice.mjs';
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const financeView = () => '<div id="finance-content"><p class="muted">載入帳務中…</p></div>';
const names = {expense:'支出',income:'收入',transfer:'轉帳／繳卡費',refund:'退款',adjust:'餘額調整'};
export function wireFinance({request, today, changed, uuid}) {
  let data,version,summary,month='',busy=false,opening=false,entry,ruleDate;
  const dialog = document.createElement('dialog'); dialog.id='finance-editor';
  dialog.setAttribute('aria-labelledby','finance-editor-title');
  dialog.innerHTML=`<form><header class="dialog-head"><h2 id="finance-editor-title">記一筆</h2><button type="button" data-close class="quiet" aria-label="關閉記帳">✕</button></header><div data-fields></div><p data-status role="status"></p><button type="button" data-reload class="quiet" hidden>讀取最新帳務，保留輸入</button><footer class="dialog-actions"><button type="submit" class="primary">儲存帳務</button></footer></form>`;
  document.body.append(dialog);
  const voice=document.createElement('dialog');voice.id='finance-voice';voice.innerHTML='<form><header class="dialog-head"><h2>語音／多筆記帳</h2><button type="button" class="quiet" data-close>關閉</button></header><label>說出或輸入收支<textarea rows="4" maxlength="6000" placeholder="午餐 120 元，用現金；交通 30 元，用信用卡"></textarea></label><button type="button" class="quiet" data-record>麥克風輸入</button><button type="button" class="quiet" data-parse>解析並預覽</button><p data-status role="status"></p><div data-preview></div><footer class="dialog-actions"><button class="primary" type="submit" disabled>新增勾選帳目</button></footer></form>';document.body.append(voice);
  let voiceRows=[],nativeListening=false;
  const voiceStatus=voice.querySelector('[data-status]');
  voice.querySelector('[data-close]').onclick=()=>{if(!busy)voice.close();};voice.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  const resetVoice=()=>{voiceRows=[];voice.querySelector('[data-preview]').replaceChildren();voice.querySelector('[type=submit]').disabled=true;};
  voice.querySelector('textarea').oninput=resetVoice;
  addEventListener('journal-native-speech',e=>{if(!nativeListening)return;nativeListening=false;if(voice.open){voice.querySelector('textarea').value+=(voice.querySelector('textarea').value?'；':'')+String(e.detail||'');resetVoice();voiceStatus.textContent='請解析並核對金額、日期、分類及帳戶。';}});
  voice.querySelector('[data-record]').onclick=()=>{
    if(window.JournalAndroid?.recognize){nativeListening=true;window.JournalAndroid.recognize('zh-TW');return;}
    const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Speech){voiceStatus.textContent='可使用鍵盤語音輸入，或安裝 Android 版。';return;}
    const recognition=new Speech();recognition.lang='zh-TW';recognition.onresult=e=>{voice.querySelector('textarea').value+=(voice.querySelector('textarea').value?'；':'')+e.results[0][0].transcript;resetVoice();voiceStatus.textContent='請解析並核對金額、日期、分類及帳戶。';};recognition.onerror=()=>voiceStatus.textContent='語音辨識未完成，可重試或直接輸入。';recognition.start();
  };
  voice.querySelector('[data-parse]').onclick=()=>{try{voiceRows=parseFinanceVoice(voice.querySelector('textarea').value,data,today()).map(row=>({...row,id:uuid()}));if(!voiceRows.length||voiceRows.length>50)throw new Error('一次請輸入 1 至 50 筆收支。');
    voice.querySelector('[data-preview]').innerHTML=voiceRows.map((r,index)=>`<fieldset data-index="${index}"><label><input type="checkbox" data-selected checked> ${names[r.type]}</label><div class="fields"><label>日期<input data-field="date" type="date" value="${r.date}"></label><label>金額<input data-field="amount" inputmode="decimal" value="${r.amount/100}"></label><label>分類<select data-field="categoryId">${option(data.categories.filter(c=>c.type===r.type),r.categoryId)}</select></label><label>帳戶<select data-field="accountId">${option(data.accounts,r.accountId)}</select></label></div><label>備註<input data-field="note" maxlength="1000" value="${esc(r.note)}"></label></fieldset>`).join('');
    voice.querySelector('[type=submit]').disabled=false;voiceStatus.textContent='分類與帳戶為推測，請核對後新增。';}catch(error){resetVoice();voiceStatus.textContent=error.message;}};
  voice.querySelector('form').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;voice.querySelector('[type=submit]').disabled=true;try{const rows=[...voice.querySelectorAll('fieldset')].filter(el=>el.querySelector('[data-selected]').checked).map(el=>{const r={...voiceRows[Number(el.dataset.index)]};for(const field of el.querySelectorAll('[data-field]'))r[field.dataset.field]=field.dataset.field==='amount'?cents(field.value):field.value;return r;});if(!rows.length)throw new Error('請至少勾選一筆帳目。');await commit({op:'batch-transactions',rows});voice.close();}catch(error){voiceStatus.textContent=error.message;}finally{busy=false;voice.querySelector('[type=submit]').disabled=false;}};
  const form=dialog.querySelector('form'), fields=dialog.querySelector('[data-fields]'), status=dialog.querySelector('[data-status]'),reload=dialog.querySelector('[data-reload]');
  let kind, draftKey;
  const local = {get(key){try{return JSON.parse(localStorage.getItem(key))}catch{return null}},set(key,v){try{localStorage.setItem(key,JSON.stringify(v))}catch{status.textContent='草稿無法保存在此裝置，請先儲存。'}}};
  function persist(){if(dialog.open&&draftKey)local.set(draftKey,Object.fromEntries(new FormData(form)));}
  form.addEventListener('input',persist); form.addEventListener('change',persist);window.addEventListener('beforeunload',persist);
  async function read(){const r=await request('finance');data=r.data;version=r.version;summary=r.summary;month ||= today().slice(0,7);return r;}
  const option=(rows,value)=>rows.filter(row=>!row.paused||row.id===value).map(row=>`<option value="${esc(row.id)}" ${row.id===value?'selected':''}>${esc(row.name)}${row.paused?'（已停用）':''}</option>`).join('');
  async function commit(input){const r=await request('finance',{version,...input});data=r.data;version=r.version;summary=r.summary;await changed(r);render();return r;}
  function render(){
    const view=document.querySelector('#finance-content');if(!view||!data)return;
    const stats=financeSummary(data,month+'-01'), txs=data.transactions.filter(tx=>tx.date.startsWith(month)).sort((a,b)=>b.date.localeCompare(a.date));
    const cat=id=>data.categories.find(c=>c.id===id)?.name||'',account=id=>data.accounts.find(a=>a.id===id)?.name||'帳戶';
    view.innerHTML=`<div class="toolbar finance-toolbar"><label>月份<input type="month" id="finance-month" value="${month}"></label><button class="primary" data-finance="transaction">＋ 記一筆</button><button class="quiet" data-finance="voice">語音／多筆</button><button class="quiet" data-finance="budget">設定預算</button><button class="quiet" data-finance="rule">固定收支</button></div>
    <div class="money-metrics"><section><small>本月支出（扣退款）</small><strong>${money(stats.expenses)}</strong></section><section><small>剩餘預算</small><strong class="${stats.remaining<0?'warning':''}">${stats.remaining===null?'尚未設定':money(stats.remaining)}</strong></section><section><small>本月收入</small><strong>${money(stats.income)}</strong></section><section><small>代繳費用</small><strong>${money(stats.pending)}</strong></section></div>
    <div class="finance-columns"><section class="panel"><div class="toolbar"><h2>帳戶餘額 <span>截至今天</span></h2><button class="quiet" data-finance="account">＋ 帳戶</button></div><p class="muted">信用卡負數代表尚未繳款。轉帳與繳卡費不重複計支出。</p>${data.accounts.map(a=>`<button class="account-row" data-finance="account" data-id="${a.id}"><span>${esc(a.name)} <small>${{cash:'現金',bank:'銀行',credit:'信用卡'}[a.type]}</small></span><strong>${money(summary.balances[a.id]||0)}</strong></button>`).join('')||'<p class="empty">先新增現金、銀行或信用卡帳戶。</p>'}</section>
    <section class="panel"><div class="toolbar"><h2>分類花費</h2><button class="quiet" data-finance="category">＋ 分類</button></div>${data.categories.filter(c=>c.type==='expense').map(c=>`<div class="budget-row"><button class="quiet" data-finance="category" data-id="${c.id}">${esc(c.name)}${c.paused?"（已停用）":""}</button><strong>${money(stats.categories[c.id]||0)}</strong><small>${data.budgets[month]?.categories[c.id]?'/ '+money(data.budgets[month].categories[c.id]):''}</small></div>`).join('')}</section></div>
    <section class="panel spaced"><h2>待確認收支</h2><p class="muted">確認實際金額與帳戶才入帳；日期 31 遇短月份使用月底。</p>${pendingBills(data,month).map(r=>`<div class="bill-row"><span>${r.date} · ${esc(r.name)} · ${names[r.type]} ${money(r.amount)}</span><button class="quiet" data-finance="confirm" data-id="${r.id}" data-date="${r.date}">確認入帳</button></div>`).join('')||'<p class="empty">沒有待確認的固定收支。</p>'}<details><summary>管理固定收支</summary>${data.rules.map(r=>`<button class="account-row" data-finance="rule" data-id="${r.id}"><span>${esc(r.name)} · 每月 ${r.day} 日${r.paused?' · 已暫停':''}</span><strong>${money(r.amount)}</strong></button>`).join('')}</details></section>
    <section class="panel spaced"><h2>本月明細 <span>${txs.length} 筆</span></h2>${txs.map(tx=>`<div class="transaction-row"><button class="entry-main" data-finance="transaction" data-id="${tx.id}"><strong>${esc(tx.note||cat(tx.categoryId)||names[tx.type])}</strong><small>${tx.date} · ${esc(account(tx.accountId))}${tx.type==='transfer'?' → '+esc(account(tx.toAccountId)):''} · ${names[tx.type]}${tx.ruleId?' · 固定收支':''}</small></button><strong>${tx.type==='expense'?'-':tx.type==='income'||tx.type==='refund'?'+':''}${money(tx.amount)}</strong><button class="quiet" data-finance="delete" data-id="${tx.id}">刪除</button></div>`).join('')||'<p class="empty">本月尚無帳目。</p>'}</section>`;
    view.querySelector('#finance-month').onchange=e=>{month=e.target.value||today().slice(0,7);render();};
  }
  function txFields(row={}) {
    return `<div class="fields"><label>類型<select name="type">${Object.entries(names).map(([key,label])=>`<option value="${key}" ${row.type===key?'selected':''}>${label}</option>`).join('')}</select></label><label>日期<input name="date" type="date" value="${esc(row.date||today())}" required></label><label>金額（元）<input name="amount" inputmode="decimal" value="${row.amount===undefined?'':row.amount/100}" required></label><label>帳戶<select name="accountId" required>${option(data.accounts,row.accountId)}</select></label><label data-to>轉入帳戶<select name="toAccountId">${option(data.accounts,row.toAccountId)}</select></label><label data-category>分類<select name="categoryId">${option(data.categories,row.categoryId)}</select></label><label data-origin>原消費<select name="originId"><option value="">請選擇</option>${data.transactions.filter(t=>t.type==='expense').map(t=>`<option value="${t.id}" ${t.id===row.originId?'selected':''}>${esc(t.date+' '+(t.note||'消費')+' '+money(t.amount))}</option>`).join('')}</select></label></div><label>備註／調整原因<textarea name="note" maxlength="1000" rows="3">${esc(row.note||'')}</textarea></label><p class="muted">餘額調整可輸入負數，其餘金額填正數。信用卡繳款請選轉帳。</p>`;
  }
  function typeFields(){
    const type=form.elements.type?.value;
    if(kind==='rule'){const select=form.elements.categoryId,selected=select.value;select.innerHTML=option(data.categories.filter(c=>c.type===type),selected);return;}
    if(kind!=='transaction')return;
    fields.querySelector('[data-to]').hidden=type!=='transfer'; fields.querySelector('[data-origin]').hidden=type!=='refund';fields.querySelector('[data-category]').hidden=!['expense','income'].includes(type);
    const select=form.elements.categoryId, selected=select.value;
    select.innerHTML=option(data.categories.filter(c=>c.type===type),selected);
  }
  async function open(nextKind='transaction',id,billDay){
    if(busy||opening||dialog.open)return;
    opening=true;
    try{
      await read();kind=nextKind;ruleDate=billDay||'';
      if(kind==='voice'){resetVoice();voiceStatus.textContent='每筆說明金額與帳戶，解析後可修改及取消勾選。';voice.showModal();return;}
      entry=kind==='transaction'?data.transactions.find(t=>t.id===id):kind==='account'?data.accounts.find(a=>a.id===id):kind==='rule'?data.rules.find(r=>r.id===id):kind==='category'?data.categories.find(c=>c.id===id):null;
      if(nextKind==='confirm') {const rule=data.rules.find(r=>r.id===id);if(!rule)throw new Error('找不到固定收支。');entry={...rule,id:uuid(),ruleId:rule.id,ruleDate:billDay,date:billDay,note:rule.name};kind='transaction';}
      if(['transaction','rule'].includes(kind)&&!data.accounts.length){kind='account';entry=null;}
      draftKey='journal-finance-draft:'+kind+':'+(entry?.id||'new');
      dialog.querySelector('h2').textContent={transaction:'記一筆',account:'帳戶設定',budget:'每月預算',category:'新增分類',rule:'固定收支'}[kind];
      if(kind==='transaction')fields.innerHTML=txFields(entry);
      if(kind==='account')fields.innerHTML=`<label>帳戶名稱<input name="name" required maxlength="60" value="${esc(entry?.name||'')}"></label><label>類型<select name="type">${[['cash','現金'],['bank','銀行'],['credit','信用卡']].map(([key,label])=>`<option value="${key}" ${entry?.type===key?'selected':''}>${label}</option>`).join('')}</select></label><label>期初餘額（元）<input name="opening" inputmode="decimal" value="${(entry?.opening||0)/100}" required></label><p class="muted">信用卡已有欠款請填負數，例如 -3000；新增交易會在此餘額上計算。</p><div class="fields"><label>結帳日（信用卡選填）<input name="closingDay" type="number" min="1" max="31" value="${entry?.closingDay||''}"></label><label>繳款日（信用卡選填）<input name="paymentDay" type="number" min="1" max="31" value="${entry?.paymentDay||''}"></label></div>`;
      if(kind==='budget')fields.innerHTML=`<label>月份<input name="month" type="month" value="${month}" required></label><label>總預算（元）<input name="total" inputmode="decimal" value="${(data.budgets[month]?.total||0)/100}" required></label><details><summary>分類預算（選填）</summary>${data.categories.filter(c=>c.type==='expense').map(c=>`<label>${esc(c.name)}<input name="category-${c.id}" inputmode="decimal" value="${(data.budgets[month]?.categories[c.id]||0)/100}"></label>`).join('')}</details>`;
      if(kind==='category')fields.innerHTML=`<label>分類名稱<input name="name" maxlength="40" value="${esc(entry?.name||'')}" required></label><label>類型<select name="type"><option value="expense">支出</option><option value="income" ${entry?.type==='income'?'selected':''}>收入</option></select></label><label><input type="checkbox" name="paused" ${entry?.paused?'checked':''}> 停用（保留歷史紀錄）</label>`;
      if(kind==='rule')fields.innerHTML=`<label>名稱<input name="name" maxlength="80" required value="${esc(entry?.name||'')}"></label><div class="fields"><label>收支類型<select name="type"><option value="expense">支出</option><option value="income" ${entry?.type==='income'?'selected':''}>收入</option></select></label><label>金額（元）<input name="amount" inputmode="decimal" required value="${(entry?.amount||0)/100}"></label><label>每月幾日<input name="day" type="number" min="1" max="31" required value="${entry?.day||1}"></label><label>開始日期<input name="startDate" type="date" required value="${entry?.startDate||today()}"></label><label>帳戶<select name="accountId" required>${option(data.accounts,entry?.accountId)}</select></label><label>分類<select name="categoryId">${option(data.categories,entry?.categoryId)}</select></label></div><label><input name="paused" type="checkbox" ${entry?.paused?'checked':''}> 暫停產生待確認收支</label>`;
      typeFields();
      const draft=local.get(draftKey);
      if(draft&&confirm('此裝置有未儲存的帳務草稿，要恢復嗎？')) {
        if(form.elements.type&&draft.type) {form.elements.type.value=draft.type;typeFields();}
        for(const [key,value] of Object.entries(draft)){const el=form.elements[key];if(el){if(el.type==='checkbox')el.checked=value==='on';else el.value=value;}}
      }
      status.textContent=kind==='account'&&!data.accounts.length?'請先建立付款帳戶，之後就能記帳。':'';reload.hidden=true;
      form.querySelector('[type=submit]').disabled=false;dialog.showModal();
    }catch(error){document.querySelector('#message').textContent=error.message;}
    finally{opening=false;}
  }
  form.elements;form.addEventListener('change',e=>{if(e.target.name==='type')typeFields();});
  reload.onclick=async()=>{try{await read();reload.hidden=true;status.textContent='已讀取最新帳務，輸入仍保留，請核對後再儲存。';form.querySelector('[type=submit]').disabled=false;}catch(e){status.textContent=e.message;}};
  form.onsubmit=async e=>{
    e.preventDefault();if(busy)return;busy=true;form.querySelector('[type=submit]').disabled=true;
    try{
      const v=Object.fromEntries(new FormData(form)),row={...(entry||{}),id:entry?.id||uuid()};let input;
      if(kind==='transaction')input={op:'transaction',row:{...row,type:v.type,date:v.date,amount:cents(v.amount),accountId:v.accountId,toAccountId:v.toAccountId||'',categoryId:v.categoryId||'',originId:v.originId||'',note:v.note||''}};
      if(kind==='account')input={op:'account',row:{...row,name:v.name.trim(),type:v.type,opening:cents(v.opening),closingDay:Number(v.closingDay)||0,paymentDay:Number(v.paymentDay)||0}};
      if(kind==='category')input={op:'category',row:{...row,name:v.name.trim(),type:v.type,paused:v.paused==='on'}};
      if(kind==='budget')input={op:'budget',month:v.month,budget:{total:cents(v.total),categories:Object.fromEntries(data.categories.filter(c=>c.type==='expense').map(c=>[c.id,cents(v['category-'+c.id]||0)]))}};
      if(kind==='rule')input={op:'rule',row:{...row,name:v.name.trim(),type:v.type,amount:cents(v.amount),day:Number(v.day),startDate:v.startDate,accountId:v.accountId,categoryId:v.categoryId,paused:v.paused==='on'}};
      await commit(input);try{localStorage.removeItem(draftKey)}catch{}draftKey=null;dialog.close();
    }catch(error){status.textContent=error.message;reload.hidden=error.status!==409;persist();}
    finally{busy=false;form.querySelector('[type=submit]').disabled=!reload.hidden;}
  };
  dialog.querySelector('[data-close]').onclick=()=>{if(!busy){persist();dialog.close();}};
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();else persist();});
  document.addEventListener('click',e=>{const button=e.target.closest('[data-finance]');if(!button||busy)return;
    if(button.dataset.finance==='delete')void(async()=>{if(!confirm('刪除這筆帳目？帳戶餘額與預算會重新計算。'))return;busy=true;try{await commit({op:'delete-transaction',id:button.dataset.id})}catch(error){document.querySelector('#message').textContent=error.message}finally{busy=false}})();
    else void open(button.dataset.finance,button.dataset.id,button.dataset.date);
  });
  return {open,load:async()=>{if(dialog.open||voice.open){render();return;}try{await read();render()}catch(e){const el=document.querySelector('#finance-content');if(el)el.textContent=e.message;}},editing:()=>dialog.open||voice.open};
}
