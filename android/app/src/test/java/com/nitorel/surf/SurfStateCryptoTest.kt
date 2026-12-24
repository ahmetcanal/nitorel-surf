package com.nitorel.surf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.security.GeneralSecurityException

class SurfStateCryptoTest {
    // Written by desktop's surfStateE2ee.ts (salt 16×0x01, iv 12×0x02, account "u1").
    private val data = "7NWBaUSRVbUkKVO/EJpaY0AsEShRIPCU1jZSkcKl4lEXBato/IU91FQ="
    private val iv = "AgICAgICAgICAgIC"
    private val plain = "{\"title\":\"Örnek ığş\"}"
    private val key = SurfStateCrypto.derive("doğru at pil zımba", "AQEBAQEBAQEBAQEBAQEBAQ==", 600_000)

    @Test fun opensWhatDesktopSealed() = assertEquals(plain, SurfStateCrypto.open(data, iv, key, "u1"))

    @Test fun sealsAsDesktopDoes() = assertEquals(data, SurfStateCrypto.seal(plain, ByteArray(12) { 2 }, key, "u1"))

    @Test fun refusesAnotherAccount() {
        assertThrows(GeneralSecurityException::class.java) { SurfStateCrypto.open(data, iv, key, "u2") }
    }
}
