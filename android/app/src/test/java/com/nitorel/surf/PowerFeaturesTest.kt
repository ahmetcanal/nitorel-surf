package com.nitorel.surf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PowerFeaturesTest {
    @Test
    fun customSearchTemplateAllowsHttpsAndLocalLanSearxngOnly() {
        assertTrue(AddressInput.isValidCustomTemplate("https://search.example.com/search?q=%s"))
        assertTrue(AddressInput.isValidCustomTemplate("http://localhost:8080/search?q=%s"))
        assertTrue(AddressInput.isValidCustomTemplate("http://127.0.0.1:8888/search?q=%s"))
        assertTrue(AddressInput.isValidCustomTemplate("http://192.168.1.42:8080/search?q=%s"))
        assertTrue(AddressInput.isValidCustomTemplate("http://searx.local/search?q=%s"))

        assertFalse(AddressInput.isValidCustomTemplate("http://example.com/search?q=%s"))
        assertFalse(AddressInput.isValidCustomTemplate("https://example.com/search"))
        assertFalse(AddressInput.isValidCustomTemplate("javascript:alert(%s)"))
    }

    @Test
    fun bangsResolveBuiltInAndCustomLanTargets() {
        assertEquals(
            "https://github.com/search?q=nitorel%20surf",
            AddressInput.resolveBang("@gh nitorel surf"),
        )
        assertEquals(
            "https://developer.mozilla.org/en-US/search?q=grid",
            AddressInput.resolveBang("!mdn grid"),
        )
        val custom = listOf(AddressInput.SearchBang("sx", "SearXNG", "http://192.168.1.10:8080/search?q=%s"))
        assertEquals(
            "http://192.168.1.10:8080/search?q=privacy",
            AddressInput.resolveBang("@sx privacy", custom),
        )
        assertNull(AddressInput.resolveBang("@unknown query"))
    }

    @Test
    fun openAiClientSanitizesUrlsAndRejectsPublicHttp() {
        assertEquals(
            "http://192.168.1.10:11434/v1/chat/completions",
            OpenAiClient.buildChatCompletionsUrl("http://192.168.1.10:11434/v1/"),
        )
        assertEquals(
            "http://localhost:1234/v1/chat/completions",
            OpenAiClient.buildChatCompletionsUrl("http://localhost:1234"),
        )
        assertEquals(
            "https://openrouter.ai/api/v1/chat/completions",
            OpenAiClient.buildChatCompletionsUrl("https://openrouter.ai/api/v1/chat/completions"),
        )
        assertNull(OpenAiClient.sanitizeBaseUrl("http://api.openai.com/v1"))
        assertNull(OpenAiClient.sanitizeBaseUrl("http://user:pass@localhost:11434/v1"))
    }

    @Test
    fun citationFormatterBuildsApaBibtexAndFootnote() {
        val input = CitationFormatter.Input(
            title = "Local-First Software",
            url = "https://www.inkandswitch.com/local-first/",
            quote = "You own your data.",
            lang = "en",
        )
        val apa = CitationFormatter.format(CitationFormatter.Style.APA, input)
        assertTrue(apa.contains("“You own your data.”"))
        assertTrue(apa.contains("Local-First Software"))
        assertTrue(apa.endsWith("https://www.inkandswitch.com/local-first/"))

        val bib = CitationFormatter.format(
            CitationFormatter.Style.BIBTEX,
            input.copy(quote = ""),
        )
        assertTrue(bib.startsWith("@misc{"))
        assertTrue(bib.contains("url = {https://www.inkandswitch.com/local-first/}"))

        val fn = CitationFormatter.format(
            CitationFormatter.Style.FOOTNOTE,
            input.copy(quote = ""),
        )
        assertTrue(fn.contains("[^1]:"))
        assertTrue(fn.contains("[Local-First Software](https://www.inkandswitch.com/local-first/)"))
    }

    @Test
    fun appearancePalettesAndAccentSanitizationWork() {
        assertEquals(7, Appearance.ThemePalette.entries.size)
        assertEquals(Appearance.ThemePalette.NORD, Appearance.ThemePalette.fromId("nord"))
        assertEquals(Appearance.ThemePalette.MIDNIGHT, Appearance.ThemePalette.fromId("MIDNIGHT"))
        assertEquals(Appearance.ThemePalette.PAPER, Appearance.ThemePalette.fromId("invalid"))

        assertEquals("#2563eb", Appearance.sanitizeAccentHex(" #2563EB "))
        assertEquals("", Appearance.sanitizeAccentHex("red"))
        assertEquals("", Appearance.sanitizeAccentHex("#123"))

        assertEquals(8, Appearance.ACCENT_OPTIONS.size)
        assertEquals(0xFF1B1712.toInt(), Appearance.contrastInk(0xFFFBF6EC.toInt()))
        assertEquals(0xFFFFFFFF.toInt(), Appearance.contrastInk(0xFF2563EB.toInt()))
    }
}
