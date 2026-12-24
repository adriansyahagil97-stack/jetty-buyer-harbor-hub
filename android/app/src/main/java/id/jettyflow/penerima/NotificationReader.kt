package id.jettyflow.penerima

import android.app.Notification
import android.app.Person
import android.os.Bundle
import android.os.Process
import android.service.notification.StatusBarNotification

/**
 * Turns a system notification into a [RawNotification]. For any app other than WhatsApp Business nothing
 * but the package name is read. For WhatsApp Business only the group flag, title and shortcut id are read
 * here; the message lines are read later, and only if [NotificationFilter.decide] allows the group.
 */
object NotificationReader {
    fun from(sbn: StatusBarNotification): RawNotification {
        if (sbn.packageName != NotificationFilter.WA_BUSINESS) {
            return RawNotification(sbn.packageName, false, false, null, null, 0) { emptyList() }
        }
        val notification = sbn.notification
        val extras = notification.extras
        return RawNotification(
            packageName = sbn.packageName,
            isGroupSummary = (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0,
            isGroupConversation = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false),
            conversationTitle = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString(),
            shortcutId = notification.shortcutId,
            number = notification.number,
            fromOtherProfile = sbn.user != Process.myUserHandle(),
        ) { readMessages(extras) }
    }

    @Suppress("DEPRECATION")
    private fun readMessages(extras: Bundle): List<RawMessage> {
        val bundles = extras.getParcelableArray(Notification.EXTRA_MESSAGES) ?: return emptyList()
        return bundles.mapNotNull { item ->
            val bundle = item as? Bundle ?: return@mapNotNull null
            val person = bundle.getParcelable<Person>("sender_person")
            RawMessage(
                sender = (person?.name ?: bundle.getCharSequence("sender"))?.toString(),
                text = bundle.getCharSequence("text")?.toString(),
                timeMs = bundle.getLong("time", 0L),
            )
        }
    }
}
