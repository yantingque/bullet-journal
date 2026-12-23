import {eventOnDay,eventLabel,eventScheduleText,occurrenceCompleted} from './event-schedule.mjs';
import { dayKey,shift,sunday,recurringOn } from './model.mjs';
import { pendingBills,money } from './finance-model.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const monthDays=month=>{const count=new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();return Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0'))};
export function wireCalendar({state,request,render,edit,save,finance}) {
  let selected='',mode='month';
  const filters=new Set(['events','tasks','deadlines','routines','bills']);
  function entries(day){const s=state();return s.items.filter(i=>!i.archived&&i.status!=='done').flatMap(item=>{
    const result=[];
    if(((item.type==='E'||item.type==='T'&&item.recurrence)?eventOnDay(item,day):item.date===day)&&((['E','M'].includes(item.type)&&filters.has('events'))||(item.type==='T'&&filters.has('tasks'))||(['N','J','A'].includes(item.type)&&filters.has('notes'))))result.push({item,kind: (occurrenceCompleted(item,day)?'✓ 已完成 · ':'')+(item.type==='T'?(item.recurrence||['class','meeting'].includes(item.eventKind)?eventLabel(item):'排程'):isEvent(item)?item.type==='E'?eventLabel(item):'事件':'筆記'),time:item.time?(item.time+(item.endTime?'–'+item.endTime:'')):item.recurrence||['class','meeting'].includes(item.eventKind)?'時間待定':'全天',drag:!item.recurrence});
    if(item.type==='T'&&item.dueDate===day&&filters.has('deadlines'))result.push({item,kind:'截止',time:item.dueTime||'當日結束',drag:false});
    return result;
  }).sort((a,b)=>a.time.localeCompare(b.time));}
  const isEvent=i=>['E','M'].includes(i.type);
  function bills(day){return filters.has('bills')&&finance()?pendingBills(finance(),day.slice(0,7)).filter(b=>b.date===day):[];}
  function routine(day){const s=state();return filters.has('routines')?recurringOn(s.rules||[],day):[];}
  function rows(day,mini=false){const s=state(),rs=routine(day),done=rs.filter(({id})=>s.marks?.[id]==='done').length;
    return entries(day).map(({item,kind,time,drag})=>`<button class="calendar-entry ${kind==='截止'?'deadline':''}" type="button" data-calendar="edit" data-id="${item.id}" draggable="${drag}"><span>${esc(time)} · ${kind}</span><strong>${esc(item.title)}</strong></button>`).join('')+
      (rs.length?`<div class="calendar-routines">日常 ${day===s.day?done+' / ':''}${rs.length}${mini?'':' 項（詳見日常頁）'}</div>`:'')+
      bills(day).map(b=>`<button type="button" class="calendar-entry bill" data-finance="confirm" data-id="${b.id}" data-date="${day}"><span>待確認 · ${b.type==='expense'?'支出':'收入'}</span><strong>${esc(b.name)} ${money(b.amount)}</strong></button>`).join('');}
  function view(){const s=state();selected ||= s.day;const month=selected.slice(0,7),year=selected.slice(0,4),days=monthDays(month);
    const tool=`<div class="calendar-toolbar"><div class="toolbar"><button class="quiet" data-calendar="prior" aria-label="上一個期間">‹</button><strong>${mode==='year'?year+' 年':mode==='day'?selected:month.replace('-',' 年 ')+' 月'}</strong><button class="quiet" data-calendar="next" aria-label="下一個期間">›</button><button class="quiet" data-calendar="today">今天</button></div><div class="toolbar">${[['month','月'],['week','週'],['day','日'],['year','年']].map(([key,label])=>`<button class="quiet ${mode===key?'selected':''}" data-calendar="mode" data-mode="${key}" aria-pressed="${mode===key}">${label}</button>`).join('')}<button class="primary" data-calendar="new">＋ 新增行程</button></div></div><div class="calendar-filters">${[['events','行程'],['tasks','任務排程'],['deadlines','截止'],['routines','日常摘要'],['bills','帳單'],['notes','筆記']].map(([key,label])=>`<label><input type="checkbox" data-calendar-filter="${key}" ${filters.has(key)?'checked':''}> ${label}</label>`).join('')}</div>`;
    if(mode==='year')return tool+`<div class="calendar-year">${Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')).map(key=>`<button class="panel mini-month" data-calendar="month" data-month="${key}"><h2>${Number(key.slice(5))} 月</h2><div class="mini-grid">${[...'日一二三四五六'].map(d=>'<span>'+d+'</span>').join('')}${'<span></span>'.repeat(new Date(key+'-01T00:00:00Z').getUTCDay())}${monthDays(key).map(d=>`<span class="${d===s.day?'is-today':''} ${entries(d).length?'has-items':''}">${Number(d.slice(-2))}</span>`).join('')}</div></button>`).join('')}</div>`;
    if(mode==='week'||mode==='day'){const start=mode==='week'?sunday(selected):selected,period=Array.from({length:mode==='week'?7:1},(_,i)=>shift(start,i));return tool+`<div class="calendar-week ${mode==='day'?'single-day':''}">${period.map(day=>`<section class="day" data-drop-day="${day}"><header><button class="quiet" data-calendar="day" data-day="${day}"><strong>${day.slice(5)} 週${'日一二三四五六'[new Date(day+'T00:00:00Z').getUTCDay()]}</strong></button></header>${rows(day)||'<p class="empty">尚無安排</p>'}</section>`).join('')}</div>`;}
    return tool+`<div class="calendar-month">${[...'日一二三四五六'].map(d=>`<div class="month-weekday">週${d}</div>`).join('')}${'<span></span>'.repeat(new Date(month+'-01T00:00:00Z').getUTCDay())}${days.map(day=>`<section class="calendar-cell ${day===s.day?'is-today':''} ${day===selected?'is-selected':''}" data-drop-day="${day}"><button class="calendar-date" data-calendar="day-select" data-day="${day}" aria-label="查看 ${day}">${Number(day.slice(-2))}</button><div class="cell-entries">${rows(day,true)}</div><small class="mobile-count">${entries(day).length+bills(day).length?(entries(day).length+bills(day).length)+" 筆":routine(day).length?"日常":""}</small></section>`).join('')}</div><section class="panel spaced"><div class="toolbar"><h2>${selected} 的安排</h2><button class="quiet" data-calendar="day" data-day="${selected}">日檢視</button></div>${rows(selected)||'<p class="empty">當天尚無安排</p>'}</section><section class="panel spaced"><h2>本月待安排</h2>${s.items.filter(i=>!i.archived&&!i.date&&(i.month===month||(i.type==="T"&&!i.month))).map(i=>`<button class="account-row" data-calendar="edit" data-id="${i.id}">${esc(i.title)} <span>安排日期 →</span></button>`).join('')||'<p class="empty">沒有尚未指定日期的月規劃。</p>'}</section>`;
  }
  document.addEventListener('change',event=>{if(event.target.dataset.calendarFilter){const key=event.target.dataset.calendarFilter;event.target.checked?filters.add(key):filters.delete(key);render();}});
  document.addEventListener('click',event=>{const b=event.target.closest('[data-calendar]');if(!b)return;const action=b.dataset.calendar;
    if(action==='edit'){const item=state().items.find(i=>i.id===b.dataset.id);if(item)edit(item);return;}
    if(action==='new'){edit(null,{type:'E',date:selected||state().day});return;}
    if(action==='mode')mode=b.dataset.mode;
    if(action==='today')selected=state().day;
    if(action==='day'||action==='day-select'){selected=b.dataset.day;if(action==='day')mode='day';}
    if(action==='month'){selected=b.dataset.month+'-01';mode='month';}
    if(action==='prior'||action==='next'){const direction=action==='prior'?-1:1;if(mode==='day'||mode==='week')selected=shift(selected,direction*(mode==='week'?7:1));else{const d=new Date(selected.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+direction*(mode==='year'?12:1));selected=d.toISOString().slice(0,10);}}
    render();
  });
  document.addEventListener('dragstart',event=>{const b=event.target.closest('[draggable="true"][data-id]');if(b)event.dataTransfer.setData('application/x-journal-item',b.dataset.id);});
  document.addEventListener('dragover',event=>{if(event.target.closest('[data-drop-day]')&&[...event.dataTransfer.types].includes('application/x-journal-item'))event.preventDefault();});
  document.addEventListener('drop',event=>{const cell=event.target.closest('[data-drop-day]');if(!cell)return;const id=event.dataTransfer.getData('application/x-journal-item'),item=state().items.find(i=>i.id===id);if(!item)return;event.preventDefault();if(item.recurrence){document.querySelector('#message').textContent='固定行程請開啟編輯，修改會套用整組。';return;}const day=cell.dataset.dropDay;if(day===item.date)return;
    if(item.dueDate&&day>item.dueDate&&!confirm('新排程晚於截止日期。要繼續改期嗎？'))return;
    void save({...item,date:day}).catch(error=>document.querySelector('#message').textContent=error.message);
  });
  return{view};
}
