import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {seedDemo} from './demo-fixtures.mjs';

export async function startDemo(){
  const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
  const temporary=await mkdtemp(join(tmpdir(),'journal-demo-')),key=randomUUID();
  const server=spawn(process.execPath,[join(root,'server.mjs')],{cwd:root,windowsHide:true,
    env:{...process.env,JOURNAL_DATA:temporary,JOURNAL_KEY:key,JOURNAL_HOST:'127.0.0.1',JOURNAL_PORT:'0',
      JOURNAL_SKIP_TIMER:'1',JOURNAL_SHOW_KEY:'0',JOURNAL_AI_MODEL:'',JOURNAL_HTTPS:'',JOURNAL_CERT:'',JOURNAL_CERT_KEY:'',
      JOURNAL_MEETING_ASR:join(temporary,'no-model'),JOURNAL_MEETING_MODEL:join(temporary,'no-model')},
    stdio:['ignore','pipe','pipe']});
  let stopped=false,stderr='';server.stderr.on('data',chunk=>{stderr+=chunk;});
  async function stop(){if(stopped)return;stopped=true;if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done;}
    if(dirname(temporary)!==resolve(tmpdir())||!basename(temporary).startsWith('journal-demo-'))throw Error('Unexpected demo directory.');
    await rm(temporary,{recursive:true,force:true,maxRetries:5});}
  try{
    let timer;const started=await Promise.race([
      once(server.stdout,'data').then(([out])=>out.toString()),
      once(server,'exit').then(()=>{throw Error('Isolated service exited: '+stderr);}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Demo startup timed out.')),15000);})
    ]).finally(()=>clearTimeout(timer));
    const origin=started.match(/http:\/\/localhost:\d+/)?.[0];if(!origin)throw Error('Missing demo address.');
    const login=await fetch(origin+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:key,name:'Synthetic demo seed'}),signal:AbortSignal.timeout(10000)});
    if(!login.ok)throw Error('Demo login failed.');const cookie=login.headers.get('set-cookie').split(';')[0];
    async function api(path,data){const response=await fetch(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{Cookie:cookie,...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(15000)});const result=await response.json();if(!response.ok)throw Error(result.error||'Demo API failed.');return result;}
    const fixtures=await seedDemo(api);
    return {origin,key,api,fixtures,stop};
  }catch(error){await stop();throw error;}
}
