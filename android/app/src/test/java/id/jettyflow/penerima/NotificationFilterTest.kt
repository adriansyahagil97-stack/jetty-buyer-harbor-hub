package id.jettyflow.penerima

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationFilterTest {
    private val allowed = listOf(AllowedGroup("[UJI] JETTYFLOW", null))
    private var textReads = 0

    private fun notification(
        packageName: String = NotificationFilter.WA_BUSINESS,
        group: Boolean = true,
        title: String? = "[UJI] JETTYFLOW",
        summary: Boolean = false,
        shortcut: String? = null,
        number: Int = 0,
        lines: List<RawMessage> = listOf(RawMessage("UJI Operator", "BG UJI BG 05\n19:55 Stop Loading hujan", 1766140000000L)),
    ) = RawNotification(packageName, summary, group, title, shortcut, number) {
        textReads++
        lines
    }

    @Test
    fun privateChatIsDroppedWithoutReadingItsText() {
        val decision = NotificationFilter.decide(
            notification(group = false, title = "Budi", lines = listOf(RawMessage("Budi", "RAHASIA-PRIBADI", 1L))),
            allowed,
        )
        assertEquals(Decision.Ignored(IgnoreReason.NOT_GROUP), decision)
        assertEquals(0, textReads)
    }

    @Test
    fun privateChatNamedLikeAnAllowedGroupIsStillDropped() {
        // A contact saved as "[UJI] JETTYFLOW" is still a private chat: the group flag decides.
        val decision = NotificationFilter.decide(notification(group = false), allowed)
        assertEquals(Decision.Ignored(IgnoreReason.NOT_GROUP), decision)
        assertEquals(0, textReads)
    }

    @Test
    fun otherAppsAndRegularWhatsAppAreIgnored() {
        assertEquals(Decision.Ignored(IgnoreReason.OTHER_APP), NotificationFilter.decide(notification(packageName = "com.whatsapp"), allowed))
        assertEquals(Decision.Ignored(IgnoreReason.OTHER_APP), NotificationFilter.decide(notification(packageName = "com.google.android.gm"), allowed))
        assertEquals(0, textReads)
    }

    @Test
    fun groupNotOnTheListIsDroppedWithoutReadingItsText() {
        val decision = NotificationFilter.decide(notification(title = "Grup Operasional Jetty"), allowed)
        assertEquals(Decision.Ignored(IgnoreReason.NOT_ALLOWED), decision)
        assertEquals(0, textReads)
    }

    @Test
    fun summaryNotificationIsIgnored() {
        assertEquals(Decision.Ignored(IgnoreReason.SUMMARY), NotificationFilter.decide(notification(summary = true), allowed))
        assertEquals(0, textReads)
    }

    @Test
    fun groupWithoutTitleIsTreatedAsNotAGroup() {
        assertEquals(Decision.Ignored(IgnoreReason.NOT_GROUP), NotificationFilter.decide(notification(title = "  "), allowed))
    }

    @Test
    fun allowedGroupMessageIsCaptured() {
        val decision = NotificationFilter.decide(notification(), allowed) as Decision.Captured
        assertEquals(1, textReads)
        val message = decision.messages.single()
        assertEquals("[UJI] JETTYFLOW", message.groupTitle)
        assertEquals("UJI Operator", message.sender)
        assertEquals("BG UJI BG 05\n19:55 Stop Loading hujan", message.text)
        assertEquals(1766140000000L, message.postedAt)
        assertFalse(message.truncated)
    }

    @Test
    fun titleMatchIgnoresCaseSpacesAndCountSuffix() {
        val decision = NotificationFilter.decide(notification(title = "[uji]   jettyflow (3 pesan)"), allowed)
        assertTrue(decision is Decision.Captured)
        assertEquals("[uji] jettyflow", (decision as Decision.Captured).groupTitle)
    }

    @Test
    fun onlyWhatsAppGroupIdsAreUsedAsKeys() {
        assertEquals("120363012345678901@g.us", NotificationFilter.groupKeyOf("120363012345678901@g.us"))
        assertNull(NotificationFilter.groupKeyOf("6281234567890@s.whatsapp.net"))
        assertNull(NotificationFilter.groupKeyOf("some-shortcut"))
        val captured = NotificationFilter.decide(notification(shortcut = "6281234567890@s.whatsapp.net"), allowed) as Decision.Captured
        assertNull(captured.messages.single().groupKey)
    }

    @Test
    fun pinnedGroupIdRefusesAnotherGroupWithTheSameName() {
        val pinned = listOf(AllowedGroup("[UJI] JETTYFLOW", "120363000000000001@g.us"))
        assertTrue(NotificationFilter.decide(notification(shortcut = "120363000000000001@g.us"), pinned) is Decision.Captured)
        assertEquals(
            Decision.Ignored(IgnoreReason.NOT_ALLOWED),
            NotificationFilter.decide(notification(shortcut = "120363999999999999@g.us"), pinned),
        )
    }

    @Test
    fun longOrCutTextIsMarked() {
        assertTrue(NotificationFilter.isTruncated("Stop Loading karena hujan deras di…"))
        assertTrue(NotificationFilter.isTruncated("x".repeat(1024)))
        assertTrue(NotificationFilter.isTruncated("x".repeat(5120)))
        assertFalse(NotificationFilter.isTruncated("x".repeat(1023)))
        val long = "x".repeat(9000)
        val captured = NotificationFilter.decide(notification(lines = listOf(RawMessage("A", long, 5L))), allowed) as Decision.Captured
        assertEquals(Protocol.MAX_TEXT, captured.messages.single().text.length)
        assertTrue(captured.messages.single().truncated)
    }

    @Test
    fun emptyLinesAreSkippedAndAnEmptyNotificationIsReported() {
        val decision = NotificationFilter.decide(notification(lines = listOf(RawMessage("A", " ", 5L), RawMessage("A", "x", 0L))), allowed)
        assertEquals(IgnoreReason.NO_MESSAGES, (decision as Decision.Ignored).reason)
        assertEquals("[UJI] JETTYFLOW", decision.allowedGroup?.title)
    }

    @Test
    fun burstOfLinesGivesOneCapturePerLineWithStableFingerprints() {
        val lines = (1..12).map { RawMessage("UJI Operator", "Pesan $it 08:${10 + it} Alongside", 1766140000000L + it) }
        val first = NotificationFilter.decide(notification(lines = lines, number = 12), allowed) as Decision.Captured
        val again = NotificationFilter.decide(notification(lines = lines, number = 12), allowed) as Decision.Captured
        assertEquals(12, first.messages.size)
        assertEquals(12, first.messages.map { it.fingerprint }.toSet().size)
        assertEquals(first.messages.map { it.fingerprint }, again.messages.map { it.fingerprint })
    }

    @Test
    fun gapWhenWhatsAppReportsMoreThanItShowsAndNoneWereSeen() {
        assertEquals(5, Gaps.summaryMissing(reportedCount = 12, linesInNotification = 7, oldestLineTime = 200, lastCapturedTime = 100))
        assertNull(Gaps.summaryMissing(reportedCount = 12, linesInNotification = 7, oldestLineTime = 100, lastCapturedTime = 150))
        assertNull(Gaps.summaryMissing(reportedCount = 0, linesInNotification = 7, oldestLineTime = 200, lastCapturedTime = 100))
    }
}
