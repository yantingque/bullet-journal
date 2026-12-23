import {withdrawalCashAccount} from './finance-model.mjs';
const KEY='journal-finance-preferences-v1';
export function readFinancePreferences(storage=localStorage){try{const p=JSON.parse(storage.getItem(KEY)||'null');return {remember:p?.remember!==false,accounts:p?.accounts&&typeof p.accounts==='object'&&!Array.isArray(p.accounts)?p.accounts:{}};}catch{return {remember:true,accounts:{}};}}
export function writeFinancePreferences(p,storage=localStorage){storage.setItem(KEY,JSON.stringify(p));}
export function preferredAccounts(finance,type,prefs,current={}){
 const source=finance.accounts.filter(a=>type!=='withdrawal'||a.type==='bank'),destination=finance.accounts.filter(a=>type!=='withdrawal'||a.type==='cash');
 const saved=prefs.remember?prefs.accounts[type]||{}:{};
 const from=source.find(a=>a.id===(current.from||saved.from))?.id||source[0]?.id||'';
 const to=destination.find(a=>a.id===(current.to||(type==='withdrawal'?withdrawalCashAccount(finance)?.id:saved.to))&&a.id!==from)?.id||destination.find(a=>a.id!==from)?.id||'';
 return {from,to};
}
export function rememberAccounts(prefs,type,from,to=''){return {...prefs,accounts:{...prefs.accounts,[type]:{from,to}}};}
