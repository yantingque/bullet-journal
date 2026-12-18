package tw.personal.journal;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.webkit.*;
import android.widget.*;
import android.view.*;
import org.json.*;
import java.util.*;

public class MainActivity extends Activity {
  WebView web;String origin="";ValueCallback<Uri[]> files;PermissionRequest media;
  final Handler handler=new Handler(Looper.getMainLooper());
  boolean trusted(){return web!=null&&web.getUrl()!=null&&sameOrigin(web.getUrl());}
  boolean sameOrigin(String value){try{Uri a=Uri.parse(origin),b=Uri.parse(value);return "https".equals(b.getScheme())&&Objects.equals(a.getHost(),b.getHost())&&(a.getPort()<0?443:a.getPort())==(b.getPort()<0?443:b.getPort());}catch(Exception e){return false;}}
  @Override public void onCreate(Bundle state){super.onCreate(state);JournalNotices.channels(this);origin=JournalNotices.prefs(this).getString("origin","");if(origin.isEmpty())setup();else launch();}
  void setup(){
    LinearLayout page=new LinearLayout(this);page.setOrientation(LinearLayout.VERTICAL);page.setPadding(36,72,36,30);page.setBackgroundColor(0xfffaf7f0);
    TextView title=new TextView(this);title.setText("子彈筆記 · A 極簡紙感");title.setTextSize(25);page.addView(title);
    TextView info=new TextView(this);info.setText("輸入電腦服務的 HTTPS 網址（例如 Tailscale 網址）。接著在筆記畫面輸入配對密碼。通知權限可在提醒頁開啟。");info.setTextSize(16);info.setPadding(0,25,0,25);page.addView(info);
    EditText input=new EditText(this);input.setSingleLine(true);input.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);input.setHint("https://你的電腦.ts.net");input.setText(origin);page.addView(input);
    Button button=new Button(this);button.setText("連接筆記");page.addView(button);TextView error=new TextView(this);page.addView(error);
    button.setOnClickListener(v->{try{String next=JournalData.origin(input.getText().toString());if(!next.equals(origin)){JournalNotices.alarms(this,new JSONArray());JournalNotices.prefs(this).edit().remove("snapshot").remove("alarms").remove("syncAt").remove("syncError").remove("noticeAt").remove("noticeError").putBoolean("enabled",false).apply();getSystemService(NotificationManager.class).cancelAll();}origin=next;JournalNotices.prefs(this).edit().putString("origin",origin).apply();launch();}catch(Exception e){error.setText(e.getMessage());}});setContentView(page);
  }
  void launch(){
    LinearLayout page=new LinearLayout(this);page.setOrientation(LinearLayout.VERTICAL);page.setBackgroundColor(0xfffaf7f0);
    LinearLayout tools=new LinearLayout(this);tools.setGravity(Gravity.END);tools.setPadding(6,0,6,0);
    TextView brand=new TextView(this);brand.setText("子彈筆記");brand.setPadding(15,9,0,9);brand.setTextSize(14);tools.addView(brand,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));
    Button menu=new Button(this);menu.setText("⋮");menu.setMinWidth(50);tools.addView(menu,new LinearLayout.LayoutParams(64,44));
    menu.setOnClickListener(v->{PopupMenu popup=new PopupMenu(this,menu);for(String label:new String[]{"顯示通知卡片","關閉通知卡片","通知權限設定","在瀏覽器開啟","更換服務網址"})popup.getMenu().add(label);popup.setOnMenuItemClickListener(item->{switch(item.getTitle().toString()){
      case "顯示通知卡片":enable();break;case "關閉通知卡片":disable();break;case "通知權限設定":notificationSettings();break;case "在瀏覽器開啟":startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(origin)));break;default:setup();}return true;});popup.show();});page.addView(tools);
    web=new WebView(this);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setMediaPlaybackRequiresUserGesture(true);
    CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);web.addJavascriptInterface(new Bridge(),"JournalAndroid");
    web.setWebViewClient(new WebViewClient(){
      @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){String value=request.getUrl().toString();if(sameOrigin(value)&&!value.contains("/downloads/"))return false;
        if(request.isForMainFrame()&&("https".equals(request.getUrl().getScheme())||"http".equals(request.getUrl().getScheme())))try{startActivity(new Intent(Intent.ACTION_VIEW,request.getUrl()));}catch(Exception ignored){}return true;}
      @Override public void onPageFinished(WebView view,String url){if(sameOrigin(url))CookieManager.getInstance().flush();}
    });
    web.setWebChromeClient(new WebChromeClient(){
      @Override public void onPermissionRequest(PermissionRequest request){handler.post(()->{if(!sameOrigin(request.getOrigin().toString())){request.deny();return;}if(Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)){
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else{media=request;requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},44);}}
        else request.deny();});}
      @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){if(files!=null)files.onReceiveValue(null);files=callback;try{startActivityForResult(params.createIntent(),42);}catch(Exception e){files.onReceiveValue(null);files=null;}return true;}
    });
    web.setDownloadListener((url,ua,disposition,mime,length)->{if(sameOrigin(url))try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(Exception ignored){}});
    page.addView(web,new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,0,1));setContentView(page);web.loadUrl(origin+route(getIntent()));SyncJob.schedule(this);
  }
  String route(Intent intent){String task=intent.getStringExtra("task");if(intent.getBooleanExtra("quick",false))return "/#quick=task";return task!=null&&task.matches("[a-f0-9-]{36}")?"/#task="+task:"/#today";}
  @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(web!=null)web.loadUrl(origin+route(intent));}
  void enable(){JournalNotices.prefs(this).edit().putBoolean("enabled",true).putBoolean("dismissed",false).apply();if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},43);else JournalNotices.show(this,true);}
  void disable(){JournalNotices.prefs(this).edit().putBoolean("enabled",false).apply();getSystemService(NotificationManager.class).cancel(JournalNotices.CARD_ID);}
  void notificationSettings(){startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));}
  @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){super.onRequestPermissionsResult(code,permissions,results);if(code==43&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)JournalNotices.show(this,true);if(code==44&&media!=null){if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)media.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else media.deny();media=null;}}
  @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==42&&files!=null){files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));files=null;}
    if(request==45&&trusted()){String text="";if(result==RESULT_OK&&data!=null){ArrayList<String> list=data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);if(list!=null&&!list.isEmpty())text=list.get(0);}web.evaluateJavascript("window.dispatchEvent(new CustomEvent('journal-native-speech',{detail:"+JSONObject.quote(text)+"}))",null);}}
  @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
  @Override protected void onPause(){super.onPause();CookieManager.getInstance().flush();}
  class Bridge{
    @JavascriptInterface public void testNotification(){handler.post(()->{if(trusted())JournalNotices.alert(MainActivity.this,"manual-test","子彈筆記測試提醒","看到這則訊息代表 Android 已顯示測試提醒。","");});}
    @JavascriptInterface public void notificationStatus(){handler.post(()->{if(!trusted())return;try{String result=JournalNotices.diagnostics(MainActivity.this).toString();web.evaluateJavascript("window.dispatchEvent(new CustomEvent('journal-native-notification-status',{detail:"+result+"}))",null);}catch(Exception ignored){}});}
    @JavascriptInterface public void update(String raw){if(raw==null||raw.length()>200000)return;handler.post(()->{if(!trusted())return;try{JSONObject value=new JSONObject(raw);JournalNotices.prefs(MainActivity.this).edit().putString("snapshot",value.toString()).putLong("syncAt",System.currentTimeMillis()).putString("syncError","").apply();JournalNotices.alarms(MainActivity.this,value.optJSONArray("alarms"));JournalNotices.show(MainActivity.this,false);}catch(Exception ignored){}});}
    @JavascriptInterface public void enable(){handler.post(()->{if(trusted())MainActivity.this.enable();});}
    @JavascriptInterface public void disable(){handler.post(()->{if(trusted())MainActivity.this.disable();});}
    @JavascriptInterface public void settings(){handler.post(()->{if(trusted())notificationSettings();});}
    @JavascriptInterface public void recognize(String language){handler.post(()->{if(!trusted())return;try{Intent i=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE,"en-US".equals(language)?"en-US":"zh-TW").putExtra(RecognizerIntent.EXTRA_PROMPT,"說出要記錄的內容");startActivityForResult(i,45);}catch(Exception e){Toast.makeText(MainActivity.this,"請安裝或啟用手機的語音辨識服務。",Toast.LENGTH_LONG).show();web.evaluateJavascript("window.dispatchEvent(new CustomEvent('journal-native-speech',{detail:''}))",null);}});}
  }
}
