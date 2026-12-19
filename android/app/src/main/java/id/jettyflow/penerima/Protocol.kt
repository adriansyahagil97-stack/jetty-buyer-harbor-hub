package id.jettyflow.penerima

import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Wire format shared with the Worker (src/lib/device/protocol.ts). Keep both in step.
 *
 * Every request after pairing carries a signature over device id, time, a one-time nonce and the exact
 * body: hex(HMAC-SHA256(secret, id + "\n" + time + "\n" + nonce + "\n" + body)).
 * The server refuses a request more than 5 minutes off its clock or with a nonce it has seen.
 */
object Protocol {
    const val VERSION = 1
    const val MAX_ITEMS = 25
    const val MAX_TEXT = 8000

    const val HEADER_DEVICE = "x-jf-device"
    const val HEADER_TIMESTAMP = "x-jf-timestamp"
    const val HEADER_NONCE = "x-jf-nonce"
    const val HEADER_SIGNATURE = "x-jf-signature"

    fun canonical(deviceId: String, timestamp: Long, nonce: String, body: String): String =
        "$deviceId\n$timestamp\n$nonce\n$body"

    fun sign(secret: ByteArray, deviceId: String, timestamp: Long, nonce: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret, "HmacSHA256"))
        val bytes = mac.doFinal(canonical(deviceId, timestamp, nonce, body).toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /** 32 URL-safe characters from 24 random bytes. */
    fun newNonce(random: SecureRandom = SecureRandom()): String {
        val bytes = ByteArray(24)
        random.nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    /** "abcde-fgh23" → "ABCDEFGH23"; null when it cannot be a pairing code (I, L, O, 0 and 1 are never used). */
    fun normalizePairingCode(input: String): String? {
        val code = input.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' }
        return if (Regex("^[A-HJ-KM-NP-Z2-9]{10}$").matches(code)) code else null
    }
}
