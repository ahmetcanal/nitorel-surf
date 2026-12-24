package com.nitorel.surf

import java.text.Normalizer
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/*
 * End-to-end encryption of Surf's cloud state. Same format as desktop's surfStateE2ee.ts; change
 * both together. Plain JVM APIs only, so it is unit-tested against desktop's output.
 */
object SurfStateCrypto {
    const val FORMAT = "nitorel-surf-encrypted"
    const val KDF = "PBKDF2-SHA256"
    val ITERATIONS = 600_000..2_000_000

    fun derive(passphrase: String, salt: String, iterations: Int): ByteArray {
        require(iterations in ITERATIONS)
        val spec = PBEKeySpec(
            Normalizer.normalize(passphrase, Normalizer.Form.NFC).toCharArray(),
            Base64.getDecoder().decode(salt),
            iterations,
            256,
        )
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    /** Answers the plaintext; throws on a wrong key, another account or a changed byte. */
    fun open(data: String, iv: String, key: ByteArray, accountId: String): String =
        String(cipher(Cipher.DECRYPT_MODE, key, Base64.getDecoder().decode(iv), accountId).doFinal(Base64.getDecoder().decode(data)), Charsets.UTF_8)

    /** Answers base64 ciphertext with the tag appended. [iv] must be 12 fresh random bytes. */
    fun seal(plain: String, iv: ByteArray, key: ByteArray, accountId: String): String =
        Base64.getEncoder().encodeToString(cipher(Cipher.ENCRYPT_MODE, key, iv, accountId).doFinal(plain.toByteArray(Charsets.UTF_8)))

    private fun cipher(mode: Int, key: ByteArray, iv: ByteArray, accountId: String) =
        Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
            updateAAD("nitorel-surf-state|1|$accountId".toByteArray(Charsets.UTF_8))
        }
}
