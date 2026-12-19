package id.jettyflow.penerima

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** After a phone restart or an app update: resume the schedule and record that messages may be missing. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (!Prefs(context).isPaired) return
        Sync.schedulePeriodic(context)
        ListenerService.report(context, "APP_RESTARTED", null, null)
    }
}
