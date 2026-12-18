package tw.personal.journal;
import org.junit.Test;
import org.json.*;
import java.time.*;
import static org.junit.Assert.*;
public class JournalDataTest {
  @Test public void validatesSecureOrigin(){assertEquals("https://example.ts.net",JournalData.origin("https://EXAMPLE.ts.net/"));assertEquals("https://host.test:8443",JournalData.origin("https://host.test:8443"));}
  @Test public void rejectsUnsafeOrigin(){for(String bad:new String[]{"http://example.com","javascript:alert(1)","https://user:pass@host.test","https://host.test/path","https://host.test/?key=secret","file:///private"}){try{JournalData.origin(bad);fail(bad);}catch(IllegalArgumentException expected){}}}
  @Test public void snapshotUsesOpenTasksAndActualCount()throws Exception{
    String day=LocalDate.now(ZoneId.of("Asia/Taipei")).toString();JSONArray items=new JSONArray();
    items.put(new JSONObject().put("id","a").put("type","T").put("title","一般任務").put("date",day).put("status","open").put("priority","2"));
    items.put(new JSONObject().put("id","b").put("type","T").put("title","焦點任務").put("date",day).put("status","open").put("focus",true));
    items.put(new JSONObject().put("id","c").put("type","T").put("title","已完成").put("date",day).put("status","done"));
    JSONObject snapshot=JournalData.snapshot(new JSONObject().put("items",items),1234);assertEquals(2,snapshot.getInt("count"));assertEquals("b",snapshot.getJSONObject("next").getString("id"));assertEquals(1234,snapshot.getLong("updatedAt"));
  }
}
