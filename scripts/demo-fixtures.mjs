import {randomUUID} from 'node:crypto';
import {shift} from '../public/model.mjs';

// All values below are invented for demonstrations; no database is imported.
export async function seedDemo(api){
 const today=(await api('state')).day;
 const item=(type,title,extra={})=>api('item',{id:randomUUID(),version:0,type,title,status:'open',date:today,time:'',month:'',notes:'',next:'',priority:'',remind:'',...extra});
 const project=await item('P','房間整理',{notes:'展示情境：分三天整理，依實際完成量追蹤進度。'});
 const drawer=await item('T','整理抽屜',{parentId:project.id,progress:{done:2,total:5,unit:'格'},next:'從第三格開始，先分類文件再歸位。',priority:'1',focus:true,dueDate:shift(today,2)});
 await item('T','桌面物品分類',{parentId:project.id,progress:{done:3,total:4,unit:'區'},next:'剩下右側線材區。',date:shift(today,1),dueDate:shift(today,2)});
 await item('T','清潔地板',{parentId:project.id,date:shift(today,2)});
 const conflictNote=await item('N','收納分類原則',{parentId:project.id,date:'',notes:'保留、回收與捐贈分開放置；先清出常用動線。'});
 const study=await item('P','Python 學習計畫',{date:shift(today,1)});
 await item('T','完成爬蟲入門練習',{parentId:study.id,date:shift(today,1),progress:{done:2,total:6,unit:'節'},next:'下一節練習解析 HTML。'});
 await item('T','整理本週待辦',{priority:'2',date:today});
 await item('E','每週計畫回顧',{time:'19:30',notes:'檢查完成量、下週行程與預算。'});
 await item('J','今日整理紀錄',{notes:'先處理可在短時間完成的區域，再整理較大的物品。'});
 const routines=[];
 for(const [title,target]of [['讀英文',5],['運動',4]]){const id=randomUUID();await api('recurring',{id,version:0,title,kind:'routine',frequency:'quota',target,targetUnit:'days',times:[],days:[],start:today});routines.push(id);}
 await api('routine-count',{id:routines[0],day:today,change:1});
 let finance=await api('finance');const financeOp=async input=>(finance=await api('finance',{version:finance.version,...input}));
 const bank={id:randomUUID(),name:'展示銀行',type:'bank',opening:3000000},cash={id:randomUUID(),name:'現金',type:'cash',opening:150000};
 await financeOp({op:'account',row:bank});await financeOp({op:'account',row:cash});
 await financeOp({op:'budget',month:today.slice(0,7),budget:{total:1200000,categories:{}}});
 const expense=await financeOp({op:'transaction',row:{id:randomUUID(),type:'expense',accountId:bank.id,categoryId:'expense-5',date:today,amount:45000,note:'技術書籍'}});
 await financeOp({op:'transaction',row:{id:randomUUID(),type:'expense',accountId:cash.id,categoryId:'expense-0',date:today,amount:12000,note:'午餐'}});
 const withdrawal={id:randomUUID(),type:'transfer',transferKind:'withdrawal',accountId:bank.id,toAccountId:cash.id,date:today,amount:100000,note:'生活現金提領'};
 await financeOp({op:'transaction-with-fee',row:withdrawal,fee:{id:randomUUID(),accountId:bank.id,categoryId:'',amount:1500,note:'提領手續費'}});
 await financeOp({op:'reconcile',accountId:bank.id,ids:[withdrawal.id],checked:true});
 return {today,project,drawer,conflictNote,bank,cash};
}
