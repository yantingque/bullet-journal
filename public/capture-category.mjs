import {parseNumericTime} from './model.mjs';
export const captureTypes={T:'任務',E:'行程',D:'日常',N:'筆記',J:'日誌',P:'專案'};
export function categoryOf(row){return row.kind==='routine'?(row.data.kind==='birthday'?'B':'D'):['I','R'].includes(row.data.type)?'N':row.data.type;}
export function routineFrom(data,today){
  return {id:data.id,version:0,title:data.title||'',kind:'routine',notes:data.notes||'',start:data.start||data.date||today,
    frequency:data.frequency|| (data.recurrence?'weekly':'quota'),target:data.target??5,targetUnit:data.targetUnit||'days',
    days:[...(data.days||data.recurrence?.days||[])],times:[...(data.times||(data.time?[data.time]:[]))],paused:false};
}
export function validateRoutine(data){
  if(!data.title?.trim())throw Error('請填日常名稱。');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data.start||'')||!Number.isFinite(Date.parse(data.start+'T00:00:00Z'))||new Date(data.start+'T00:00:00Z').toISOString().slice(0,10)!==data.start)throw Error('請填有效的日常開始日期。');
  const times=(data.times||[]).map(t=>parseNumericTime(t));
  if(times.some(t=>!t))throw Error('提醒時間請填 24 小時制，例如 0800、2000。');
  if(data.frequency==='quota'){
    if(!['days','times'].includes(data.targetUnit)||!Number.isInteger(data.target)||data.target<1||data.target>(data.targetUnit==='days'?7:99))throw Error('每週目標請填 1～7 天，或 1～99 次。');
  }else{
    if(!['daily','weekly','monthly'].includes(data.frequency)||!times.length)throw Error('固定日常請設定有效的頻率與至少一個提醒時間。');
    if(data.frequency!=='daily'&&(!Array.isArray(data.days)||!data.days.length||!data.days.every(n=>Number.isInteger(n)&&n>=(data.frequency==='weekly'?0:1)&&n<=(data.frequency==='weekly'?6:31))))throw Error('請選擇每週星期，或填入每月 1～31 日。');
  }
  return {...data,times:[...new Set(times)].sort(),days:data.frequency==='daily'||data.frequency==='quota'?[]:[...new Set(data.days)].sort((a,b)=>a-b)};
}
export function switchCaptureCategory(row,type,today){
  if(!Object.hasOwn(captureTypes,type))throw Error('請選擇有效分類。');
  const current=categoryOf(row);if(current===type)return row;
  row.categoryDrafts??={};row.categoryDrafts[current]=structuredClone(row.data);
  const old=row.data,shared={id:old.id,title:old.title,notes:old.notes||''};
  if(type==='D'){
    row.data={...routineFrom(old,today),...row.categoryDrafts.D,...shared};row.kind='routine';
  }else{
    row.data={id:old.id,version:0,title:old.title,type,status:'open',notes:old.notes||'',date:old.date||old.start||'',time:old.time||old.times?.[0]||'',month:'',next:'',dueDate:'',dueTime:'',dueRemind:'',priority:'',remind:'',parentId:'',
      ...row.categoryDrafts[type],...shared,type};
    // Task/event share the same schedule rather than reviving a stale category copy.
    if(['T','E'].includes(current)&&['T','E'].includes(type))Object.assign(row.data,{...old,type});
    if(type==='J'&&!row.data.date)row.data.date=today;
    row.kind='item';
  }
  row.questions=[];row.confirmed=false;delete row.inheritPlan;
  return row;
}
