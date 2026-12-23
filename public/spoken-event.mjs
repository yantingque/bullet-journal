import {spokenNumber} from './voice-work.mjs';
export function parseSpokenEvent(raw,{today,dateFor,clockFor}){
  const weekly=raw.match(/每(?:個)?(?:週|周|星期|禮拜)([0-6日天一二三四五六](?:(?:[、,，和跟]|到|至|-|～)(?:週|周|星期|禮拜)?[0-6日天一二三四五六])*)(?![天次練])/);
  const course=/上課|課程/.test(raw),meeting=/開會|會議/.test(raw);
  if(!course&&!meeting||!weekly&&!course||/^(?:幫我)?(?:新增|建立|設定)(?:一個)?日常/.test(raw)||/準備.*(?:上課|課程|會議)|整理.*(?:課程|會議)|會議記錄|課程筆記/.test(raw))return null;
  const normalizeMD=text=>text.replace(/(^|[^\d/])(\d{1,2})\/(\d{1,2})(?:日|號)?/g,'$1$2月$3日');
  const end=raw.match(/(?:重複至|直到|到|至|結束日期(?:是|為)?)[\s]*((?:\d{4}[年/.-])?\d{1,2}[月/]\d{1,2}[日號]?)/);
  const startPart=weekly?raw.slice(0,weekly.index):end?raw.slice(0,end.index):raw;
  const date=dateFor(normalizeMD(startPart),today)||'';
  const until=end?dateFor(normalizeMD(end[1]),date||today):'';
  const numeral='[0-9零〇一二兩三四五六七八九十]+';
  const qualifier='凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚間|今晚|明晚';
  const token=`(?:\\d{1,2}[:：]\\d{2}|(?:(?:${qualifier})\\s*)?${numeral}[點点時](?:半|一刻|三刻|${numeral}分)?)`;
  const range=raw.match(new RegExp(`(${token})\\s*(?:到|至|~|～|-)\\s*(${token})`));
  const inherited=(range?.[1]||raw).match(new RegExp(qualifier))?.[0]||'';
  const time=range?clockFor(range[1],inherited):clockFor(raw);
  const endTime=/結束時間(?:是|為)?待定|幾點結束(?:還)?不確定/.test(raw)?'':range?clockFor(range[2],inherited):'';
  let days=weekly?[...weekly[1].matchAll(/[0-6日天一二三四五六]/g)].map(m=>spokenNumber(m[0])):[];
  if(weekly&&/到|至|-|～/.test(weekly[1])&&days.length===2){const [from,to]=days;days=Array.from({length:(to-from+7)%7+1},(_,i)=>(from+i)%7);}
  days=[...new Set(days)].sort((a,b)=>a-b);
  const name=raw.match(/課程(?:名稱)?(?:是|為|叫做?|[:：])\s*([^，,。\n]+)/)||raw.match(/上課[，,\s]*(?:是|為)\s*([^，,。\n]+)/);
  let title=course?(name?name[1].trim():'上課'):'開會';if(name&&!/課程$/.test(title))title+='課程';
  const place=raw.match(/(?:地點|地址)(?:在|是|為|[:：])\s*([^，,。]+)/)||(!course?raw.match(/(?:去|到|上)([^，,\s]+?)開會/):null);
  const detail=raw.match(/(?:備註|內容)(?:是|為|[:：])\s*([^，,。]+)/);
  return {title,eventKind:course?'class':'meeting',date,time,endTime,recurrence:weekly?{frequency:'weekly',days,until:until||''}:null,
    notes:[place?'地點：'+place[1].trim():'',detail?.[1]?.trim()].filter(Boolean).join('\n'),
    questions:[...(!date?['請填這個行程的開始日期。']:[]),...(end&&!until?['結束日期無法辨識，請確認重複至日期。']:[])]};
}
