package tw.personal.journal;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.os.Build;
import org.json.*;

public final class JournalNotices {
  static final String CARD="daily-card", REMINDERS="reminders";
  static final int CARD_ID=100;
  static android.content.SharedPreferences prefs(Context c){return c.getSharedPreferences("journal",Context.MODE_PRIVATE);}
  static void channels(Context c){NotificationManager m=c.getSystemService(NotificationManager.class);
    NotificationChannel card=new NotificationChannel(CARD,"今日安排卡片（安靜更新）",NotificationManager.IMPORTANCE_LOW);card.setSound(null,null);card.enableVibration(false);m.createNotificationChannel(card);
    m.createNotificationChannel(new NotificationChannel(REMINDERS,"到點提醒",NotificationManager.IMPORTANCE_DEFAULT));}
  static boolean allowed(Context c){return Build.VERSION.SDK_INT<33||c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==android.content.pm.PackageManager.PERMISSION_GRANTED;}
  static JSONObject diagnostics(Context c)throws JSONException{
    channels(c);NotificationManager manager=c.getSystemService(NotificationManager.class);NotificationChannel reminders=manager.getNotificationChannel(REMINDERS),card=manager.getNotificationChannel(CARD);
    return new JSONObject().put("permission",allowed(c)).put("appEnabled",manager.areNotificationsEnabled())
      .put("remindersEnabled",reminders!=null&&reminders.getImportance()!=NotificationManager.IMPORTANCE_NONE)
      .put("cardEnabled",prefs(c).getBoolean("enabled",false)&&card!=null&&card.getImportance()!=NotificationManager.IMPORTANCE_NONE)
      .put("dismissed",prefs(c).getBoolean("dismissed",false)).put("syncedAt",prefs(c).getLong("syncAt",0))
      .put("syncError",prefs(c).getString("syncError","")).put("noticeAt",prefs(c).getLong("noticeAt",0)).put("noticeError",prefs(c).getString("noticeError",""));
  }
  static PendingIntent open(Context c,String task,boolean quick,int request){
    Intent i=new Intent(c,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("task",task).putExtra("quick",quick);
    return PendingIntent.getActivity(c,request,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);}
  public static void show(Context c,boolean manual){
    channels(c);if(!allowed(c)||!prefs(c).getBoolean("enabled",false)||(!manual&&prefs(c).getBoolean("dismissed",false)))return;
    try{JSONObject s=new JSONObject(prefs(c).getString("snapshot","{}"));JSONObject next=s.optJSONObject("next");String id=next==null?"":next.optString("id"), title=next==null?"目前沒有待辦":(next.optString("time")+" "+next.optString("title")).trim();
      String line="今日未完成 "+s.optInt("count")+" 項",details=next==null?"點一下查看今天的安排。":next.optString("note");
      if(next!=null&&!next.optString("dueTime").isEmpty())details+=" · 截止 "+next.optString("dueTime");
      JSONArray events=s.optJSONArray("upcoming");if(events!=null&&events.length()>0){JSONObject event=events.getJSONObject(0);line+=" · "+event.optString("time")+" "+event.optString("title");}
      long updated=s.optLong("updatedAt");if(System.currentTimeMillis()-updated>20*60000)line+=" · 資料待更新";
      Intent dismissed=new Intent(c,NoticeReceiver.class).setAction("dismiss");
      Notification.Builder b=new Notification.Builder(c,CARD).setSmallIcon(R.drawable.ic_note).setColor(Color.rgb(118,85,66)).setContentTitle(title).setContentText(line).setSubText("今日安排").setStyle(new Notification.BigTextStyle().bigText(details+"\n"+line)).setContentIntent(open(c,id,false,1)).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setDeleteIntent(PendingIntent.getBroadcast(c,9,dismissed,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE))
        .addAction(new Notification.Action.Builder(null,"開啟任務",open(c,id,false,1)).build());
      if(!id.isEmpty())b.addAction(new Notification.Action.Builder(null,"完成",PendingIntent.getBroadcast(c,2,new Intent(c,NoticeReceiver.class).setAction("done").putExtra("task",id),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE)).build());
      b.addAction(new Notification.Action.Builder(null,"新增",open(c,"",true,3)).build());
      c.getSystemService(NotificationManager.class).notify(CARD_ID,b.build());
    }catch(Exception ignored){}
  }
  static void alert(Context c,String key,String title,String body,String task){
    channels(c);NotificationManager manager=c.getSystemService(NotificationManager.class);NotificationChannel channel=manager.getNotificationChannel(REMINDERS);
    String error=!allowed(c)?"尚未允許 Android 通知權限":!manager.areNotificationsEnabled()?"Android 已關閉這個 App 的通知":channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE?"到點提醒管道已關閉":"";
    prefs(c).edit().putLong("noticeAt",System.currentTimeMillis()).putString("noticeError",error).apply();if(!error.isEmpty())return;
    try{manager.notify(1000+(key.hashCode()&0x3fffffff),new Notification.Builder(c,REMINDERS).setSmallIcon(R.drawable.ic_note).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body)).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(open(c,task,false,key.hashCode())).build());}
    catch(Exception e){prefs(c).edit().putString("noticeError","Android 無法顯示提醒："+e.getClass().getSimpleName()).apply();}
  }
  static void alarms(Context c,JSONArray list){
    if(list==null)return;String serialized=list.toString();if(serialized.equals(prefs(c).getString("alarms","")))return;
    AlarmManager manager=c.getSystemService(AlarmManager.class);
    try{JSONArray old=new JSONArray(prefs(c).getString("alarms","[]"));for(int i=0;i<old.length();i++){JSONObject a=old.getJSONObject(i);PendingIntent p=alarmIntent(c,a);manager.cancel(p);}}catch(Exception ignored){}
    prefs(c).edit().putString("alarms",serialized).apply();schedule(c);
  }
  static PendingIntent alarmIntent(Context c,JSONObject a){String key=a.optString("id");return PendingIntent.getBroadcast(c,key.hashCode(),new Intent(c,NoticeReceiver.class).setAction("alarm").setData(android.net.Uri.parse("journal-alarm://"+android.net.Uri.encode(key))).putExtra("data",a.toString()),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);}
  static void schedule(Context c){try{JSONArray list=new JSONArray(prefs(c).getString("alarms","[]"));AlarmManager m=c.getSystemService(AlarmManager.class);for(int i=0;i<list.length();i++){JSONObject a=list.getJSONObject(i);if(a.optLong("at")>System.currentTimeMillis())m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,a.optLong("at"),alarmIntent(c,a));}}catch(Exception ignored){}}
}
