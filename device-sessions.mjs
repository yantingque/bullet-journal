import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
const hash=t=>createHash('sha256').update(String(t)).digest('hex');
const equal=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y);};
export function deviceSessions(db,legacyToken){
 db.exec('CREATE TABLE IF NOT EXISTS device_sessions (id TEXT PRIMARY KEY, hash TEXT NOT NULL, name TEXT NOT NULL, created TEXT NOT NULL, seen TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)');
 const get=(k,f)=>{const r=db.prepare('SELECT value FROM config WHERE name=?').get(k);return r?JSON.parse(r.value):f;},set=(k,v)=>db.prepare('INSERT OR REPLACE INTO config VALUES (?,?)').run(k,JSON.stringify(v));
 function create(name){const token=randomBytes(32).toString('base64url'),id=randomUUID(),now=new Date().toISOString();db.prepare('INSERT INTO device_sessions VALUES (?,?,?,?,?,0)').run(id,hash(token),String(name||'未命名裝置').replace(/[\x00-\x1f]/g,'').slice(0,80),now,now);return {id,token};}
 function authenticate(token){if(equal(token,legacyToken)&&!get('legacyAuthDisabled',false))return {id:'legacy',legacy:true};if(!token)return null;const s=db.prepare('SELECT * FROM device_sessions WHERE hash=? AND revoked=0').get(hash(token));if(!s)return null;if(Date.now()-Date.parse(s.seen)>60000)db.prepare('UPDATE device_sessions SET seen=? WHERE id=?').run(new Date().toISOString(),s.id);return s;}
 function list(current){return {current,legacyEnabled:!get('legacyAuthDisabled',false),devices:db.prepare('SELECT id,name,created,seen,revoked FROM device_sessions ORDER BY seen DESC').all()};}
 function action(input,current){if(input.action==='rename'){if(!String(input.name||'').trim())throw Error('請輸入裝置名稱。');db.prepare('UPDATE device_sessions SET name=? WHERE id=?').run(String(input.name).trim().slice(0,80),current);}
 else if(input.action==='revoke'){if(input.id===current)throw Error('請用登出功能離開目前裝置。');db.prepare('UPDATE device_sessions SET revoked=1 WHERE id=?').run(input.id);}
 else if(input.action==='disable-legacy'){if(current==='legacy')throw Error('請先升級這台的獨立配對。');set('legacyAuthDisabled',true);}
 else if(input.action==='recovery'){const code=randomBytes(18).toString('base64url');set('recoveryHash',hash(code));return {code};}
 else throw Error('裝置操作無效。');return list(current);}
 function recover(code){const expected=get('recoveryHash','');if(!expected||!equal(hash(code),expected))return false;set('recoveryHash','');return true;}
 return {create,authenticate,list,action,recover,revoke:id=>db.prepare('UPDATE device_sessions SET revoked=1 WHERE id=?').run(id)};
}
