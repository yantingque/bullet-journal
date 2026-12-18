import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const db=new DatabaseSync(resolve(process.env.JOURNAL_DATA||fileURLToPath(new URL('./data',import.meta.url)),'journal.sqlite'),{readOnly:true});
try{console.log('Local pairing code (do not share):');console.log(JSON.parse(db.prepare('SELECT value FROM config WHERE name=?').get('key').value));}finally{db.close();}
