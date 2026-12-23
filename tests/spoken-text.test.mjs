import {parseQuickCapture} from '../public/quick-capture-model.mjs';
import {dayKey,shift,parseNumericDate} from '../public/model.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const today=dayKey(),tomorrow=shift(today,1),later=shift(today,2);
const cases=[
 {text:'明天晚上有個會議，在9點，內容為排程確認',expected:'會議事件；明天21:00；晚上和9點分開也能辨識',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='會議'&&r[0].data.time==='21:00'},
 {text:'明天買牛奶，還有後天寄信',expected:'兩項不同任務，不因前句購物而把寄信合併',check:r=>r.length===2&&r[0].data.date===tomorrow&&r[1].data.date===later&&r[1].data.title==='寄信'},
 {text:'明天上午有個會議，在9點，會議內容為筆記軟體進度',expected:'一個事件；標題會議；明天09:00；內容保留筆記軟體進度',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='會議'&&r[0].data.date===tomorrow&&r[0].data.time==='09:00'&&r[0].data.notes.includes('筆記軟體進度')},
 {text:'幫我記得晚點要去全聯買蛋跟洗衣精、垃圾袋，還有還有豆漿',expected:'一個購物任務；全聯與四項物品完整保留；晚點不猜具體時間',check:r=>r.length===1&&r[0].data.type==='T'&&r[0].data.title==='全聯購物'&&['蛋','洗衣精','垃圾袋','豆漿'].every(s=>r[0].data.notes.includes(s))&&!r[0].data.time&&r[0].questions.some(q=>q.includes('晚點'))},
 {text:'幫我記錄1月1號開始每週3跟五晚上8點到10點要上課，是資料工程課程，到3/10號',expected:'固定課程事件；1/1起每週三五20:00–22:00，至3/10；不可當日常習慣',check:r=>r.length===1&&r[0].kind==='item'&&r[0].data.type==='E'&&r[0].data.title==='資料工程課程'&&r[0].data.date===parseNumericDate('0101',today)&&r[0].data.time==='20:00'&&r[0].data.endTime==='22:00'&&JSON.stringify(r[0].data.recurrence?.days)==='[3,5]'&&r[0].data.recurrence?.until===parseNumericDate('0101',today).slice(0,4)+'-03-10'},
 {text:'幫我記錄1月1號開始每週3跟五要上台北開會，結束時間待定',expected:'固定會議事件；1/1起每週三五；地點台北；開始時間與待定結束需確認',check:r=>r.length===1&&r[0].kind==='item'&&r[0].data.type==='E'&&r[0].data.date===parseNumericDate('0101',today)&&JSON.stringify(r[0].data.recurrence?.days)==='[3,5]'&&r[0].data.time===''&&r[0].data.endTime===''&&r[0].data.recurrence?.until===''&&r[0].data.notes.includes('台北')},
 {text:'明天下午兩點面試，地點在展示園區，記得帶履歷',expected:'面試事件；明天14:00；地點及履歷說明保留',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='面試'&&r[0].data.date===tomorrow&&r[0].data.time==='14:00'&&r[0].data.notes.includes('展示園區')&&r[0].data.notes.includes('履歷')},
 {text:'明天下午三點開會，內容為排版調整',expected:'開會事件；明天15:00；排版調整在筆記',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='開會'&&r[0].data.time==='15:00'&&r[0].data.notes.includes('排版調整')},
 {text:'明天下午三點開會，內容為資料同步',expected:'開會事件；不因內容有資料二字改成任務',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='開會'&&r[0].data.notes==='資料同步'},
 {text:'明天整理抽屜，已整理兩格共五格，下次從第三格繼續',expected:'一個任務；2/5格；接續第三格',check:r=>r.length===1&&r[0].data.type==='T'&&r[0].data.title==='整理抽屜'&&r[0].data.progress?.done===2&&r[0].data.progress?.total===5&&r[0].data.next==='從第三格繼續'},
 {text:'明天買牛奶跟麵包，還有咖啡',expected:'一個購物任務保留三項物品，不把咖啡另建任務',check:r=>r.length===1&&['牛奶','麵包','咖啡'].every(s=>r[0].data.notes.includes(s))},
 {text:'新增兩個任務，一個是明天寄信，另一個是後天回覆資料',expected:'兩個任務；明天寄信、後天回覆資料',check:r=>r.length===2&&r[0].data.type==='T'&&r[0].data.title==='寄信'&&r[0].data.date===tomorrow&&r[1].data.title==='回覆資料'&&r[1].data.date===later},
 {text:'幫我新增讀英文每週五天，還有運動每週四天',expected:'兩個日常目標；讀英文五天、運動四天',check:r=>r.length===2&&r.every(row=>row.kind==='routine'&&row.data.frequency==='quota')&&r[0].data.target===5&&r[1].data.target===4},
 {text:'幫我記錄下週三晚上八點到十點上課，課程是資料視覺化',expected:'單次課程事件；20:00–22:00；標題資料視覺化課程',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='資料視覺化課程'&&r[0].data.time==='20:00'&&r[0].data.endTime==='22:00'},
 {text:'新增任務明天上午九點準備會議資料',expected:'準備會議資料仍是任務，明天09:00',check:r=>r.length===1&&r[0].data.type==='T'&&r[0].data.title==='準備會議資料'&&r[0].data.time==='09:00'},
 {text:'明天上午九點面試，筆記帶履歷',expected:'面試事件，帶履歷在筆記',check:r=>r.length===1&&r[0].data.type==='E'&&r[0].data.title==='面試'&&r[0].data.notes==='帶履歷'},
 {text:'新增三個任務，一個是明天寄信，另一個是後天整理文件，還有今天買書，取消上一個',expected:'取消買書，保留寄信與整理文件',check:r=>r.length===2&&r[0].data.title==='寄信'&&r[1].data.title==='整理文件'}
];
cases.push(...cases.splice(0,2));
for(const [index,c]of cases.entries())test(`spoken text ${index+1}: ${c.expected}`,()=>assert(c.check(parseQuickCapture(c.text,{today}).rows),c.text));
