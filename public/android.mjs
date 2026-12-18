import { androidSnapshot } from './android-model.mjs';
export function androidPanel() {
  return `<section class="panel spaced"><h2>Android 通知列</h2><p class="muted">安裝 Android 版後，可在通知列查看下一件事，並快速進入、完成或新增任務。卡片安靜更新，到點提醒另行提示。</p><div class="toolbar"><button type="button" class="quiet" data-android="enable">顯示通知列卡片</button><button type="button" class="quiet" data-android="disable">關閉卡片</button><button type="button" class="quiet" data-android="settings">通知設定</button><a class="quiet" href="/downloads/journal-android.apk" download>下載 Android 安裝檔</a></div><p id="android-status" role="status"></p></section>`;
}
export function syncAndroid(state,finance=null) {
  if(window.JournalAndroid?.update)window.JournalAndroid.update(JSON.stringify(androidSnapshot(state,finance)));
}
export function wireAndroid({state,open,create}) {
  const status=message=>{const el=document.getElementById('android-status');if(el)el.textContent=message;};
  document.addEventListener('click',e=>{const b=e.target.closest('[data-android]');if(!b)return;
    const bridge=window.JournalAndroid;if(!bridge){status('目前是網頁版；請先下載並安裝 Android 版，再配對同一個服務網址。');return;}
    try{if(b.dataset.android==='enable'){bridge.enable();syncAndroid(state());status('已要求顯示卡片。若沒有出現，請允許 Android 通知權限。');}
      if(b.dataset.android==='disable'){bridge.disable();status('已關閉通知列卡片。');}if(b.dataset.android==='settings')bridge.settings();}
    catch{status('無法操作通知，請重新開啟 Android App。');}
  });
  let lastRoute='';
  async function route(){const params=new URLSearchParams(location.hash.slice(1));const id=params.get('task'),quick=params.get('quick');
    if(!id&&!quick){lastRoute='';return;}if(lastRoute===location.hash||!state())return;
    lastRoute=location.hash;
    if(quick==='task'){create();return;}
    const item=state().items.find(i=>i.id===id);
    if(item&&!item.archived)open(item);else document.getElementById('message').textContent='這筆任務已移除或不在目前資料中。';
  }
  addEventListener('hashchange',()=>void route());
  return {route};
}
