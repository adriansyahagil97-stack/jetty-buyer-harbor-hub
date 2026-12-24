package id.jettyflow.penerima

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationFilterTest {
    private companion object {
        const val GROUP_ID = "120363000000000001@g.us"
        const val OTHER_GROUP_ID = "120363999999999999@g.us"
    }

    private val allowed = listOf(AllowedGroup("[UJI] JETTYFLOW", null))
    private var textReads = 0

    private fun notification(
        packageName: String = NotificationFilter.WA_BUSINESS,
        group: Boolean = true,
        title: String? = "[UJI] JETTYFLOW",
        summary: Boolean = false,
        // Every real WhatsApp group notification is expected to carry the group id (checked on a phone in M3).
        shortcut: String? = GROUP_ID,
        number: Int = 0,
        otherProfile: Boolean = false,
        lines: List<RawMessage> = listOf(RawMessage("UJI Operator", "BG UJI BG 05\n19:55 Stop Loading hujan", 1766140000000L)),
    ) = RawNotification(packageName, summary, group, title, shortcut, number, otherProfile) {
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
        val captured = NotificationFilter.decide(notification(), allowed) as Decision.Captured
        assertEquals(GROUP_ID, captured.messages.single().groupKey)
    }

    // ---- Phase 3A (T1): a group is identified by its group id, never by its name alone ----

    private val pinned = listOf(AllowedGroup("[UJI] JETTYFLOW", GROUP_ID))

    @Test
    fun t1ValidPinnedIdIsCaptured() {
        val captured = NotificationFilter.decide(notification(shortcut = GROUP_ID), pinned) as Decision.Captured
        assertEquals(GROUP_ID, captured.messages.single().groupKey)
        assertEquals(1, textReads)
    }

    @Test
    fun t2MissingIdIsNotSentAndNotGuessedEvenForAnAllowedName() {
        for (missing in listOf(null, "", "  ", "some-shortcut", "120363000000000001")) {
            for (groups in listOf(pinned, allowed)) {
                val decision = NotificationFilter.decide(notification(shortcut = missing), groups)
                assertEquals("$missing", Decision.Ignored(IgnoreReason.GROUP_ID_MISSING, groups.single()), decision)
            }
        }
        assertEquals(0, textReads)
    }

    @Test
    fun t3DifferentIdForAPinnedGroupIsRefused() {
        assertEquals(Decision.Ignored(IgnoreReason.NOT_ALLOWED), NotificationFilter.decide(notification(shortcut = OTHER_GROUP_ID), pinned))
        assertEquals(0, textReads)
    }

    @Test
    fun t4SameNameDifferentIdIsRefusedOnceTheIdIsPinned() {
        // Another group renamed to "[UJI] JETTYFLOW" (case and spaces changed too).
        val decision = NotificationFilter.decide(notification(title = "[uji]  JETTYFLOW", shortcut = OTHER_GROUP_ID), pinned)
        assertEquals(Decision.Ignored(IgnoreReason.NOT_ALLOWED), decision)
        assertEquals(0, textReads)
    }

    @Test
    fun t5PersonIdsAreNeverGroupIds() {
        for (id in listOf("6281234567890@s.whatsapp.net", "123456789012345@lid", "6281234567890@c.us")) {
            assertNull(NotificationFilter.groupKeyOf(id))
            assertEquals(id, Decision.Ignored(IgnoreReason.NOT_GROUP), NotificationFilter.decide(notification(shortcut = id), pinned))
        }
        assertEquals(0, textReads)
    }

    @Test
    fun t6BroadcastStatusAndChannelIdsAreNeverGroupIds() {
        for (id in listOf("1234567890@broadcast", "status@broadcast", "120363000000000009@newsletter", "120363000000000001@g.us.evil")) {
            assertNull(NotificationFilter.groupKeyOf(id))
            assertEquals(id, Decision.Ignored(IgnoreReason.NOT_GROUP), NotificationFilter.decide(notification(shortcut = id), pinned))
        }
        assertEquals(0, textReads)
    }

    @Test
    fun t7GroupNotRegisteredIsRefusedEvenWithAValidId() {
        val decision = NotificationFilter.decide(notification(title = "[UJI] GRUP LAIN", shortcut = OTHER_GROUP_ID), pinned)
        assertEquals(Decision.Ignored(IgnoreReason.NOT_ALLOWED), decision)
        assertEquals(0, textReads)
    }

    @Test
    fun t8RenamedGroupIsHeldUntilRegisteredAgain() {
        // The pinned group itself was renamed in WhatsApp: same id, new name. Not sent; the admin is told.
        val decision = NotificationFilter.decide(notification(title = "[UJI] JETTYFLOW BARU", shortcut = GROUP_ID), pinned)
        assertEquals(Decision.Ignored(IgnoreReason.GROUP_RENAMED, pinned.single()), decision)
        assertEquals(0, textReads)
        // Once the admin registers the new name (a new, unpinned entry), it is captured again.
        val registered = listOf(AllowedGroup("[UJI] JETTYFLOW BARU", null))
        assertTrue(NotificationFilter.decide(notification(title = "[UJI] JETTYFLOW BARU", shortcut = GROUP_ID), registered) is Decision.Captured)
    }

    @Test
    fun aPersonsChatIdIsNeverAGroupEvenWithTheGroupFlagAndAnAllowedName() {
        // Main phone: a contact, a broadcast list, Status or a channel named like an allowed group, even if a
        // WhatsApp version marked it as a group conversation, is dropped before any text is read.
        for (id in listOf(
            "6281234567890@s.whatsapp.net",
            "123456789012345@lid",
            "status@broadcast",
            "1234567890@broadcast",
            "120363000000000009@newsletter",
        )) {
            assertEquals(id, Decision.Ignored(IgnoreReason.NOT_GROUP), NotificationFilter.decide(notification(shortcut = id), allowed))
        }
        assertEquals(0, textReads)
    }

    @Test
    fun regularWhatsAppOnTheSamePhoneIsDroppedWithoutReadingAnything() {
        // Main phone with both apps: a WhatsApp Messenger group with exactly the allowed name and id.
        val decision = NotificationFilter.decide(
            notification(packageName = "com.whatsapp", shortcut = "120363000000000001@g.us"),
            listOf(AllowedGroup("[UJI] JETTYFLOW", "120363000000000001@g.us")),
        )
        assertEquals(Decision.Ignored(IgnoreReason.OTHER_APP), decision)
        assertEquals(0, textReads)
    }

    @Test
    fun aSecondCopyOfWhatsAppBusinessInAnotherProfileIsDropped() {
        // "Dual Messenger" or a work profile: same package, another number. Not read, not sent.
        val decision = NotificationFilter.decide(notification(otherProfile = true), allowed)
        assertEquals(Decision.Ignored(IgnoreReason.OTHER_PROFILE), decision)
        assertEquals(0, textReads)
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
