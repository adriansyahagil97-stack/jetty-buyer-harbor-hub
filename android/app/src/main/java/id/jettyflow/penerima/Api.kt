package id.jettyflow.penerima

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** HTTPS calls to the JETTYFLOW Preview (BuildConfig.BASE_URL). Plain HTTP is refused by the manifest. */
class Api(private val baseUrl: String = BuildConfig.BASE_URL) {
    data class Reply(val status: Int, val body: JSONObject)

    fun pair(code: String, info: Map<String, String>): Reply {
        val body = JSONObject().put("code", code).put("info", JSONObject(info as Map<*, *>)).toString()
        return post("/api/device/pair", body, emptyMap())
    }

    fun signed(path: String, deviceId: String, secret: ByteArray, clockOffsetMs: Long, body: String): Reply {
        val timestamp = System.currentTimeMillis() + clockOffsetMs
        val nonce = Protocol.newNonce()
        val headers = mapOf(
            Protocol.HEADER_DEVICE to deviceId,
            Protocol.HEADER_TIMESTAMP to timestamp.toString(),
            Protocol.HEADER_NONCE to nonce,
            Protocol.HEADER_SIGNATURE to Protocol.sign(secret, deviceId, timestamp, nonce, body),
        )
        return post(path, body, headers)
    }

    private fun post(path: String, body: String, headers: Map<String, String>): Reply {
        require(baseUrl.startsWith("https://")) { "HTTPS only" }
        val connection = URL(baseUrl + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.doOutput = true
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("content-type", "application/json; charset=utf-8")
            connection.setRequestProperty("accept", "application/json")
            headers.forEach { (key, value) -> connection.setRequestProperty(key, value) }
            connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.use { input ->
                val bytes = input.readNBytesCompat(MAX_REPLY)
                String(bytes, Charsets.UTF_8)
            } ?: ""
            val json = try {
                JSONObject(text)
            } catch (_: Exception) {
                JSONObject().put("error", "BAD_REPLY")
            }
            return Reply(status, json)
        } catch (error: IOException) {
            return Reply(0, JSONObject().put("error", "NETWORK"))
        } finally {
            connection.disconnect()
        }
    }

    private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (out.size() < limit) {
            val read = read(buffer, 0, minOf(buffer.size, limit - out.size()))
            if (read < 0) break
            out.write(buffer, 0, read)
        }
        return out.toByteArray()
    }

    companion object {
        private const val MAX_REPLY = 256 * 1024
    }
}
