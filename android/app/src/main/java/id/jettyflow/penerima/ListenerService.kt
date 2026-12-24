package id.jettyflow.penerima

import android.content.ComponentName
import android.os.Handler
import android.os.Looper
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Receives every notification the system shows (that is how Android notification access works) and hands
 * each one to [NotificationFilter]. Anything that is not an allowed [UJI] group of WhatsApp Business is
 * dropped here, in memory, after counting it: it is never stored, logged or sent.
 */
class ListenerService : NotificationListenerService() {
    private val handler = Handler(Looper.getMainLooper())
    private val heartbeat = object : Runnable {
        override fun run() {
            Sync.heartbeatAsync(this@ListenerService)
            handler.postDelayed(this, Prefs(this@ListenerService).heartbeatMinutes * 60_000L)
        }
    }

    override fun onListenerConnected() {
        val prefs = Prefs(this)
        prefs.listenerConnected = true
        if (prefs.isPaired && prefs.listenerWasDisconnected) {
            report(this, "LISTENER_DISCONNECTED", null, null)
        }
        prefs.listenerWasDisconnected = false
        handler.removeCallbacks(heartbeat)
        handler.post(heartbeat)
        if (prefs.isPaired) Sync.schedulePeriodic(this)
    }

    override fun onListenerDisconnected() {
        val prefs = Prefs(this)
        prefs.listenerConnected = false
        prefs.listenerWasDisconnected = true
        handler.removeCallbacks(heartbeat)
        requestRebind(ComponentName(this, ListenerService::class.java))
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val prefs = Prefs(this)
        prefs.increment("posted_total")
        if (!prefs.isPaired) return
        val decision = try {
            NotificationFilter.decide(NotificationReader.from(sbn), prefs.groups)
        } catch (_: Exception) {
            // A notification Android or WhatsApp built in a way we cannot read: count it, never crash.
            prefs.increment("read_errors")
            return
        }
        when (decision) {
            is Decision.Ignored -> when (decision.reason) {
                IgnoreReason.OTHER_APP -> prefs.increment("dropped_other_app")
                IgnoreReason.OTHER_PROFILE -> prefs.increment("dropped_other_profile")
                IgnoreReason.SUMMARY -> prefs.increment("dropped_summary")
                IgnoreReason.NOT_GROUP -> prefs.increment("dropped_not_group")
                IgnoreReason.NOT_ALLOWED -> prefs.increment("dropped_not_allowed")
                // An allowed group whose notification had no group id, or whose id now has another name: not
                // sent, not guessed. The administrator is told (at most every 10 minutes), without any text.
                IgnoreReason.GROUP_ID_MISSING -> {
                    prefs.increment("dropped_no_group_id")
                    decision.allowedGroup?.let { reportAtMostEvery10Minutes(prefs, "GROUP_ID_MISSING", it.title) }
                }
                IgnoreReason.GROUP_RENAMED -> {
                    prefs.increment("dropped_renamed")
                    decision.allowedGroup?.let { reportAtMostEvery10Minutes(prefs, "GROUP_RENAMED", it.title) }
                }
                IgnoreReason.NO_MESSAGES -> {
                    // An allowed group whose notification had no readable lines: WhatsApp changed its format?
                    if (System.currentTimeMillis() - prefs.lastFormatGapAt > 10 * 60_000L) {
                        prefs.lastFormatGapAt = System.currentTimeMillis()
                        report(this, "FORMAT_UNKNOWN", decision.allowedGroup?.title, null)
                    }
                }
            }
            is Decision.Captured -> capture(decision)
        }
    }

    private fun reportAtMostEvery10Minutes(prefs: Prefs, reason: String, groupTitle: String) {
        val now = System.currentTimeMillis()
        if (now - prefs.lastGapAt(reason) > 10 * 60_000L) {
            prefs.setLastGapAt(reason, now)
            report(this, reason, groupTitle, null)
        }
    }

    private fun capture(decision: Decision.Captured) {
        val prefs = Prefs(this)
        val store = Store(this)
        val norm = NotificationFilter.normTitle(decision.groupTitle)
        val lastCaptured = store.lastTime(norm)
        val oldest = decision.messages.minOf { it.postedAt }
        Gaps.summaryMissing(decision.reportedCount, decision.messages.size, oldest, lastCaptured)?.let { missing ->
            if (lastCaptured > 0) report(this, "SUMMARY", decision.group.title, missing)
        }
        var added = 0
        for (message in decision.messages) {
            // WhatsApp re-posts the whole conversation with each new line: send each line once.
            if (!store.markSeen(message.fingerprint)) continue
            if (!store.enqueue(PushItems.message(PushItems.newId(), message))) {
                report(this, "QUEUE_OVERFLOW", decision.group.title, null)
                break
            }
            prefs.increment("captured")
            added++
        }
        store.setLastTime(norm, maxOf(lastCaptured, decision.messages.maxOf { it.postedAt }))
        if (added > 0) Sync.kick(this)
    }

    override fun onDestroy() {
        handler.removeCallbacks(heartbeat)
        super.onDestroy()
    }

    companion object {
        /** Queue a "messages may be missing" item. [groupTitle] only for an allowed group. */
        fun report(context: android.content.Context, reason: String, groupTitle: String?, count: Int?) {
            Prefs(context).increment("gaps_reported")
            Store(context).enqueue(PushItems.gap(PushItems.newId(), reason, groupTitle, count, System.currentTimeMillis()))
            Sync.kick(context)
        }
    }
}
