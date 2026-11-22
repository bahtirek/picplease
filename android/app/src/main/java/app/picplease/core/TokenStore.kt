package app.picplease.core

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Bearer tokens per role. Tokens are secrets: never log them. */
interface TokenStore {
    fun save(token: String, role: Role)
    fun load(role: Role): String?
    fun clear(role: Role)
    fun clearAll()
}

/** The session a stored token belongs to. Tokens are `sessionId.random` (docs/backend/modules/auth.md). */
fun TokenStore.sessionId(role: Role): String? {
    val token = load(role) ?: return null
    val dot = token.indexOf('.')
    return if (dot > 0) token.substring(0, dot) else null
}

/** Encrypts and decrypts stored values. `KeystoreCipher` in the app, a plain fake in tests. */
interface TokenCipher {
    fun encrypt(plain: ByteArray): ByteArray
    fun decrypt(sealed: ByteArray): ByteArray
}

/**
 * Tokens encrypted with an Android Keystore AES key (the key never leaves the device and is not backed up),
 * stored in private SharedPreferences. The app sets `allowBackup="false"`, so nothing is restored to another
 * device. A value that no longer decrypts (key lost) reads as no token.
 */
class KeystoreTokenStore(
    private val prefs: SharedPreferences,
    private val cipher: TokenCipher,
) : TokenStore {
    constructor(context: Context) : this(
        context.getSharedPreferences("tokens", Context.MODE_PRIVATE),
        KeystoreCipher(),
    )

    override fun save(token: String, role: Role) {
        val sealed = Base64.encodeToString(cipher.encrypt(token.toByteArray()), Base64.NO_WRAP)
        check(prefs.edit().putString(role.wireName, sealed).commit()) { "Token not written" }
    }

    override fun load(role: Role): String? {
        val sealed = prefs.getString(role.wireName, null) ?: return null
        return runCatching { String(cipher.decrypt(Base64.decode(sealed, Base64.NO_WRAP))) }.getOrNull()
    }

    override fun clear(role: Role) {
        prefs.edit().remove(role.wireName).commit()
    }

    override fun clearAll() {
        prefs.edit().clear().commit()
    }
}

/** AES-256-GCM with a non-exportable Android Keystore key. Output is IV (12 bytes) then ciphertext. */
class KeystoreCipher(private val alias: String = "app.picplease.tokens") : TokenCipher {
    override fun encrypt(plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        return cipher.iv + cipher.doFinal(plain)
    }

    override fun decrypt(sealed: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV_BYTES))
        return cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
    }

    @Synchronized
    private fun key(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
    }
}
