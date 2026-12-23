import { cents } from './finance-model.mjs';
import { shift } from './model.mjs';
export function parseFinanceVoice(text,finance,today,preferred={}){
  const parts=text.replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'').replace(/(\d+(?:\.\d+)?)\s*萬/g,(_,n)=>String(Number(n)*10000)).split(/[\n，,；;。]|然後|還有|另外/u).map(s=>s.trim()).filter(Boolean);
  const lines=[];for(const part of parts){if(!/\d/.test(part)&&lines.length)lines[lines.length-1]+='，'+part;else lines.push(part);}
  return lines.map(line=>{
    if(/轉帳|轉入|轉出|繳卡費|退款|餘額調整|提領|提款|領錢/.test(line))throw new Error('轉帳與提領請使用對應按鈕核對兩邊帳戶；退款與餘額調整請用「記一筆」核對來源。');
    const marked=[...line.matchAll(/(-?\d+(?:\.\d{1,2})?)\s*(?:元|塊|圓)/gu)];
    const numbers=[...line.matchAll(/-?\d+(?:\.\d{1,2})?/gu)];
    if(marked.length>1||(!marked.length&&numbers.length>1))throw new Error('這筆有多個數字，請在唯一的金額後說「元」，或分成多筆。');
    const match=marked[0]||(!marked.length&&numbers.length===1?[numbers[0][0],numbers[0][0]]:null);
    if(!match)throw new Error('找不到金額，請說明阿拉伯數字金額，例如「午餐 120 元，用現金」。');
    const amount=cents(match[1]);if(amount<=0)throw new Error('金額必須大於零。');
    const type=/收入|薪水|薪資|獎金|收了|收到/.test(line)?'income':'expense';
    const categoryName=type==='income'?(/獎金/.test(line)?'獎金':'薪資'):[[/餐|飯|飲料|咖啡|早餐|午餐|晚餐/,'飲食'],[/車|捷運|交通|油錢/,'交通'],[/房租|水電|瓦斯/,'居住'],[/英文|課程|書|學習/,'學習'],[/醫|藥|保健|健身/,'健康'],[/買|購物|衣服/,'購物'],[/電影|遊戲|娛樂/,'娛樂']].find(([pattern])=>pattern.test(line))?.[1]||'其他';
    const category=finance.categories.find(c=>c.type===type&&c.name===categoryName)||finance.categories.find(c=>c.type===type);
    const explicitType=/信用卡|刷卡/.test(line)?'credit':/銀行/.test(line)?'bank':/現金/.test(line)?'cash':'';
    const account=finance.accounts.find(a=>line.includes(a.name))||(explicitType?finance.accounts.find(a=>a.type===explicitType):finance.accounts.find(a=>a.id===preferred[type])||finance.accounts[0]);
    if(!account||!category)throw new Error('請先建立付款帳戶與收支分類。');
    return{type,amount,date:/昨天|昨日/.test(line)?shift(today,-1):/明天|明日/.test(line)?shift(today,1):today,accountId:account.id,categoryId:category.id,note:line};
  });
}
