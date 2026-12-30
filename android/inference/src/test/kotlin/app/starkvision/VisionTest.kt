package app.starkvision

import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class VisionTest {
    private val secret = "fake-api-key"
    private val sample = byteArrayOf(1, 2, 3)
    private fun profile(p: Provider) = Profile.create(p, p.model.ifEmpty { "model" },
        p.root.ifEmpty { "https://example.invalid/v1" }, secret)

    @Test fun everyProviderUsesItsOwnEndpointAndImageFormat() {
        for (provider in Provider.entries) {
            val p = profile(provider)
            val request = makeRequest(p, Mode.READ, "", sample, listOf(Turn("Before", "Here")))
            val suffix = when (provider) {
                Provider.CLAUDE -> "/messages"
                Provider.GROK -> "/responses"
                else -> "/chat/completions"
            }
            assertEquals(p.root + suffix, request.url.toString())
            assertEquals("POST", request.method)
            assertTrue(request.url.isHttps)
            val json = JSONObject(Buffer().also { request.body!!.writeTo(it) }.readUtf8())
            assertFalse(json.toString().contains(secret))
            assertEquals(p.model, json.getString("model"))
            val messages = json.getJSONArray(if (provider == Provider.GROK) "input" else "messages")
            val content = messages.getJSONObject(messages.length() - 1).getJSONArray("content")
            assertEquals("Here", messages.getJSONObject(messages.length() - 2).getString("content"))
            if (provider == Provider.CLAUDE) {
                assertTrue(json.has("system"))
                assertEquals(secret, request.header("x-api-key"))
                assertNull(request.header("Authorization"))
                assertEquals("AQID", content.getJSONObject(0).getJSONObject("source").getString("data"))
            } else {
                assertEquals("Bearer $secret", request.header("Authorization"))
                assertEquals("system", messages.getJSONObject(0).getString("role"))
                val jpeg = "data:image/jpeg;base64,AQID"
                if (provider == Provider.GROK) {
                    assertFalse(json.getBoolean("store"))
                    assertEquals(jpeg, content.getJSONObject(0).getString("image_url"))
                } else {
                    val url = content.getJSONObject(1).getJSONObject("image_url").getString("url")
                    assertEquals(if (provider == Provider.ZHIPU) "AQID" else jpeg, url)
                }
            }
        }
    }

    @Test fun savedSecretsAreBoundToProviderAndApiRoot() {
        val c = Provider.CUSTOM
        val old = profile(c)
        assertEquals(secret, Profile.create(c, "other", old.root + "/", "", old).key)
        for (root in listOf("https://other.invalid", old.root + "/new")) {
            val changed = Profile.create(c, "model", root, "", old)
            assertTrue(changed.key.isEmpty())
            assertNull(makeRequest(changed, Mode.ASK, "Test", null, emptyList()).header("Authorization"))
        }
        val openai = profile(Provider.OPENAI)
        assertTrue(Profile.create(c, "model", openai.root, "", openai).key.isEmpty())
        assertFalse(old.toString().contains(secret))
    }

    @Test fun invalidSettingsAreRejectedBeforeNetworking() {
        val c = Provider.CUSTOM
        for (root in listOf("http://x.invalid", "https://name:pass@x.invalid", "https://x.invalid?q",
            "https://x.invalid/#a", "https://x.invalid/v1/chat/completions", "bad")) {
            assertThrows(VisionError::class.java) { Profile.create(c, "model", root, secret) }
        }
        val p = Provider.OPENAI
        assertThrows(VisionError::class.java) { Profile.create(p, p.model, "https://other.invalid", secret) }
        assertThrows(VisionError::class.java) { Profile.create(p, "", p.root, secret) }
        assertThrows(VisionError::class.java) { Profile.create(p, p.model, p.root, "") }
        assertThrows(VisionError::class.java) { Profile.create(p, p.model, p.root, "bad\nkey") }
    }

    @Test fun extractsOnlyAssistantTextAndSuppressesUpstreamErrors() {
        val chat = """{"choices":[{"message":{"content":" Answer "}}]}"""
        val claude = """{"content":[{"type":"thinking","text":"hidden"},{"type":"text","text":"Answer"}]}"""
        val grok = """{"output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Answer"}]}]}"""
        for (provider in Provider.entries) {
            val raw = when (provider) {
                Provider.CLAUDE -> claude
                Provider.GROK -> grok
                else -> chat
            }
            assertEquals("Answer", parseAnswer(provider, raw))
            for (bad in listOf("bad-json", "{}", """{"error":"$secret"}""", """{"status":"incomplete"}""")) {
                val failure = assertThrows(VisionError::class.java) { parseAnswer(provider, bad) }
                assertFalse(failure.message!!.contains(secret))
            }
        }
        assertTrue(httpFailure(307).message!!.contains("redirect"))
    }

    @Test fun keepsOnlySixTextTurnsAndRespectsInputLimits() {
        val p = profile(Provider.OPENAI)
        val history = (1..9).map { Turn("Question $it", "Answer $it") }
        val request = makeRequest(p, Mode.ASK, "Follow up", null, history)
        val body = JSONObject(Buffer().also { request.body!!.writeTo(it) }.readUtf8())
        val messages = body.getJSONArray("messages")
        assertEquals(14, messages.length())
        assertEquals("Question 4", messages.getJSONObject(1).getString("content"))
        assertFalse(body.toString().contains("image_url"))
        assertThrows(VisionError::class.java) { makeRequest(p, Mode.ASK, "x".repeat(8001), null, history) }
        assertThrows(VisionError::class.java) { makeRequest(p, Mode.ASK, "", ByteArray(4194305), history) }
    }
}
