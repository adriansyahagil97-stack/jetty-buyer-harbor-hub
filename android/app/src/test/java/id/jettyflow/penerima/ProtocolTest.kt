package id.jettyflow.penerima

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

class ProtocolTest {
    @Test
    fun signatureMatchesTheServerSideVector() {
        // Same inputs as src/test/device-ingest.test.ts; value computed with Node's crypto.createHmac.
        val secret = Base64.getDecoder().decode("MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
        val signature = Protocol.sign(secret, "6f1d2c3b-4a59-4e8f-9a0b-1c2d3e4f5a6b", 1766140000000L, "abcabcabcabcabcabc", "{\"v\":1,\"items\":[]}")
        assertEquals("8596943f662e1be35a11cf22cf6f3ffcd16eb10480114a8648e73494a5d0dc44", signature)
    }

    @Test
    fun noncesAreLongUrlSafeAndDifferent() {
        val a = Protocol.newNonce()
        val b = Protocol.newNonce()
        assertTrue(Regex("^[A-Za-z0-9_-]{16,64}$").matches(a))
        assertTrue(a != b)
    }

    @Test
    fun pairingCodeRules() {
        assertEquals("ABCDEFGH23", Protocol.normalizePairingCode("abcde-fgh23"))
        assertNull(Protocol.normalizePairingCode("ABCDE-FGHI0"))
        assertNull(Protocol.normalizePairingCode("short"))
    }
}
