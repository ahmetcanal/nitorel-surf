package com.nitorel.surf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCheckerTest {
    @Test
    fun detectsNewerAndroidVersionByVersionCode() {
        assertTrue(UpdateChecker.isUpdateAvailable(19, "0.1.18", 18, "0.1.17"))
        assertFalse(UpdateChecker.isUpdateAvailable(18, "0.1.17", 18, "0.1.17"))
        assertFalse(UpdateChecker.isUpdateAvailable(17, "0.1.16", 18, "0.1.17"))
    }

    @Test
    fun fallsBackToSemverWhenVersionCodeMissing() {
        assertTrue(UpdateChecker.isUpdateAvailable(0, "0.1.18", 0, "0.1.17"))
        assertFalse(UpdateChecker.isUpdateAvailable(0, "0.1.17", 0, "0.1.17"))
        assertTrue(UpdateChecker.isUpdateAvailable(0, "0.2.0", 0, "0.1.18"))
    }

    @Test
    fun releaseNotesFollowTheAppLanguage() {
        val info = UpdateChecker.UpdateInfo(true, "0.1.23", 24, "https://nitorel.surf/android", "Yeni", "New")
        assertEquals("Yeni", info.notesFor("tr"))
        assertEquals("New", info.notesFor("en"))
        assertEquals("New", info.notesFor("de"))
        assertEquals("", info.copy(notesEn = "").notesFor("en"))
    }

    @Test
    fun rejectsUntrustedReleaseUrls() {
        assertTrue(UpdateChecker.isTrustedReleaseUrl("https://github.com/ahmetcanal/nitorel-surf/releases/download/android-0.1.18/nitorel-surf-android-0.1.18.apk"))
        assertTrue(UpdateChecker.isTrustedReleaseUrl("https://nitorel.surf/android"))
        assertFalse(UpdateChecker.isTrustedReleaseUrl("https://evil.example/apk"))
        assertFalse(UpdateChecker.isTrustedReleaseUrl("http://nitorel.surf/android"))
    }

    @Test
    fun searchEngineFromIdDefaultsToGoogle() {
        assertEquals(AddressInput.SearchEngine.DUCKDUCKGO, AddressInput.SearchEngine.fromId("duckduckgo"))
        assertEquals(AddressInput.SearchEngine.STARTPAGE, AddressInput.SearchEngine.fromId("STARTPAGE"))
        assertEquals(AddressInput.SearchEngine.KAGI, AddressInput.SearchEngine.fromId("kagi"))
        assertEquals(AddressInput.SearchEngine.GOOGLE, AddressInput.SearchEngine.fromId("unknown"))
        assertEquals(AddressInput.SearchEngine.GOOGLE, AddressInput.SearchEngine.fromId(null))
    }

    @Test
    fun validatesCustomSearchEngineTemplates() {
        assertTrue(AddressInput.isValidCustomTemplate("https://searx.example/search?q=%s"))
        assertFalse(AddressInput.isValidCustomTemplate("http://insecure.example/search?q=%s"))
        assertFalse(AddressInput.isValidCustomTemplate("https://missing-placeholder.example/"))
        assertFalse(AddressInput.isValidCustomTemplate("https://has space.example/?q=%s"))
    }
}
