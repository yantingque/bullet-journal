package tw.personal.journal;

import java.net.URI;
import java.time.*;
import java.util.*;
import org.json.*;

public final class JournalData {
  public static String origin(String value) {
    try { URI u=new URI(value.trim());
      if (!"https".equals(u.getScheme()) || u.getHost()==null || u.getUserInfo()!=null || u.getQuery()!=null || u.getFragment()!=null ||
          (u.getRawPath()!=null && !u.getRawPath().isEmpty() && !u.getRawPath().equals("/"))) throw new Exception();
      return new URI("https",null,u.getHost().toLowerCase(Locale.ROOT),u.getPort()==443?-1:u.getPort(),null,null,null).toString();
    } catch(Exception e) { throw new IllegalArgumentException("請輸入 HTTPS 服務首頁網址，不含頁面路徑、密碼或查詢參數。"); }
  }
  public static JSONObject snapshot(JSONObject state,long now) throws JSONException {
    String day=LocalDate.now(ZoneId.of("Asia/Taipei")).toString();
    JSONArray items=state.getJSONArray("items"),events=new JSONArray(); List<JSONObject> tasks=new ArrayList<>();int count=0;
    for(int i=0;i<items.length();i++) {JSONObject item=items.getJSONObject(i);
      if(item.optBoolean("archived") || item.optBoolean("deleted"))continue;
      String date=item.optString("date"),due=item.optString("dueDate"),type=item.optString("type");
      if((type.equals("E")||type.equals("M"))&&date.equals(day))events.put(new JSONObject().put("title",item.optString("title")).put("time",item.optString("time")));
      if(type.equals("T")&&!item.optString("status").equals("done")){
        boolean today=date.equals(day)||due.equals(day)||(!date.isEmpty()&&date.compareTo(day)<0&&due.compareTo(day)>0);
        boolean overdue=!(due.isEmpty()?date:due).isEmpty()&&(due.isEmpty()?date:due).compareTo(day)<0;
        if(today)count++;if(today||overdue)tasks.add(item);
      }
    }
    tasks.sort(Comparator.<JSONObject>comparingInt(t->t.optBoolean("focus")&&t.optString("date").equals(day)?0:1)
      .thenComparingInt(t->{try{return Integer.parseInt(t.optString("priority","4"));}catch(Exception e){return 4;}})
      .thenComparing(t->t.optString("date")).thenComparing(t->t.optString("created")));
    JSONObject result=new JSONObject().put("day",day).put("updatedAt",now).put("count",count).put("upcoming",events);
    if(!tasks.isEmpty()){JSONObject t=tasks.get(0);result.put("next",new JSONObject().put("id",t.getString("id")).put("title",t.getString("title")).put("time",t.optString("time")).put("dueTime",t.optString("dueTime")).put("note",t.optString("next")));}
    return result;
  }
}
