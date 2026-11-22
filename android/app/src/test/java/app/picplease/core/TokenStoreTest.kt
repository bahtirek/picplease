package app.picplease.core

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Robolectric has no Android Keystore, so a reversible fake cipher stands in for `KeystoreCipher`. */
@RunWith(RobolectricTestRunner::class)
class TokenStoreTest {
    private val prefs = ApplicationProvider.getApplicationContext<Context>()
        .getSharedPreferences("tokens-test", Context.MODE_PRIVATE)
    private val cipher = object : TokenCipher {
        override fun encrypt(plain: ByteArray) = plain.reversedArray()
        override fun decrypt(sealed: ByteArray) = sealed.reversedArray()
    }
    private val store = KeystoreTokenStore(prefs, cipher)

    @Test fun saveThenLoad() {
        store.save("s1.secret", Role.REQUESTER)
        assertEquals("s1.secret", store.load(Role.REQUESTER))
        assertEquals("s1", store.sessionId(Role.REQUESTER))
        assertFalse(prefs.all.values.any { it.toString().contains("secret") })
    }

    @Test fun rolesStoredSeparately() {
        store.save("s1.r", Role.REQUESTER)
        store.save("s2.h", Role.HELPER)
        store.clear(Role.REQUESTER)
        assertNull(store.load(Role.REQUESTER))
        assertEquals("s2.h", store.load(Role.HELPER))
    }

    @Test fun clearAll() {
        store.save("s1.r", Role.REQUESTER)
        store.save("s2.h", Role.HELPER)
        store.clearAll()
        assertNull(store.load(Role.REQUESTER))
        assertNull(store.load(Role.HELPER))
    }
}
