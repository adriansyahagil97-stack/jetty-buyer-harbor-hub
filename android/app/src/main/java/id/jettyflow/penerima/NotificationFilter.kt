package id.jettyflow.penerima

import java.security.MessageDigest

/** A group the administrator allowed on the Perangkat page. Stage 0: names always start with "[UJI]". */
data class AllowedGroup(val title: String, val groupKey: String?)

/** One message line of a notification, as WhatsApp put it there. */
data class RawMessage(val sender: String?, val text: String?, val timeMs: Long)

/**
 * The parts of a notification the filter looks at. Message text is behind [messages], a function, so it is
 * read only after every privacy check has passed (see [NotificationFilter.decide]).
 */
class RawNotification(
    val packageName: String,
    val isGroupSummary: Boolean,
    val isGroupConversation: Boolean,
    val conversationTitle: String?,
    val shortcutId: String?,
    val number: Int,
    private val messagesProvider: () -> List<RawMessage>,
) {
    fun messages(): List<RawMessage> = messagesProvider()
}

enum class IgnoreReason { OTHER_APP, SUMMARY, NOT_GROUP, NOT_ALLOWED, NO_MESSAGES }

data class CapturedMessage(
    val groupTitle: String,
    val groupKey: String?,
    val sender: String?,
    val text: String,
    val postedAt: Long,
    val truncated: Boolean,
    val fingerprint: String,
)

sealed class Decision {
    data class Ignored(val reason: IgnoreReason, val allowedGroup: AllowedGroup? = null) : Decision()
    data class Captured(
        val group: AllowedGroup,
        val groupTitle: String,
        val messages: List<CapturedMessage>,
        /** How many messages WhatsApp says the conversation has, when it says so (0 otherwise). */
        val reportedCount: Int,
    ) : Decision()
}

/**
 * The privacy gate. Order matters: each check uses only what the previous checks allow, and the
 * message text is read last, only for an allowed group.
 *   1. not WhatsApp Business            → ignored (nothing else read)
 *   2. a bundle summary ("5 pesan")     → ignored
 *   3. not marked as a group chat       → ignored: every private chat stops here
 *   4. group not on the allow-list      → ignored
 *   5. only now: the message lines are read
 */
object NotificationFilter {
    const val WA_BUSINESS = "com.whatsapp.w4b"

    /** WhatsApp group ids look like "120363012345678901@g.us"; nothing else is ever sent as a key. */
    private val GROUP_KEY = Regex("^[0-9-]{6,40}@g\\.us$")

    /** Some WhatsApp versions add a count to the title: "[UJI] JETTYFLOW (3 pesan)". */
    private val COUNT_SUFFIX = Regex("\\s*\\(\\d+\\s+\\p{L}+\\)$")

    fun cleanTitle(title: String?): String =
        (title ?: "").replace(COUNT_SUFFIX, "").trim().replace(Regex("\\s+"), " ")

    fun normTitle(title: String?): String = cleanTitle(title).lowercase()

    fun groupKeyOf(shortcutId: String?): String? = shortcutId?.trim()?.takeIf { GROUP_KEY.matches(it) }

    fun match(groups: List<AllowedGroup>, title: String, key: String?): AllowedGroup? {
        val norm = normTitle(title)
        if (norm.isEmpty()) return null
        // A pinned group id must match when the notification carries one: a different group renamed to an
        // allowed title is refused.
        return groups.firstOrNull { group ->
            normTitle(group.title) == norm && (group.groupKey == null || key == null || group.groupKey == key)
        }
    }

    /** Android caps notification text (about 1 KB or 5 KB depending on the version); WhatsApp may end it with "…". */
    fun isTruncated(text: String): Boolean = text.endsWith("…") || text.length == 1024 || text.length >= 5120

    fun fingerprint(groupNorm: String, sender: String?, timeMs: Long, text: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$groupNorm|${sender ?: ""}|$timeMs|$text".toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun decide(notification: RawNotification, groups: List<AllowedGroup>): Decision {
        if (notification.packageName != WA_BUSINESS) return Decision.Ignored(IgnoreReason.OTHER_APP)
        if (notification.isGroupSummary) return Decision.Ignored(IgnoreReason.SUMMARY)
        if (!notification.isGroupConversation) return Decision.Ignored(IgnoreReason.NOT_GROUP)
        val title = cleanTitle(notification.conversationTitle)
        if (title.isEmpty()) return Decision.Ignored(IgnoreReason.NOT_GROUP)
        val key = groupKeyOf(notification.shortcutId)
        val group = match(groups, title, key) ?: return Decision.Ignored(IgnoreReason.NOT_ALLOWED)

        // Allowed group: the message lines may be read now.
        val norm = normTitle(title)
        val messages = notification.messages()
            .filter { !it.text.isNullOrBlank() && it.timeMs > 0 }
            .map { line ->
                val text = line.text!!.take(Protocol.MAX_TEXT)
                val sender = line.sender?.trim()?.take(120)?.ifEmpty { null }
                CapturedMessage(
                    groupTitle = title,
                    groupKey = key,
                    sender = sender,
                    text = text,
                    postedAt = line.timeMs,
                    truncated = isTruncated(line.text),
                    fingerprint = fingerprint(norm, sender, line.timeMs, text),
                )
            }
        if (messages.isEmpty()) return Decision.Ignored(IgnoreReason.NO_MESSAGES, group)
        return Decision.Captured(group, title, messages, notification.number.coerceAtLeast(0))
    }
}

/** When a notification shows fewer lines than WhatsApp says there are, and none of them was seen before. */
object Gaps {
    fun summaryMissing(reportedCount: Int, linesInNotification: Int, oldestLineTime: Long, lastCapturedTime: Long): Int? =
        if (reportedCount > linesInNotification && oldestLineTime > lastCapturedTime) reportedCount - linesInNotification else null
}
