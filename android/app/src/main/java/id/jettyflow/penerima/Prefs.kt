package id.jettyflow.penerima

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * App settings in private storage. The device secret is encrypted with a key that lives in the Android
 * Keystore and never leaves it; the stored value is useless without that key. Counters hold numbers only.
 */
class Prefs(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("penerima", Context.MODE_PRIVATE)

    var deviceId: String?
        get() = prefs.getString("device_id", null)
        set(value) = prefs.edit().putString("device_id", value).apply()

    val isPaired: Boolean get() = deviceId != null && prefs.contains("secret")

    fun saveSecret(secret: ByteArray) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, keystoreKey())
        val sealed = cipher.iv + cipher.doFinal(secret)
        prefs.edit().putString("secret", Base64.getEncoder().encodeToString(sealed)).apply()
    }

    fun secret(): ByteArray? {
        val sealed = prefs.getString("secret", null)?.let { Base64.getDecoder().decode(it) } ?: return null
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, keystoreKey(), GCMParameterSpec(128, sealed.copyOfRange(0, 12)))
            cipher.doFinal(sealed.copyOfRange(12, sealed.size))
        } catch (_: Exception) {
            null
        }
    }

    /** Server clock minus phone clock, learned from the server's answers. */
    var clockOffsetMs: Long
        get() = prefs.getLong("clock_offset", 0L)
        set(value) = prefs.edit().putLong("clock_offset", value).apply()

    var groups: List<AllowedGroup>
        get() {
            val array = JSONArray(prefs.getString("groups", "[]"))
            return (0 until array.length()).map { i ->
                val item = array.getJSONObject(i)
                val key = if (item.isNull("group_key")) null else item.optString("group_key").ifEmpty { null }
                AllowedGroup(item.getString("title"), key)
            }
        }
        set(value) {
            val array = JSONArray()
            value.forEach { array.put(JSONObject().put("title", it.title).put("group_key", it.groupKey ?: JSONObject.NULL)) }
            prefs.edit().putString("groups", array.toString()).apply()
        }

    var applyMode: String
        get() = prefs.getString("apply_mode", "") ?: ""
        set(value) = prefs.edit().putString("apply_mode", value).apply()

    var heartbeatMinutes: Int
        get() = prefs.getInt("heartbeat_minutes", 5)
        set(value) = prefs.edit().putInt("heartbeat_minutes", value.coerceIn(1, 60)).apply()

    var lastConfigAt: Long
        get() = prefs.getLong("last_config_at", 0L)
        set(value) = prefs.edit().putLong("last_config_at", value).apply()

    var lastSentAt: Long
        get() = prefs.getLong("last_sent_at", 0L)
        set(value) = prefs.edit().putLong("last_sent_at", value).apply()

    var lastHeartbeatAt: Long
        get() = prefs.getLong("last_heartbeat_at", 0L)
        set(value) = prefs.edit().putLong("last_heartbeat_at", value).apply()

    /** An error code only (for example "UNAUTHORIZED"), never message content. */
    var lastError: String
        get() = prefs.getString("last_error", "") ?: ""
        set(value) = prefs.edit().putString("last_error", value.take(40)).apply()

    var listenerConnected: Boolean
        get() = prefs.getBoolean("listener_connected", false)
        set(value) = prefs.edit().putBoolean("listener_connected", value).apply()

    var listenerWasDisconnected: Boolean
        get() = prefs.getBoolean("listener_was_disconnected", false)
        set(value) = prefs.edit().putBoolean("listener_was_disconnected", value).apply()

    fun lastGapAt(reason: String): Long = prefs.getLong("last_gap_at_$reason", 0L)
    fun setLastGapAt(reason: String, time: Long) = prefs.edit().putLong("last_gap_at_$reason", time).apply()

    var lastFormatGapAt: Long
        get() = prefs.getLong("last_format_gap_at", 0L)
        set(value) = prefs.edit().putLong("last_format_gap_at", value).apply()

    fun count(name: String): Long = prefs.getLong("count_$name", 0L)

    fun increment(name: String, by: Long = 1) {
        synchronized(LOCK) { prefs.edit().putLong("count_$name", count(name) + by).apply() }
    }

    /** Unpair: forget the device id, its secret, groups and counters. */
    fun clearPairing() {
        prefs.edit().clear().apply()
        try {
            KeyStore.getInstance(KEYSTORE).apply { load(null) }.deleteEntry(KEY_ALIAS)
        } catch (_: Exception) {
        }
    }

    private fun keystoreKey(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    companion object {
        private const val KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "penerima-device-secret"
        private val LOCK = Any()
    }
}
