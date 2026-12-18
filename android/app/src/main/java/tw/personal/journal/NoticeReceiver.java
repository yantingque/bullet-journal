package tw.personal.journal;
import android.content.*;
import org.json.*;
public class NoticeReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c,Intent intent){
    String action=intent.getAction();
    if("dismiss".equals(action)){JournalNotices.prefs(c).edit().putBoolean("dismissed",true).apply();return;}
    if("alarm".equals(action)){try{JSONObject a=new JSONObject(intent.getStringExtra("data"));JournalNotices.alert(c,a.getString("id"),a.getString("title"),a.optString("body"),a.optString("task"));}catch(Exception ignored){}return;}
    if(!"done".equals(action))return;
    PendingResult pending=goAsync();SyncJob.EXEC.execute(()->{try{
      String id=intent.getStringExtra("task");JSONObject state=SyncJob.call(c,"state",null);JSONArray items=state.getJSONArray("items");JSONObject item=null;
      for(int i=0;i<items.length();i++)if(items.getJSONObject(i).optString("id").equals(id))item=items.getJSONObject(i);
      if(item==null||!item.optString("type").equals("T"))throw new Exception("找不到任務，請開啟 App 核對。");
      if(!item.optString("status").equals("done")){item.put("status","done");SyncJob.call(c,"item",item);}SyncJob.sync(c);
    }catch(Exception e){JournalNotices.alert(c,"action-error","任務尚未完成",e.getMessage()==null?"請連線後在 App 重試。":e.getMessage(),intent.getStringExtra("task"));}finally{pending.finish();}});
  }
}
