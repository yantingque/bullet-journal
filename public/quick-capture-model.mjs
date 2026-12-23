import {parseSpokenEvent} from './spoken-event.mjs';
import {shift,sunday,parseNumericDate,parseNumericTime} from './model.mjs';
import {spokenNumber,spokenWorkProgress,expandSpokenWorkPlan,applyWorkPlanDates} from './voice-work.mjs';
export {spokenNumber} from './voice-work.mjs';
const number='[0-9零〇一二兩三四五六七八九十]+';
export function spokenDate(text,today){
 const iso=text.match(/(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})[日號]?/);if(iso)return parseNumericDate(iso[1]+iso[2].padStart(2,'0')+iso[3].padStart(2,'0'),today);
 const md=text.match(new RegExp(`(${number})月(${number})[日號]`));if(md)return parseNumericDate(String(spokenNumber(md[1])).padStart(2,'0')+String(spokenNumber(md[2])).padStart(2,'0'),today);
 const rel=text.match(/大後天|後天|後日|明天|明日|明晚|今天|今日|今晚|昨天|昨日/);if(rel)return shift(today,{'大後天':3,'後天':2,'後日':2,'明天':1,'明日':1,'明晚':1,'今天':0,'今日':0,'今晚':0,'昨天':-1,'昨日':-1}[rel[0]]);
 const week=text.match(/(下下|下|本|這)?(?:週|周|星期|禮拜)([日天一二三四五六])/);if(week){let day=shift(sunday(today),({'下下':14,'下':7}[week[1]]||0)+spokenNumber(week[2]));if(!week[1]&&day<today)day=shift(day,7);return day;}
 return '';
}
export function spokenClock(text,inherited=''){
 const digital=text.match(/(?:^|[^\d])(\d{1,2})[:：](\d{2})(?!\d)/);if(digital)return parseNumericTime(digital[1].padStart(2,'0')+digital[2]);
 const numeric=text.match(/(?:時間|排在|定在|於|在)\s*([0-2]\d[0-5]\d)(?!\d)/);if(numeric)return parseNumericTime(numeric[1]);
 const match=text.match(new RegExp(`(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚間|今晚|明晚)?\s*(${number})[點点時](半|一刻|三刻|(?:${number})分?)?`));if(!match)return /午夜|凌晨零點/.test(text)?'00:00':/正午/.test(text)?'12:00':'';
 let hour=spokenNumber(match[2]),minute=match[3]==='半'?30:match[3]==='一刻'?15:match[3]==='三刻'?45:match[3]?spokenNumber(match[3].replace(/分$/,'')):0;const p=match[1]||inherited||text.match(/凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚間|今晚|明晚/)?.[0]||'';
 if(hour<=12){if(/下午|晚上|晚間|傍晚|今晚|明晚/.test(p)&&hour<12)hour+=12;if(/上午|凌晨|早上|早晨/.test(p)&&hour===12)hour=0;if(p==='中午'&&hour<11)hour+=12;}
 return parseNumericTime(String(hour).padStart(2,'0')+String(minute).padStart(2,'0'));
}
function stripSchedule(text){return text.replace(/(?:\d{4}[年/.-])?\d{1,2}[月/.-]\d{1,2}[日號]?/g,'').replace(new RegExp(`${number}月${number}[日號]`,'g'),'').replace(/(?:下下|下|本|這)?(?:週|周|星期|禮拜)[日天一二三四五六]|大後天|後天|後日|明天|明日|明晚|今天|今日|今晚|昨天|昨日/g,'').replace(new RegExp(`(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚間)?\s*${number}[點点時](?:半|一刻|三刻|${number}分?)?`,'g'),'').replace(/\d{1,2}[:：]\d{2}/g,'').trim();}
function polished(text){const t=text.replace(/^[，,\s]*(?:請|幫我|我想要?|我要|再|然後|新增|建立|設定|記錄|記下|加上|一個是|另一個是|[一二兩三四五六七八九十\d]+個|幾個|子任務|任務|待辦|事件|行程|筆記|日誌|日常(?:任務)?)+/u,'').replace(/^[，,\s]+|[，,\s]+$/g,'').replace(/^(?:我)?有(?:一個|一場)\s*/,'');
 const meeting=t.match(/^(?:(?:上午|下午|早上|早晨|中午|晚上|晚間)\s*)?(?:有(?:一個|個|一場|場)?|要參加|要開|開個)?(會議|開會)(.*)$/s);
 if(meeting){const tail=meeting[2],topic=tail.match(/^[，,\s]*(?:在[，,\s]+)?(?:會議)?(?:內容|主題|議題)(?:是|為|[:：])?\s*(.+)$/s);if(!tail.trim()||topic)return {title:meeting[1],notes:topic?.[1]?.trim()||'',kindHint:'meeting'};}
 const shopping=t.match(/^(?:(?:記得|提醒我|晚點|稍後|等一下|要|去|到)\s*)*(全聯|家樂福|超市|便利商店|市場)?(?:購買|採買|買)(.+)$/s);
 if(shopping&&/跟|、|還有|以及|和/.test(shopping[2]))return {title:shopping[1]?shopping[1]+'購物':'購物',notes:[shopping[1]?'地點：'+shopping[1]:'','購物清單：'+shopping[2].trim().replace(/[，,]\s*、/g,'、')].filter(Boolean).join('\n'),kindHint:'shopping',timeHint:t.match(/晚點|稍後|等一下/)?.[0]};
 const location=t.match(/^(.+?)[，,\s]*(?:地點|地址)(?:是|在|為|[:：])\s*(.*)$/s);
 if(location){const subject=location[1].replace(/[，,\s]+$/g,'').replace(/的$/,''),detail=subject.match(/^(.+?)[，,]?\s*(?:備註|筆記|內容)(?:是|為|[:：])?\s*(.+)$/s);return {title:detail?detail[1].trim():subject,notes:[detail?.[2]?.trim(),'地點：'+(location[2].trim()||'未提供')].filter(Boolean).join('\n')};}
 const python=t.match(/(?:讀|學習?|練習)\s*(Python)\s*(?:看|觀看)?(?:教學)?影片(?:內容)?(?:看到|到|進度到)(.+)/i);if(python)return {title:'學習 Python',notes:`觀看 Python 教學影片，進度至${python[2].trim()}相關內容。`};
 const detail=t.match(/^(.+?)[，,]?\s*(?:筆記|內容|備註)(?:是|為|[:：])?\s*(.+)$/s);return detail?{title:detail[1].trim(),notes:detail[2].trim()}:{title:t.split(/[，,。]/)[0].trim(),notes:t};
}
export function splitSpeech(text){
 let s=text.normalize('NFKC').replace(/([0-9零〇一二兩三四五六七八九十])\s+(?=[年月日號點时時])/g,'$1').replace(/([年月])\s+(?=[0-9零〇一二兩三四五六七八九十])/g,'$1').replace(/(?:然後)?(?:上一個不算|上一個取消|取消上一個)/g,'\n#CANCEL#\n');
 const expected=spokenNumber(s.match(/(?:新增|建立|加上|設定)\s*([一二兩三四五六七八九十\d]+)個(?=\s*(?:任務|待辦|日常|事件|行程|筆記|日誌|今天|明天|明日|後天))/)?.[1]||'');
 s=s.replace(/[，,、]\s*(?=(?:新增)?子任務)/g,'\n');
 s=s.replace(/(?:還有[，,\s]*){2,}/g,'還有').replace(/(?:另一個是|一個是|第[一二三四五六七八九十\d]+(?:個|項)(?:是|任務|待辦)?)/g,'\n');
 s=s.replace(/(?:然後)?還有/g,(word,at)=>{const prior=s.slice(0,at).split(/[\n；;。]/).at(-1),tail=s.slice(at+word.length).trim();return !(Number.isFinite(expected)&&expected>1)&&/(?:買|購買|採買)/.test(prior)&&! /^(?:明天|後天|今天|新增|建立|每|整理|準備|寄|回覆|取消|買|去|開會|運動|讀|聯絡|打電話|寫|做|完成|繳|辦理|提醒|上課|參加)/.test(tail)?'、':'\n';}).replace(/另外|接著|再(?:幫我)?(?:新增|加上|加|來|記)(?:一個|一項|一筆)?/g,'\n').replace(/[；;。\n]+/g,'\n');
 s=s.replace(/跟|以及|和(?=(?:每天|每日|明天|後天|今天|新增|每週|每周))/g,(v,at)=>{const tail=s.slice(at+v.length);return /^(?:每天|每日|明天|後天|今天|新增|每週|每周|運動|讀英文|買|回覆|整理)/.test(tail)||Number.isFinite(expected)&&expected>1?'\n':v;});
 s=s.replace(/[，,]\s*(?=(?:幫我)?(?:新增|建立|(?:明天|後天|今天|下週)[^，,]{0,20}(?:任務|開會)|(?:每日|每天)|取消上一個|#CANCEL#))/g,'\n');
 const rows=[];for(let part of s.split('\n')){part=part.trim().replace(/^[，,]+|[，,]+$/g,'');if(!part)continue;if(part==='#CANCEL#'){rows.pop();continue;}if(/^(?:幫我|請)?(?:新增|建立|設定)(?:[一二兩三四五六七八九十\d幾]+個)?(?:任務|待辦|日常|事件|行程)[，,\s]*$/.test(part))continue;rows.push(part);}return {rows,expected:Number.isFinite(expected)?expected:null};
}
export function parseQuickCapture(text,{today,items=[],uuid=()=>crypto.randomUUID()}={}){
 const plan=expandSpokenWorkPlan(text,{dateFor:s=>spokenDate(s,today),stripDates:stripSchedule,clockFor:spokenClock});
 const split=splitSpeech(plan.text),rows=[];let category=text.match(/(?:新增|建立|設定).{0,5}(日常|事件|行程|筆記|日誌|任務|待辦)/)?.[1]||'',projectId='';
 for(const raw of split.rows){
  const work=spokenWorkProgress(raw);
  if(work.next&& !work.text && !work.progress && rows.at(-1)?.data.type==='T'){rows.at(-1).data.next=work.next;rows.at(-1).source+='，'+raw;continue;}
  const id=uuid(),command=raw.match(/(?:把|將)(.+?)(?:延後|延遲)([一二兩三四五六七八九十\d]+)天/),move=raw.match(/(?:把|將)(.+?)(?:改到|改成|移到)(.+)/);
  if(command||move){const m=command||move,target=items.filter(i=>i.type==='T'&&!i.deleted&&!i.archived&&i.title.toLowerCase().includes(m[1].trim().toLowerCase())),prior=target.length===1?target[0]:null,date=command?prior?.date?shift(prior.date,spokenNumber(command[2])):'':spokenDate(move[2],today);rows.push({key:id,kind:'item',action:'update',targetQuery:m[1],targetId:prior?.id||'',candidates:target.map(i=>i.id),data:prior?{...prior,date}: {id,version:0,type:'T',title:m[1],date,notes:'',status:'open'},source:raw,questions:prior?date?[]:['原項目沒有排程，請指定日期。']:['請選擇要修改的既有任務。']});continue;}
  const scheduled=parseSpokenEvent(raw,{today,dateFor:spokenDate,clockFor:spokenClock});
  if(scheduled&&category!=='日常'){
    const {questions,...schedule}=scheduled;const data={id,version:0,type:['任務','待辦'].includes(category)?'T':'E',status:'open',...schedule,next:'',month:'',priority:'',remind:'',dueDate:'',dueTime:'',dueRemind:'',parentId:''};
    rows.push({key:id,kind:'item',data,source:raw,questions});continue;
  }
  const freq=/(每天|每日|天天|每一天|每一日|每(?:個)?(?:週|周|星期|禮拜|月))/.test(raw)||category==='日常',birthday=/生日/.test(raw);
  if(freq||birthday){const match=raw.match(/(?:每(?:週|周|星期|禮拜)|一[週周])([一二兩三四五六七八九十\d]+)(天|次|練)/),time=spokenClock(raw),weeklyText=raw.match(/(?:每(?:個)?(?:週|周|星期|禮拜)|星期|禮拜)([0-6日天一二三四五六](?:(?:[、,，和跟]|到|至|-|～)(?:週|周|星期|禮拜)?[0-6日天一二三四五六])*)/),weekly=weeklyText?[...weeklyText[1].matchAll(/[0-6日天一二三四五六]/g)].map(m=>spokenNumber(m[0])):[];if(weeklyText&&/到|至|-|～/.test(weeklyText[1])&&weekly.length===2){const [from,to]=weekly;weekly.splice(0,2,...Array.from({length:(to-from+7)%7+1},(_,n)=>(from+n)%7));}const monthly=raw.match(new RegExp(`每(?:個)?月(${number}(?:日|號)?(?:[、,，和跟]${number}(?:日|號)?)*)`));
   let title=raw.replace(/(?:幫我|請)?(?:新增|建立|設定)(?:[一二兩三四五六七八九十\d幾]+個)?(?:日常(?:任務)?|生日)?/g,'').replace(/每天|每日|天天|每一天|每一日/g,'').replace(/(?:每(?:週|周|星期|禮拜)|一[週周])[一二兩三四五六七八九十\d]+(?:天|次|練)/g,'');title=title.replace(weeklyText?.[0]||/^$/,'').replace(monthly?.[0]||/^$/,'');title=stripSchedule(title).replace(/^[，,\s]+|[，,\s]+$/g,'');
   const date=spokenDate(raw,today),quota=!birthday&&!monthly&&!weekly.length&&!time,frequency=match||quota?'quota':monthly?'monthly':weekly.length?'weekly':'daily';
   const data={id,version:0,kind:birthday?'birthday':'routine',title:polished(title).title||title,frequency,days:monthly?[...monthly[1].matchAll(new RegExp(number,'g'))].map(m=>spokenNumber(m[0])):weekly,times:time?[time]:[],target:match?spokenNumber(match[1]):7,targetUnit:match&&match[2]!=='天'?'times':'days',monthDay:date.slice(5),lead:0,start:today};rows.push({key:id,kind:'routine',data,source:raw,questions:[...(birthday&&!date?['生日是幾月幾日？']:[]),...((birthday||frequency!=='quota')&&!time?['要在幾點提醒？']:[])]});continue;}
  const project=raw.match(/(?:建立|新增|開)(?!(?:一個)?(?:子任務|任務|待辦))(?:一個)?(?:名為|叫做?|名稱是)?[「『"]?([^，,。\n]+?)[」』"]?(?:的)?(?:新)?專案(?:[，,]|$)/)||raw.match(/(?:建立|新增)(?:一個)?專案(?:叫做?|名為|[:：])(.+)/);
  let type=project?'P':/(?:日誌|日記)/.test(raw)?'J':/筆記/.test(raw)?'N':/想法|點子/.test(raw)?'I':/反思/.test(raw)?'R':/生日|重要日子/.test(raw)?'M':/(?:事件|行程|聚餐|出席|參加|約診|開會)/.test(raw)&&!/準備|資料|會議記錄/.test(raw)?'E':category==='筆記'?'N':category==='日誌'?'J':category==='事件'||category==='行程'?'E':'T';
  const deadline=raw.match(/(?:截止(?:到|日期)?|期限(?:是|到)?|最晚|之前要|前要交)[:：]?(.+)/),dateText=type==='T'?spokenWorkProgress(deadline?raw.slice(0,deadline.index):raw).text:deadline?raw.slice(0,deadline.index):raw;
  let date=spokenDate(dateText,today),time=spokenClock(dateText),dueDate=deadline?spokenDate(deadline[1],today)||date:'',dueTime=deadline?spokenClock(deadline[1]):'';
  const range=raw.match(new RegExp(`(${number})月(${number})[日號]?\s*(?:到|至|~|～)\s*(?:(${number})月)?(${number})[日號]`));if(range){date=spokenDate(`${range[1]}月${range[2]}日`,today);dueDate=spokenDate(`${range[3]||range[1]}月${range[4]}日`,date||today);}
  if(type==='J'&&!date)date=today;
  const parent=raw.match(/(?:放在|歸到|歸在|加入|上級專案(?:是|為)?|專案是)[「『"]?([^，,。]+?)[」』"]?(?:專案|底下|下面|[，,。]|$)/),parentName=parent?.[1]?.trim();const matches=parentName?[...items,...rows.filter(r=>r.kind==='item'&&r.data.type==='P').map(r=>r.data)].filter(i=>i.type==='P'&&!i.deleted&&!i.archived&&i.title.toLowerCase()===parentName.toLowerCase()):[];
  let clean=stripSchedule((deadline?raw.slice(0,deadline.index):type==='T'?work.text:raw).replace(range?.[0]||/^$/,'' )).replace(/(?:優先(?:順序)?[一二三123]|最優先|高優先|低優先|普通優先)/g,'').replace(/^(?:(?:內容(?:為|是)|在|期間|進行)\s*)+/,'');if(parent)clean=clean.replace(parent[0],'');const content=polished(clean);if(type==='T'&&work.progress&&/^(?:抽屜|桌面|房間|衣櫃|櫃子|文件|書桌|衣服|物品)$/.test(content.title)&&/(?:已整理|整理了|已收拾|收拾了)/.test(raw)){content.title='整理'+content.title;}if(project){content.title=project[1].replace(/^(?:一個|名為|叫做?|名稱是)|的$/g,'').replace(/[「」『』"]/g,'').trim();content.notes='';projectId=id;category='任務';}
  const explicitTask=category==='任務'||category==='待辦'||/(?:新增|建立|設定|記錄|記下)\s*(?:[一二兩三四五六七八九十\d]+個)?\s*(?:子任務|任務|待辦)/.test(raw);
  if(content.kindHint==='shopping'&&!['筆記','日誌'].includes(category)){type='T';if(content.timeHint&&!time)content.notes+='\n時間：'+content.timeHint+'（待確認）';}
  if(content.kindHint==='meeting'&&!explicitTask&&!['筆記','日誌'].includes(category)&&!parentName&&!projectId&&!deadline)type='E';
  const noteIsDetail=type==='N'&&category!=='筆記'&&/[，,]\s*筆記(?:是|為|[:：])?/.test(raw);
  if(noteIsDetail&&explicitTask)type='T';
  const interview=/面試|複試|筆試/.test(content.title)&&!/^(?:準備|練習|研究|查詢|確認|安排|預約|整理|撰寫)|模擬|面試(?:準備|資料|題|問題|心得)/.test(content.title);
  if((type==='T'||noteIsDetail)&&!explicitTask&&!deadline&&interview&&date&&time&&!parentName&&!projectId&&!work.progress)type='E';
  const data={id,version:0,type,title:content.title||'待確認項目',notes:content.notes,date,time:date?time:'',dueDate,dueTime,status:'open',next:type==='T'?work.next||'':'',...(type==='T'&&work.progress?{progress:work.progress}:{}),month:'',priority:/最優先|高優先|優先(?:順序)?[一1]/.test(raw)?'1':/低優先|優先(?:順序)?[三3]/.test(raw)?'3':/普通優先|優先(?:順序)?[二2]/.test(raw)?'2':'',remind:/提醒/.test(raw)&&date&&time?'0':'',dueRemind:deadline&&/提醒/.test(raw)&&dueDate?'0':'',parentId:['T','N'].includes(type)?matches[0]?.id||projectId:''};
  rows.push({key:id,kind:'item',data,source:raw,parentName:parentName||'',questions:[...(content.timeHint&&!time?['「'+content.timeHint+'」是幾點？請補時間，或確認先不排程。']:[]),...(type==='T'&&work.warning?[work.warning]:[]),...(type==='E'&&!date?['活動在哪一天？']:[]),...(time&&!date?['有時間但沒有日期，請指定日期。']:[]),...(parentName&&!matches.length?['找不到指定專案，請選擇上級專案。']:[]),...(!time&&/(?:晚上|下午|早上)/.test(raw)?['要在幾點開始？']:[])]});
 }
 if(plan.days){const parent=rows.find(r=>r.kind==='item'&&r.data.type==='P');if(parent){parent.planDays=plan.days;for(const child of rows.filter(r=>r.data.type==='T'&&r.data.parentId===parent.data.id&&!r.data.date&&!r.data.dueDate)){child.inheritPlan=parent.key;}if(Number.isInteger(plan.days)&&plan.days>=1&&plan.days<=365)applyWorkPlanDates(rows);else parent.questions.push('整理規劃請設定 1～365 天。');}}
 for(const row of rows){if(['I','R'].includes(row.data.type)){row.data.noteKind=row.data.type==='I'?'idea':'reflection';row.data.type='N';}}
 return {rows,expected:split.expected,warnings:[...(split.expected!=null&&split.expected!==rows.length? [`你說了 ${split.expected} 個，目前辨識 ${rows.length} 項，請核對是否有漏項或取消。`]:[]),...(rows.length>30?['一次最多處理 30 項，請分批。']:[])]};
}
export function applySpeechAnswer(row,text,{today,items=[]}){
 const next=structuredClone(row),d=next.data;let changes=0;const raw=text.normalize('NFKC').trim();if(!raw)throw Error('請先說出或輸入補充內容。');
 const deadline=raw.match(/(?:截止(?:時間|日期)?|期限|最晚)[:：]?(.+)/),first=deadline?raw.slice(0,deadline.index):raw,date=spokenDate(first,today),time=spokenClock(first);
 if(row.kind==='routine'){
  const plan=parseQuickCapture('新增日常，'+raw,{today,items}).rows.find(r=>r.kind==='routine');
  if(plan&&/(?:每|一[週周])/.test(raw)){for(const k of ['frequency','days','target','targetUnit'])d[k]=plan.data[k];if(plan.data.times.length)d.times=plan.data.times;changes++;}
  if(time){d.times=[time];changes++;}if(d.kind==='birthday'&&date){d.monthDay=date.slice(5);changes++;}
 }else{
  if(d.type==='P'){const duration=raw.match(new RegExp(`分\\s*(${number})\\s*天`));if(duration){next.planDays=spokenNumber(duration[1]);changes++;}}
  const work=spokenWorkProgress(raw,d.progress);if(d.type==='T'){if(work.progress){d.progress=work.progress;changes++;}if(work.next){d.next=work.next;changes++;}}
  if(date){d.date=date;next.unscheduled=false;delete next.inheritPlan;changes++;}if(time){d.time=time;delete next.inheritPlan;changes++;}
  if(deadline){delete next.inheritPlan;if(d.type!=='T')throw Error('這類項目沒有截止欄位，可把結束時間記在筆記。');const dueDate=spokenDate(deadline[1],today),dueTime=spokenClock(deadline[1]);if(dueDate)d.dueDate=dueDate;else if(dueTime&&!d.dueDate)d.dueDate=d.date||'';if(dueTime)d.dueTime=dueTime;if(dueDate||dueTime)changes++;}
  const parent=raw.match(/(?:放在|上級專案(?:改成|是|為)?|歸到)[「『"]?(.+?)[」』"]?(?:專案|底下|下面|[，,。]|$)/);if(parent){const name=parent[1].trim(),project=items.filter(i=>i.type==='P'&&!i.deleted&&!i.archived&&i.title.replace(/\s/g,'').toLowerCase()===name.replace(/\s/g,'').toLowerCase());if(project.length!==1)throw Error('找不到唯一的上級專案，請從下拉選單指定。');d.parentId=project[0].id;next.parentName=project[0].title;changes++;}
  if(/先不排|未排程|不用日期/.test(raw)){d.date=d.time='';delete next.inheritPlan;next.unscheduled=true;changes++;}
  const priority=raw.match(/(?:優先(?:順序)?)([一二三123])|最優先|高優先|低優先/);if(priority){d.priority=priority[1]?String(spokenNumber(priority[1])):/低/.test(priority[0])?'3':'1';changes++;}
  if(/提醒/.test(raw)&&d.date&&d.time){d.remind='0';changes++;}
 }
 const title=raw.match(/(?:標題|名稱|項目)(?:改成|改為|是|[:：])(.+?)(?:[，,。]|$)/);if(title){d.title=title[1].trim().slice(0,160);changes++;}
 const notes=raw.match(/(?:備註|筆記)(改成|改為|補上|加上|[:：])(.+)/);if(notes){d.notes=(/補上|加上/.test(notes[1])?[d.notes,notes[2]].filter(Boolean).join('\n'):notes[2]).slice(0,12000);changes++;}
 if(!changes)throw Error('這句未找到日期、時間、頻率、專案、進度、接續位置或備註，原預覽保留。');
 next.questions=[];if(next.action==='update'&&!next.targetId)next.questions.push('請選擇要修改的既有任務。');if(row.kind==='routine'){if(d.kind==='birthday'&&!d.monthDay)next.questions.push('生日是幾月幾日？');if((d.kind==='birthday'||d.frequency!=='quota')&&!d.times.length)next.questions.push('要在幾點提醒？');}else if(d.time&&!d.date||d.type==='E'&&!d.date&&!next.unscheduled)next.questions.push('請補上排程日期。');if(d.dueTime&&!d.dueDate)next.questions.push('請補上截止日期。');next.source+='\n補充：'+raw;next.confirmed=false;return next;
}
