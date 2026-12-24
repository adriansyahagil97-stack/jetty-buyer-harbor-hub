package id.jettyflow.penerima

import android.app.NotificationManager
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Sends the queue, fetches the allowed groups and reports status. One background thread; nothing here
 * reads notifications. Items leave the queue only when the server has answered for them.
 */
object Sync {
    private val executor = Executors.newSingleThreadExecutor()
    private const val PERIODIC_JOB = 1
    private const val RETRY_JOB = 2

    fun kick(context: Context) {
        val app = context.applicationContext
        executor.execute { runCatching { sendQueue(app) } }
    }

    fun refreshConfigAsync(context: Context, then: (() -> Unit)? = null) {
        val app = context.applicationContext
        executor.execute {
            runCatching { refreshConfig(app) }
            then?.invoke()
        }
    }

    /** Called by the listener every few minutes and by the periodic job. */
    fun heartbeatAsync(context: Context) {
        val app = context.applicationContext
        executor.execute {
            runCatching {
                val prefs = Prefs(app)
                if (!prefs.isPaired) return@runCatching
                if (System.currentTimeMillis() - prefs.lastConfigAt > 15 * 60_000L) refreshConfig(app)
                Store(app).enqueue(PushItems.heartbeat(PushItems.newId(), System.currentTimeMillis(), stats(app)))
                prefs.lastHeartbeatAt = System.currentTimeMillis()
                sendQueue(app)
            }
        }
    }

    fun stats(context: Context): Map<String, Any> {
        val prefs = Prefs(context)
        return mapOf(
            "app_version" to BuildConfig.VERSION_NAME,
            "android_sdk" to Build.VERSION.SDK_INT.toString(),
            "device_model" to "${Build.MANUFACTURER} ${Build.MODEL}".take(40),
            "listener_connected" to prefs.listenerConnected,
            "notification_access" to hasNotificationAccess(context),
            "battery_optimization_ignored" to ignoresBatteryOptimization(context),
            "wa_business_installed" to isWhatsAppBusinessInstalled(context),
            "queue_size" to Store(context).size(),
            "posted_total" to prefs.count("posted_total"),
            "dropped_other_app" to prefs.count("dropped_other_app"),
            "dropped_not_group" to prefs.count("dropped_not_group"),
            "dropped_not_allowed" to prefs.count("dropped_not_allowed"),
            "dropped_summary" to prefs.count("dropped_summary"),
            "dropped_other_profile" to prefs.count("dropped_other_profile"),
            "dropped_no_group_id" to prefs.count("dropped_no_group_id"),
            "dropped_renamed" to prefs.count("dropped_renamed"),
            "captured" to prefs.count("captured"),
            "sent_total" to prefs.count("sent_total"),
            "send_failures" to prefs.count("send_failures"),
            "gaps_reported" to prefs.count("gaps_reported"),
            "last_error_code" to prefs.lastError,
            "uptime_minutes" to SystemClock.elapsedRealtime() / 60_000L,
        )
    }

    fun hasNotificationAccess(context: Context): Boolean =
        context.getSystemService(NotificationManager::class.java)
            .isNotificationListenerAccessGranted(ComponentName(context, ListenerService::class.java))

    fun ignoresBatteryOptimization(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    fun isWhatsAppBusinessInstalled(context: Context): Boolean = try {
        context.packageManager.getPackageInfo(NotificationFilter.WA_BUSINESS, 0)
        true
    } catch (_: Exception) {
        false
    }

    private fun refreshConfig(context: Context) {
        val prefs = Prefs(context)
        val deviceId = prefs.deviceId ?: return
        val secret = prefs.secret() ?: return
        var reply = Api().signed("/api/device/config", deviceId, secret, prefs.clockOffsetMs, "{}")
        if (adjustClock(prefs, reply)) reply = Api().signed("/api/device/config", deviceId, secret, prefs.clockOffsetMs, "{}")
        if (isUnauthorized(reply)) {
            stopAfterRevoke(context)
            return
        }
        if (reply.status != 200) {
            prefs.lastError = reply.body.optString("error", "HTTP_${reply.status}")
            return
        }
        val config = reply.body.optJSONObject("config") ?: return
        val groups = config.optJSONArray("groups")
        prefs.groups = (0 until (groups?.length() ?: 0)).map { i ->
            val group = groups!!.getJSONObject(i)
            AllowedGroup(group.getString("title"), if (group.isNull("group_key")) null else group.optString("group_key"))
        }
        prefs.applyMode = config.optString("apply_mode")
        prefs.heartbeatMinutes = config.optInt("heartbeat_minutes", 5)
        prefs.lastConfigAt = System.currentTimeMillis()
        if (prefs.lastError == "UNAUTHORIZED" || prefs.lastError.startsWith("HTTP_")) prefs.lastError = ""
    }

    /** True when the server said our clock is off and we corrected it. */
    private fun adjustClock(prefs: Prefs, reply: Api.Reply): Boolean {
        if (reply.status == 401 && reply.body.optString("error") == "STALE_REQUEST" && reply.body.has("server_time")) {
            prefs.clockOffsetMs = reply.body.getLong("server_time") - System.currentTimeMillis()
            return true
        }
        return false
    }

    private fun isUnauthorized(reply: Api.Reply): Boolean =
        reply.status == 401 && reply.body.optString("error") == "UNAUTHORIZED"

    /**
     * The server no longer accepts this phone (revoked on the Perangkat page, or its key was deleted): stop
     * at once. Jobs are cancelled, the unsent queue and the key are deleted, nothing more is captured.
     * Only the reason stays, so the screen can say why.
     */
    private fun stopAfterRevoke(context: Context) {
        cancelAll(context)
        Store(context).clearAll()
        val prefs = Prefs(context)
        prefs.clearPairing()
        prefs.lastError = "UNAUTHORIZED"
    }

    /** Largest batch, in bytes, the phone sends; the server accepts up to 128 KB. */
    private const val MAX_BATCH_BYTES = 100_000

    /** The first queued items whose body stays under [MAX_BATCH_BYTES] (always at least one item). */
    fun batch(items: List<JSONObject>): List<JSONObject> {
        var count = items.size
        while (count > 1 && PushItems.body(items.take(count)).toByteArray(Charsets.UTF_8).size > MAX_BATCH_BYTES) count--
        return items.take(count)
    }

    private fun sendQueue(context: Context) {
        val prefs = Prefs(context)
        val store = Store(context)
        val deviceId = prefs.deviceId ?: return
        val secret = prefs.secret() ?: return
        repeat(20) {
            val items = batch(store.peek(Protocol.MAX_ITEMS))
            if (items.isEmpty()) return
            val body = PushItems.body(items)
            var reply = Api().signed("/api/device/push", deviceId, secret, prefs.clockOffsetMs, body)
            if (adjustClock(prefs, reply)) reply = Api().signed("/api/device/push", deviceId, secret, prefs.clockOffsetMs, body)
            when {
                reply.status == 200 -> {
                    val results = reply.body.optJSONArray("results")
                    val done = mutableListOf<String>()
                    var staleGroups = false
                    for (i in 0 until (results?.length() ?: 0)) {
                        val result: JSONObject = results!!.getJSONObject(i)
                        done.add(result.optString("id"))
                        when (result.optString("status")) {
                            "PROCESSED", "NEEDS_REVIEW", "DUPLICATE" -> prefs.increment("sent_total")
                            "REJECTED_GROUP", "REJECTED_GROUP_RENAMED" -> staleGroups = true
                        }
                    }
                    // Every item the server answered for is final (stored, duplicate or refused).
                    store.remove(done)
                    if (done.isEmpty()) store.remove(items.map { it.getString("id") })
                    prefs.lastSentAt = System.currentTimeMillis()
                    if (prefs.lastError.isNotEmpty() && prefs.lastError != "UNAUTHORIZED") prefs.lastError = ""
                    if (staleGroups) refreshConfig(context)
                }
                reply.status == 409 -> Unit // nonce clash: try again with a new one
                reply.status == 400 && reply.body.optString("error") == "BODY_INVALID" -> {
                    // Should never happen; drop the batch so one bad item cannot block the queue forever.
                    store.remove(items.map { it.getString("id") })
                    prefs.lastError = "BODY_INVALID"
                }
                isUnauthorized(reply) -> {
                    stopAfterRevoke(context)
                    return
                }
                else -> {
                    prefs.increment("send_failures")
                    prefs.lastError = reply.body.optString("error", "HTTP_${reply.status}")
                    scheduleRetry(context)
                    return
                }
            }
        }
    }

    fun schedulePeriodic(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java)
        scheduler.schedule(
            JobInfo.Builder(PERIODIC_JOB, ComponentName(context, SyncJobService::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60_000L)
                .setPersisted(true)
                .build(),
        )
    }

    private fun scheduleRetry(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java)
        scheduler.schedule(
            JobInfo.Builder(RETRY_JOB, ComponentName(context, SyncJobService::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(30_000L)
                .setBackoffCriteria(60_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setPersisted(true)
                .build(),
        )
    }

    fun cancelAll(context: Context) {
        context.getSystemService(JobScheduler::class.java).cancelAll()
    }

    /** Runs on the sync thread; the caller gets the outcome on that thread. */
    fun pairAsync(context: Context, code: String, done: (String?) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val reply = Api().pair(
                code,
                mapOf(
                    "device_model" to "${Build.MANUFACTURER} ${Build.MODEL}".take(80),
                    "app_version" to BuildConfig.VERSION_NAME,
                    "android_sdk" to Build.VERSION.SDK_INT.toString(),
                ),
            )
            if (reply.status != 200 || !reply.body.optBoolean("ok")) {
                done(reply.body.optString("error", "HTTP_${reply.status}"))
                return@execute
            }
            val prefs = Prefs(app)
            prefs.saveSecret(java.util.Base64.getDecoder().decode(reply.body.getString("secret")))
            prefs.deviceId = reply.body.getString("device_id")
            if (reply.body.has("server_time")) prefs.clockOffsetMs = reply.body.getLong("server_time") - System.currentTimeMillis()
            runCatching { refreshConfig(app) }
            schedulePeriodic(app)
            done(null)
        }
    }
}
