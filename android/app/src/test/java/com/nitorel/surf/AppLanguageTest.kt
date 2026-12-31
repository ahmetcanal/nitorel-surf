package com.nitorel.surf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class AppLanguageTest {
    @Test
    fun normalizesSupportedModesAndLocaleTags() {
        assertEquals(AppLanguage.Mode.TR, AppLanguage.normalizeMode("tr"))
        assertEquals(AppLanguage.Mode.TR, AppLanguage.normalizeMode("TR"))
        assertEquals(AppLanguage.Mode.TR, AppLanguage.normalizeMode("tr-TR"))
        assertEquals(AppLanguage.Mode.TR, AppLanguage.normalizeMode("tr_TR"))
        assertEquals(AppLanguage.Mode.EN, AppLanguage.normalizeMode("en"))
        assertEquals(AppLanguage.Mode.EN, AppLanguage.normalizeMode("EN"))
        assertEquals(AppLanguage.Mode.EN, AppLanguage.normalizeMode("en-US"))
        assertEquals(AppLanguage.Mode.EN, AppLanguage.normalizeMode("en_GB"))
        assertEquals(AppLanguage.Mode.SYSTEM, AppLanguage.normalizeMode("system"))
        assertEquals(AppLanguage.Mode.SYSTEM, AppLanguage.normalizeMode("SYSTEM"))
        assertEquals(AppLanguage.Mode.SYSTEM, AppLanguage.normalizeMode(""))
        assertEquals(AppLanguage.Mode.SYSTEM, AppLanguage.normalizeMode("   "))
        assertEquals(AppLanguage.Mode.SYSTEM, AppLanguage.normalizeMode(null))
        assertEquals(AppLanguage.Mode.SYSTEM, AppLanguage.normalizeMode("fr-FR"))
    }

    @Test
    fun mapsModesToLanguageTags() {
        assertEquals("", AppLanguage.languageTagFor(AppLanguage.Mode.SYSTEM))
        assertEquals("tr", AppLanguage.languageTagFor(AppLanguage.Mode.TR))
        assertEquals("en", AppLanguage.languageTagFor(AppLanguage.Mode.EN))
    }

    @Test
    fun promptsOnlyOnFreshInstallBeforeSelection() {
        assertTrue(AppLanguage.shouldPromptOnFirstRun(prompted = false, savedMode = null))
        assertTrue(AppLanguage.shouldPromptOnFirstRun(prompted = false, savedMode = ""))
        assertFalse(AppLanguage.shouldPromptOnFirstRun(prompted = true, savedMode = null))
        assertFalse(AppLanguage.shouldPromptOnFirstRun(prompted = false, savedMode = "tr"))
        assertFalse(AppLanguage.shouldPromptOnFirstRun(prompted = true, savedMode = "en"))
        assertFalse(AppLanguage.shouldPromptOnFirstRun(prompted = true, savedMode = "system"))
    }

    @Test
    fun resolvesEffectiveLanguageCodePreferringAppLocale() {
        assertEquals("en", AppLanguage.resolveLanguageCode("en-US", Locale.forLanguageTag("tr-TR")))
        assertEquals("tr", AppLanguage.resolveLanguageCode("tr_TR", Locale.US))
        assertEquals("tr", AppLanguage.resolveLanguageCode(null, Locale.forLanguageTag("tr-TR")))
        assertEquals("en", AppLanguage.resolveLanguageCode("", Locale.US))
        assertEquals("de", AppLanguage.resolveLanguageCode("  ", Locale.GERMANY))
        assertEquals("en", AppLanguage.resolveLanguageCode(null, Locale.ROOT))
    }

    @Test
    fun highlightsDeviceMatchingLanguageFirst() {
        assertEquals(AppLanguage.Mode.TR, AppLanguage.defaultHighlightFor(Locale.forLanguageTag("tr-TR")))
        assertEquals(AppLanguage.Mode.EN, AppLanguage.defaultHighlightFor(Locale.US))
        assertEquals(AppLanguage.Mode.EN, AppLanguage.defaultHighlightFor(Locale.GERMANY))
    }
}
