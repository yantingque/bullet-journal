// Foreground dictation only. Silence, recognition results and errors never submit a form.
let activeSpeech;
export function wireManualSpeech(container, field, dialog, language, separator=' ') {
  const button=container.querySelector('button'),status=container.querySelector('small');
  const interim=dialog.querySelector('[data-voice-interim]');
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  let desired=false,session,mode='',token='',timer,afterStop,stopping=false,generation=0;
  const idle='可以分段說、停頓思考；按「分類並預覽」才會分類。';
  function paint(message){container.toggleAttribute('data-listening',desired);button.disabled=stopping;button.textContent=desired?'停止收音':field.value.trim()?'繼續收音':'開始收音';status.textContent=message||idle;}
  function append(text){text=String(text||'').trim();if(!text)return;const joiner=field.value&&!/\s$/u.test(field.value)?separator:'';if(field.value.length+joiner.length+text.length>(field.maxLength<0?9000:field.maxLength)){finish('原文已達長度上限，文字已保留，請先整理內容。');return;}field.value+=joiner+text;field.dispatchEvent(new Event('input',{bubbles:true}));}
  function finish(message){const oldMode=mode,oldToken=token,previous=session,callback=afterStop;desired=false;stopping=false;session=undefined;mode='';token='';afterStop=undefined;++generation;clearTimeout(timer);if(activeSpeech===controller)activeSpeech=null;previous?.abort();if(oldMode==='inline')try{window.JournalAndroid.cancelInlineSpeech(oldToken);}catch{}if(interim)interim.textContent='';paint(message);const completedGeneration=generation;if(callback)setTimeout(()=>{if(generation===completedGeneration&&dialog.open)callback();},0);}
  function cycle(){
    if(!desired||stopping||!dialog.open)return;
    const recognition=new Recognition(),turn=generation;session=recognition;recognition.lang=language?.value||'zh-TW';recognition.continuous=true;recognition.interimResults=true;let fatal='';
    recognition.onresult=event=>{if(session!==recognition||turn!==generation)return;const parts=[];for(let i=event.resultIndex;i<event.results.length;i++){const result=event.results[i];if(result.isFinal)append(result[0].transcript);else parts.push(result[0].transcript);}if(interim)interim.textContent=parts.join(' ');};
    recognition.onerror=event=>{if(session!==recognition)return;if(['no-speech','aborted'].includes(event.error)&&desired&&!stopping)return;fatal=({'not-allowed':'麥克風未獲允許，原文已保留。','service-not-allowed':'這個環境未開放語音辨識，可直接輸入文字。',network:'語音服務連線中斷，原文已保留，可再按繼續收音。','audio-capture':'找不到麥克風，原文已保留。'})[event.error]||'收音中斷，原文已保留，可再按繼續收音。';finish(fatal);};
    recognition.onend=()=>{if(session!==recognition||turn!==generation)return;session=undefined;if(fatal){finish(fatal);return;}if(stopping||!desired){finish();return;}if(interim)interim.textContent='';paint('仍在等待你說話，可以停頓；不會自動分類。');timer=setTimeout(cycle,450);};
    try{recognition.start();paint('收音中，可以停頓思考；按停止收音或分類並預覽結束。');}catch{finish('無法啟動語音，原文已保留，可稍後重試或直接輸入。');}
  }
  function start(){
    if(field.disabled||!dialog.open)return;if(activeSpeech&&activeSpeech!==controller)activeSpeech.reset();activeSpeech=controller;desired=true;stopping=false;++generation;
    if(window.JournalAndroid?.startInlineSpeech){mode='inline';token=crypto.randomUUID();paint('收音中，可以停頓思考；按停止收音結束。');try{window.JournalAndroid.startInlineSpeech(language?.value||'zh-TW',token);}catch{finish('無法啟動 App 收音，原文已保留。');}return;}
    if(Recognition){mode='web';cycle();return;}
    if(window.JournalAndroid?.recognize){mode='legacy';paint('系統收音結束後只保留文字，不會自動分類；可再按繼續收音。');try{window.JournalAndroid.recognize(language?.value||'zh-TW');}catch{finish('無法啟動系統收音，請直接輸入原文。');}return;}
    finish('這個環境不支援語音辨識，請直接輸入原文。');field.focus();
  }
  function stop(_preview=false,callback){
    if(!desired){callback?.();return;}if(stopping)return;stopping=true;afterStop=callback;clearTimeout(timer);paint('正在保留最後一句…');
    if(mode==='inline'){try{window.JournalAndroid.stopInlineSpeech(token);}catch{finish('已停止，原文已保留。');}}
    else if(mode==='web'&&session){try{session.stop();}catch{finish();}}
    else if(mode!=='legacy')finish();
    if(stopping)timer=setTimeout(()=>finish('收音已停止，原文已保留；請核對最後一句。'),3500);
  }
  const native=event=>{if(mode!=='legacy'||!desired)return;append(event.detail);finish('這段文字已保留，可繼續收音；不會自動分類。');};
  const inline=event=>{const value=event.detail||{};if(mode!=='inline'||value.token!==token||!desired)return;if(value.kind==='result')append(value.text);else if(value.kind==='partial'){if(interim)interim.textContent=value.text||'';}else if(value.kind==='end'||value.kind==='error')finish(value.message||idle);};
  addEventListener('journal-native-speech',native);addEventListener('journal-inline-speech',inline);
  button.onclick=()=>desired?stop():start();
  const reset=()=>{afterStop=undefined;finish();};dialog.addEventListener('close',reset);language?.addEventListener('change',reset);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&desired&&mode!=='legacy')reset();});
  const controller={reset,stop,listening:()=>desired};paint();return controller;
}
