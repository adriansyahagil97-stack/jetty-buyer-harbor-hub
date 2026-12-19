package id.jettyflow.penerima

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * The only shapes this app ever sends. A message item holds exactly: group title, group id (WhatsApp group
 * id format only), sender name as shown in the notification, text, send time and a "maybe cut" flag.
 * No phone number, contact list, notification key, other app or private chat is ever put in an item.
 */
object PushItems {
    fun newId(): String = UUID.randomUUID().toString()

    fun message(id: String, message: CapturedMessage): JSONObject = JSONObject()
        .put("kind", "message")
        .put("id", id)
        .put("app", NotificationFilter.WA_BUSINESS)
        .put("group", true)
        .put("group_title", message.groupTitle)
        .put("group_key", message.groupKey ?: JSONObject.NULL)
        .put("sender", message.sender ?: JSONObject.NULL)
        .put("text", message.text)
        .put("posted_at", message.postedAt)
        .put("truncated", message.truncated)

    /** [groupTitle] only for an allowed group; null otherwise. */
    fun gap(id: String, reason: String, groupTitle: String?, count: Int?, at: Long): JSONObject = JSONObject()
        .put("kind", "gap")
        .put("id", id)
        .put("reason", reason)
        .put("group_title", groupTitle ?: JSONObject.NULL)
        .put("count", count ?: JSONObject.NULL)
        .put("at", at)

    fun heartbeat(id: String, at: Long, stats: Map<String, Any>): JSONObject {
        val json = JSONObject()
        for ((key, value) in stats) if (key in HEARTBEAT_KEYS) json.put(key, value)
        return JSONObject().put("kind", "heartbeat").put("id", id).put("at", at).put("stats", json)
    }

    fun body(items: List<JSONObject>): String {
        require(items.size <= Protocol.MAX_ITEMS) { "at most ${Protocol.MAX_ITEMS} items" }
        return JSONObject().put("v", Protocol.VERSION).put("items", JSONArray(items)).toString()
    }

    /** Same whitelist as the server (migration 0007): counters and flags only. */
    val HEARTBEAT_KEYS = setOf(
        "app_version", "android_sdk", "device_model", "listener_connected", "notification_access",
        "battery_optimization_ignored", "wa_business_installed", "queue_size", "posted_total",
        "dropped_other_app", "dropped_not_group", "dropped_not_allowed", "dropped_summary", "captured",
        "sent_total", "send_failures", "last_error_code", "uptime_minutes", "gaps_reported",
    )
}
