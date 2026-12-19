package id.jettyflow.penerima

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PushItemsTest {
    @Test
    fun messageItemHoldsOnlyTheAgreedFields() {
        val item = PushItems.message(
            "id-1",
            CapturedMessage("[UJI] JETTYFLOW", "120363000000000001@g.us", "UJI Operator", "08:00 Alongside", 1766140000000L, false, "fp"),
        )
        assertEquals(
            setOf("kind", "id", "app", "group", "group_title", "group_key", "sender", "text", "posted_at", "truncated"),
            item.keys().asSequence().toSet(),
        )
        assertEquals(true, item.getBoolean("group"))
        assertFalse(item.toString().contains("fp"))
    }

    @Test
    fun heartbeatKeepsOnlyWhitelistedCounters() {
        val item = PushItems.heartbeat("h", 1L, mapOf("queue_size" to 3, "captured" to 9, "last_text" to "RAHASIA", "contact" to "Budi"))
        assertEquals(setOf("queue_size", "captured"), item.getJSONObject("stats").keys().asSequence().toSet())
    }

    @Test
    fun bodyHasAtMost25Items() {
        val items = (1..25).map { PushItems.gap("g$it", "SUMMARY", null, 1, 1L) }
        assertEquals(25, JSONObject(PushItems.body(items)).getJSONArray("items").length())
        assertThrows(IllegalArgumentException::class.java) { PushItems.body(items + PushItems.gap("x", "SUMMARY", null, 1, 1L)) }
    }

    @Test
    fun manifestAsksOnlyForTheDocumentedPermissions() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        val permissions = Regex("uses-permission android:name=\"([^\"]+)\"").findAll(manifest).map { it.groupValues[1] }.toSet()
        assertEquals(
            setOf("android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE", "android.permission.RECEIVE_BOOT_COMPLETED"),
            permissions,
        )
        for (forbidden in listOf("READ_CONTACTS", "READ_SMS", "BIND_ACCESSIBILITY_SERVICE", "READ_EXTERNAL_STORAGE", "RECORD_AUDIO", "ACCESS_FINE_LOCATION")) {
            assertFalse(forbidden, manifest.contains(forbidden))
        }
        assertFalse(manifest.contains("usesCleartextTraffic=\"true\""))
        assertFalse(manifest.contains("allowBackup=\"true\""))
    }

    @Test
    fun appCodeNeverLogsAndTalksOnlyToTheConfiguredServer() {
        val sources = File("src/main/java").walkTopDown().filter { it.extension == "kt" }.toList()
        for (file in sources) {
            val code = file.readText()
            assertFalse("${file.name} uses android.util.Log", code.contains("android.util.Log") || Regex("\\bLog\\.[dviwe]\\(").containsMatchIn(code))
            assertFalse("${file.name} prints", code.contains("println("))
            assertFalse("${file.name} has a URL", Regex("\"https?://[A-Za-z0-9]").containsMatchIn(code))
        }
    }

    @Test
    fun aBatchOfLongMessagesStaysUnderTheServerLimit() {
        // 25 messages of 8,000 three-byte characters would be ~600 KB; the server accepts 128 KB.
        val long = "\u20AC".repeat(Protocol.MAX_TEXT)
        val items = (1..25).map {
            PushItems.message("id-$it", CapturedMessage("[UJI] G", null, null, long, 1766140000000L + it, false, "fp$it"))
        }
        val batch = Sync.batch(items)
        assertTrue(batch.isNotEmpty())
        assertTrue(PushItems.body(batch).toByteArray(Charsets.UTF_8).size <= 100_000)
        assertEquals("id-1", batch.first().getString("id"))
        // As full as the limit allows: one more item would go over it.
        assertTrue(PushItems.body(items.take(batch.size + 1)).toByteArray(Charsets.UTF_8).size > 100_000)
        // Short messages are sent 25 at a time.
        val short = (1..25).map { PushItems.message("s$it", CapturedMessage("[UJI] G", null, null, "08:00 A/S", 1L, false, "f$it")) }
        assertEquals(25, Sync.batch(short).size)
    }
}
