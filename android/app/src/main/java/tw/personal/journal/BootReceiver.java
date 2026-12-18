package tw.personal.journal;
import android.content.*;
public class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c,Intent intent){if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))return;SyncJob.schedule(c);JournalNotices.schedule(c);JournalNotices.show(c,false);}
}
