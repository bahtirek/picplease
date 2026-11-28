package app.picplease.core

import java.net.SocketTimeoutException
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class ApiClientTest {
    private val transport = FakeTransport()
    private val tokens = MemoryTokenStore().apply {
        save("s1.requester-secret", Role.REQUESTER)
        save("s1.helper-secret", Role.HELPER)
    }
    private val api = ApiClient(AppConfig.make(AppConfig.Environment.RELEASE), tokens, transport)

    private suspend fun expectError(expected: ApiError, block: suspend () -> Unit) {
        try {
            block()
            fail("expected $expected")
        } catch (e: ApiException) {
            assertEquals(expected, e.error)
        }
    }

    @Test fun unauthorized401() = runTest {
        transport.answer(401, """{"code":"UNAUTHORIZED","message":"no"}""")
        expectError(ApiError.UNAUTHORIZED) { api.getStatus("s1", Role.REQUESTER) }
    }

    @Test fun alreadyClaimed409() = runTest {
        transport.answer(409, """{"code":"ALREADY_CLAIMED","message":"taken"}""")
        expectError(ApiError.ALREADY_CLAIMED) { api.claimSession("s1", "secret") }
    }

    @Test fun gone410() = runTest {
        transport.answer(410, """{"code":"SESSION_GONE","message":"gone"}""")
        expectError(ApiError.SESSION_GONE) { api.listPending("s1") }
        transport.answer(410, "")
        expectError(ApiError.SESSION_GONE) { api.listPending("s1") }
    }

    @Test fun uploadLimit429VersusPlain429() = runTest {
        transport.answer(429, """{"code":"UPLOAD_LIMIT_REACHED","message":"full"}""")
        expectError(ApiError.UPLOAD_LIMIT_REACHED) { api.issueUploadUrl("s1") }
        transport.answer(429, "")
        expectError(ApiError.RATE_LIMITED) { api.issueUploadUrl("s1") }
    }

    @Test fun rightRolesTokenAttached() = runTest {
        transport.answer(200, statusJson())
        transport.answer(200, statusJson())
        transport.answer(200, """{"sessionId":"s1","helperToken":"s1.h","limits":{"maxInFlight":5,"maxPhotoBytes":5,"uploadUrlTtlSeconds":600,"downloadUrlTtlSeconds":600}}""")
        api.revokeSession("s1")
        api.resume("s1")
        api.claimSession("s1", "pairing")
        assertEquals("Bearer s1.requester-secret", transport.requests[0].headers["Authorization"])
        assertEquals("https://api.picplease.app/sessions/s1/revoke", transport.requests[0].url)
        assertEquals("Bearer s1.helper-secret", transport.requests[1].headers["Authorization"])
        assertNull(transport.requests[2].headers["Authorization"])
        assertEquals("""{"secret":"pairing"}""", transport.requests[2].body)

        // Stop (slice 10): requester token, and the `stopped` state decodes.
        transport.answer(200, statusJson(state = "stopped"))
        assertEquals(SessionState.STOPPED, api.stopSession("s1").state)
        assertEquals("https://api.picplease.app/sessions/s1/stop", transport.requests[3].url)
        assertEquals("Bearer s1.requester-secret", transport.requests[3].headers["Authorization"])
    }

    @Test fun timeoutBecomesNetworkError() = runTest {
        transport.fail(SocketTimeoutException("slow"))
        expectError(ApiError.NETWORK) { api.getStatus("s1", Role.HELPER) }
    }

    @Test fun unknownResponseFieldsIgnored() = runTest {
        transport.answer(
            200,
            """{"state":"claimed","photos":[{"photoId":"p1","sizeBytes":10,"uploadedAt":"2026-11-21T10:00:00Z","extra":1}],"newField":true}""",
        )
        val list = api.listPending("s1")
        assertEquals("p1", list.photos.single().photoId)
        assertEquals(0, list.uploading)
    }

    @Test fun acknowledgeTreatsSessionGoneAsSuccess() = runTest {
        transport.answer(410, """{"code":"SESSION_GONE","message":"gone"}""")
        api.acknowledge("p1")
        assertEquals("https://api.picplease.app/photos/p1/ack", transport.requests.single().url)
    }

    @Test fun missingTokenFailsWithoutSending() = runTest {
        tokens.clear(Role.HELPER)
        expectError(ApiError.UNAUTHORIZED) { api.confirmUpload("p1") }
        assertTrue(transport.requests.isEmpty())
    }

    @Test fun finishSendsGraceAndDeviceAccepts204() = runTest {
        transport.answer(200, statusJson(state = "claimed"))
        transport.answer(204)
        api.requestFinish("s1", graceSeconds = 30)
        api.registerDevice("s1", DevicePlatform.ANDROID, "push-token")
        assertEquals("""{"graceSeconds":30}""", transport.requests[0].body)
        assertEquals("""{"platform":"android","pushToken":"push-token"}""", transport.requests[1].body)
    }
}
