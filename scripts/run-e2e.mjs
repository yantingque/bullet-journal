import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
mkdirSync(join(root,'work'),{recursive:true});
const screenshots=mkdtempSync(join(tmpdir(),'journal-e2e-screenshots-'));
try{
 for(const file of ['tests/e2e/journal-six-categories-check.mjs','tests/e2e/journal-voice-work-check.mjs','tests/e2e/journal-task-progress-check.mjs','tests/e2e/journal-finance-ledger-check.mjs','tests/e2e/journal-sync-center-check.mjs','docs/capture-screenshots.mjs']){
  const child=spawn(process.execPath,[file],{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,JOURNAL_HOST:'127.0.0.1',JOURNAL_CERT:'',JOURNAL_CERT_KEY:'',JOURNAL_HTTPS:'',JOURNAL_AI_MODEL:'',PORTFOLIO_SCREENSHOT_DIR:screenshots}});
  const [code]=await once(child,'exit');if(code!==0)throw Error('Browser validation failed: '+file);
 }
 console.log('PASS: five browser suites and five synthetic screenshot workflows.');
}finally{await new Promise(resolve=>setTimeout(resolve,50));rmSync(screenshots,{recursive:true,force:true,maxRetries:5});}
