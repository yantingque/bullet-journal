const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const clock=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export function normalizeEventSchedule(input,prior){
  if(!['E','T'].includes(input.type))return {endTime:'',eventKind:'',recurrence:null,occurrenceDone:[]};
  const endTime=input.endTime??prior?.endTime??'',eventKind=input.eventKind||prior?.eventKind||'event';
  const value=Object.hasOwn(input,'recurrence')?input.recurrence:prior?.recurrence;
  if(!['event','class','meeting'].includes(eventKind)||typeof endTime!=='string'||endTime&&!clock(endTime))throw Error('請填寫有效的事件類型與結束時間。');
  if(endTime&&(!input.time||!clock(input.time)||endTime<=input.time))throw Error('結束時間須晚於開始時間；待定可留空，跨日行程請分開安排。');
  let recurrence=null;
  if(value!=null){
    const until=value.until??'';
    if(typeof value!=='object'||Array.isArray(value)||value.frequency!=='weekly'||!validDate(input.date)||!Array.isArray(value.days)||!value.days.length||value.days.length>7||!value.days.every(n=>Number.isInteger(n)&&n>=0&&n<=6)||typeof until!=='string'||until&&(!validDate(until)||until<input.date))throw Error('固定行程須填開始日期、每週星期；重複至可留空，不能早於開始日期。');
    recurrence={frequency:'weekly',days:[...new Set(value.days)].sort((a,b)=>a-b),until};
  }
  const marks=input.occurrenceDone??prior?.occurrenceDone??[];
  if(!Array.isArray(marks)||marks.length>10000||!marks.every(validDate))throw Error('固定任務的完成日期無效。');
  return {endTime,eventKind,recurrence,occurrenceDone:[...new Set(marks)].sort()};
}
export function eventOnDay(item,day){
  if(!['E','T'].includes(item.type)||item.deleted||item.archived)return false;
  if(!item.recurrence)return item.date===day;
  return Boolean(item.date&&day>=item.date&&(!item.recurrence.until||day<=item.recurrence.until)&&item.recurrence.days.includes(new Date(day+'T00:00:00Z').getUTCDay()));
}
export function expandEventItems(items,from,to){
  if(!validDate(from)||!validDate(to)||to<from)throw Error('行事曆日期區間無效。');
  const count=Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1;
  if(count>370)throw Error('一次最多展開 370 天的行程。');
  const days=Array.from({length:count},(_,i)=>new Date(Date.parse(from+'T00:00:00Z')+i*86400000).toISOString().slice(0,10));
  return items.flatMap(item=>['E','T'].includes(item.type)&&item.recurrence?days.filter(day=>eventOnDay(item,day)).map(day=>occurrenceItem(item,day)): [item]);
}
export const occurrenceCompleted=(item,day)=>item.type==='T'&&Boolean(item.recurrence)&&(item.occurrenceDone||[]).includes(day);
export function occurrenceItem(item,day){return {...item,seriesStart:item.seriesStart||item.date,date:day,occurrenceDay:day,status:occurrenceCompleted(item,day)?'done':item.status};}
export function nextOccurrenceDay(item,from,{includeDone=false}={}){
  if(!item.recurrence||item.archived||item.deleted||item.status==='done'||!validDate(from))return '';
  const first=from>(item.seriesStart||item.date)?from:item.seriesStart||item.date;
  // Each skipped week must contain a saved completion; bound work by the stored history.
  for(let n=0;n<7*((item.occurrenceDone?.length||0)+1);n++){
    const day=new Date(Date.parse(first+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
    if(item.recurrence.until&&day>item.recurrence.until)return '';
    if(eventOnDay(item,day)&&(includeDone||!occurrenceCompleted(item,day)))return day;
  }
  return '';
}
export function completeOccurrence(item,day){
  if(item.type!=='T'||!item.recurrence||item.status==='done'||!validDate(day)||!eventOnDay(item,day))throw Error('請選擇固定任務的有效執行日期。');
  return {...item,occurrenceDone:[...new Set([...(item.occurrenceDone||[]),day])].sort()};
}
export function eventLabel(item){return (item.recurrence?'固定':'')+({class:'課程',meeting:'會議',event:item.type==='T'?'任務':'行程'}[item.eventKind]||'事件')+(item.type==='T'&&['class','meeting'].includes(item.eventKind)?'任務':'');}
export function eventScheduleText(item){
  if(!['E','T'].includes(item.type))return '';
  const repeat=item.recurrence?`每週${item.recurrence.days.map(n=>'日一二三四五六'[n]).join('、')} · ${item.seriesStart||item.date||'開始日期待填'} 起${item.recurrence.until?'，至 '+item.recurrence.until:'，結束日期未定'}`:'';
  const time=item.time?item.time+(item.endTime?'–'+item.endTime:' · 結束時間未定'):item.recurrence||item.eventKind==='class'||item.eventKind==='meeting'?'時間待定':'';
  return [repeat,time].filter(Boolean).join(' · ');
}
