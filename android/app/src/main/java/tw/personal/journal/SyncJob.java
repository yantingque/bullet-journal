package tw.personal.journal;

import android.app.job.*;
import android.content.*;
import android.webkit.CookieManager;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.*;

public class SyncJob extends JobService {
  static final ExecutorService EXEC=Executors.newSingleThreadExecutor();
  static void schedule(Context c){c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(200,new ComponentName(c,SyncJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15*60*1000).setPersisted(true).build());}
  static JSONObject call(Context c,String path,JSONObject input)throws Exception{
    String origin=JournalNotices.prefs(c).getString("origin","");JournalData.origin(origin);
    HttpURLConnection conn=(HttpURLConnection)new URL(origin+"/api/"+path).openConnection();conn.setConnectTimeout(10000);conn.setReadTimeout(15000);conn.setInstanceFollowRedirects(false);
    String cookie=CookieManager.getInstance().getCookie(origin);if(cookie!=null)conn.setRequestProperty("Cookie",cookie);
    if(input!=null){conn.setRequestMethod("POST");conn.setDoOutput(true);conn.setRequestProperty("Content-Type","application/json");try(OutputStream out=conn.getOutputStream()){out.write(input.toString().getBytes(StandardCharsets.UTF_8));}}
    int code=conn.getResponseCode();if(code==401){JournalNotices.alarms(c,new JSONArray());JournalNotices.prefs(c).edit().putString("snapshot","{}").putBoolean("enabled",false).putString("syncError","裝置需要重新配對，已停止舊提醒").apply();c.getSystemService(android.app.NotificationManager.class).cancelAll();}InputStream in=code<400?conn.getInputStream():conn.getErrorStream();ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] buffer=new byte[8192];int n;try(in){if(in!=null)while((n=in.read(buffer))!=-1){bytes.write(buffer,0,n);if(bytes.size()>12*1024*1024)throw new IOException("資料過大");}}finally{conn.disconnect();}
    JSONObject result=new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));if(code!=200)throw new IOException(result.optString("error","連線失敗"));return result;
  }
  static void sync(Context c)throws Exception{
    JSONObject prior=new JSONObject(JournalNotices.prefs(c).getString("snapshot","{}"));if(prior.optInt("pendingWrites")>0){JournalNotices.show(c,false);return;}
    try{JSONObject state=call(c,"state",null);JSONObject snapshot=state.optJSONObject("android");if(snapshot==null)snapshot=JournalData.snapshot(state,System.currentTimeMillis());
    JournalNotices.prefs(c).edit().putString("snapshot",snapshot.toString()).putLong("syncAt",System.currentTimeMillis()).putString("syncError","").apply();JournalNotices.alarms(c,snapshot.optJSONArray("alarms"));JournalNotices.show(c,false);
    }catch(Exception e){JournalNotices.prefs(c).edit().putString("syncError",e.getMessage()==null?"背景同步失敗，請開啟 App 檢查連線":e.getMessage()).apply();throw e;}
  }
  @Override public boolean onStartJob(JobParameters p){EXEC.execute(()->{try{sync(this);}catch(Exception ignored){}jobFinished(p,false);});return true;}
  @Override public boolean onStopJob(JobParameters p){return true;}
}
