package com.nitorel.surf

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AddressInputTest {
    @Test
    fun framesLoadTheirOwnInlineDocuments() {
        listOf("about", "data", "blob", "ABOUT").forEach { assertTrue(it, AddressInput.loadsInFrame(it)) }
    }

    @Test
    fun framesCannotLoadLocalOrExternalSchemes() {
        listOf("javascript", "file", "content", "chrome", "intent", "market", null)
            .forEach { assertFalse("$it", AddressInput.loadsInFrame(it)) }
    }
}
