import {expandEventItems} from './event-schedule.mjs';
import { agenda, reminders, recurringNotices, recurringOn, shift } from './model.mjs';
import { pendingBills, financeSummary } from './finance-model.mjs';
import {quietUntil} from './reminder-plan.mjs';
export function androidSnapshot(state,finance=null) {
  const {today,next}=agenda(state.items,state.day);
  const pending=today.filter(i=>i.type==='T'&&i.status!=='done');
  const now=new Date();
  const due=[...reminders(state.items,state.settings||{},now),...recurringNotices(state.rules||[],state.marks||{},now)];
  const alarms=[];
  const add=(id,at,title,body,task='')=>{if(Number.isFinite(at)&&at>Date.now()&&at<Date.now()+8*86400000)alarms.push({id,at,title,body,task});};
  for(const item of expandEventItems(state.items,state.day,shift(state.day,7)).filter(i=>!i.archived&&i.status!=='done')){
    if(item.date&&item.time&&item.remind!=='')add('start:'+item.id+(item.type==='E'||item.recurrence?':'+item.date:''),Date.parse(item.date+'T'+item.time+':00+08:00')-Number(item.remind)*60000,item.title,'排程 '+item.date+' '+item.time,item.id);
    if(item.type==='T'&&item.dueDate&&item.dueRemind){const at=item.dueTime?Date.parse(item.dueDate+'T'+item.dueTime+':00+08:00'):Date.parse(shift(item.dueDate,1)+'T00:00:00+08:00');add('due:'+item.id,at-Number(item.dueRemind)*60000,'截止提醒 · '+item.title,item.dueDate+' '+(item.dueTime||'當天結束'),item.id);}
  }
  for(let n=0;n<7;n++){
    const day=shift(state.day,n);
    for(const rule of (state.rules||[]).filter(r=>r.kind==='routine'&&r.frequency==='quota'&&!r.paused&&r.start<=day)){
      const marks=(state.routineCounts?.[rule.id]||[]).filter(d=>d>=new Date(day+'T00:00:00Z').toISOString().slice(0,10)&&d<=day);
      const weekMarks=(state.routineCounts?.[rule.id]||[]).filter(d=>d>=shift(day,-new Date(day+'T00:00:00Z').getUTCDay())&&d<=day);
      if((rule.targetUnit==='days'?new Set(weekMarks).size:weekMarks.length)<rule.target&&!(rule.targetUnit==='days'&&marks.length))for(const time of rule.times||[])add('quota:'+rule.id+':'+day+':'+time,Date.parse(day+'T'+time+':00+08:00'),rule.title,'日常每週目標 · '+time);
    }
    for(const occurrence of recurringOn(state.rules||[],day))if(occurrence.time&&(day!==state.day||!state.marks?.[occurrence.id]))add('routine:'+occurrence.id,Date.parse(day+'T'+occurrence.time+':00+08:00'),occurrence.rule.title,'日常 · '+occurrence.time);
    if(state.settings?.daily)add('daily:'+day,Date.parse(day+'T'+state.settings.daily+':00+08:00'),'今日安排','點一下查看今日行程與任務');
    if(state.settings?.review)add('review:'+day,Date.parse(day+'T'+state.settings.review+':00+08:00'),'晚間回顧','核對今天尚未完成的事項');
    if(state.settings?.weekly&&new Date(day+'T00:00:00Z').getUTCDay()===0)add('weekly:'+day,Date.parse(day+'T'+state.settings.weekly+':00+08:00'),'本週安排','每週從週日開始，點一下查看行事曆。');
    for(const rule of (state.rules||[]).filter(r=>r.kind==='birthday'&&!r.paused)){
      const birthdayDay=shift(day,Number(rule.lead)||0);
      if(birthdayDay.slice(5)===rule.monthDay&&birthdayDay>=rule.start){const time=rule.times?.[0]||'09:00';add('birthday:'+rule.id+':'+day,Date.parse(day+'T'+time+':00+08:00'),'生日提醒 · '+rule.title,'生日 · '+birthdayDay);}
    }
    if(finance){
      for(const bill of pendingBills(finance,day.slice(0,7)).filter(b=>b.date===day))add('bill:'+bill.id+':'+day,Date.parse(day+'T09:00:00+08:00'),'固定收支 · '+bill.name,'請核對實際金額與帳戶後入帳。');
      const last=new Date(Number(day.slice(0,4)),Number(day.slice(5,7)),0).getDate();
      for(const account of finance.accounts.filter(a=>a.type==='credit')){
        if(account.paymentDay&&Number(day.slice(-2))===Math.min(account.paymentDay,last))add('credit-payment:'+account.id+':'+day,Date.parse(day+'T09:00:00+08:00'),'信用卡繳款日 · '+account.name,'請依銀行帳單核對應繳金額，繳款請記為帳戶轉帳。');
        if(account.closingDay&&Number(day.slice(-2))===Math.min(account.closingDay,last))add('credit-closing:'+account.id+':'+day,Date.parse(day+'T09:00:00+08:00'),'信用卡結帳日 · '+account.name,'請核對本期帳單與繳款日期。');
      }
    }
  }
  for(const n of state.noticeSnoozes||[])add(n.id,n.at,n.title,n.body);
  for(const alarm of alarms)alarm.at=quietUntil(alarm.at,state.reminderPreferences);
  return {day:state.day,updatedAt:state.offline||state.offlinePending?0:Date.now(),pendingWrites:state.offlinePending||0,offline:Boolean(state.offline),next:next?{id:next.id,title:next.title,time:next.time||'',dueTime:next.dueTime||'',note:next.next||''}:null,count:pending.length,
    upcoming:today.filter(i=>i.type==='E'||i.type==='M').map(i=>({title:i.title,time:i.time||''})).slice(0,3),
    reminders:quietUntil(now.getTime(),state.reminderPreferences)===now.getTime()?due.slice(0,100):[],alarms:[...new Map(alarms.map(alarm=>[alarm.id,alarm])).values()].sort((a,b)=>a.at-b.at).slice(0,100)};
}
