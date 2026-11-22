package app.picplease.helper

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Not in the test list: the parser behind "Valid scan" and "Unknown code". */
class SessionLinkParserTest {
    private val id = "8F14E45F-CEEA-467A-9575-6E2B5C1E7C3A"
    private val host = "picplease.app"

    @Test fun readsIdFromPathAndSecretFromFragment() {
        assertEquals(
            SessionLink(id.lowercase(), "abc_DEF-123"),
            SessionLinkParser.parse("https://picplease.app/s/$id#abc_DEF-123", host),
        )
    }

    @Test fun refusesOtherLinks() {
        for (text in listOf(
            "https://evil.app/s/$id#abc", // other host
            "http://picplease.app/s/$id#abc", // not https
            "https://picplease.app/s/$id", // no secret
            "https://picplease.app/s/$id?t=abc", // old query form
            "https://picplease.app/s/not-a-uuid#abc",
            "https://picplease.app/x/$id#abc",
            "https://picplease.app/s/$id#a%20b", // not base64url
            "https://picplease.app/s/$id#" + "a".repeat(201),
            "hello",
        )) {
            assertNull(text, SessionLinkParser.parse(text, host))
        }
    }
}
