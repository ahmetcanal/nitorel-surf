package com.nitorel.surf

import android.content.Context
import android.net.Uri
import android.util.Patterns
import androidx.core.content.edit
import androidx.core.net.toUri

/** Turns what the user typed into the address bar into a URL to load. */
object AddressInput {
    enum class SearchEngine(val id: String, val label: String, val queryPrefix: String, val homeUrl: String) {
        GOOGLE("google", "Google", "https://www.google.com/search?q=", "https://www.google.com/"),
        DUCKDUCKGO("duckduckgo", "DuckDuckGo", "https://duckduckgo.com/?q=", "https://duckduckgo.com/"),
        STARTPAGE("startpage", "Startpage", "https://www.startpage.com/do/search?q=", "https://www.startpage.com/"),
        KAGI("kagi", "Kagi", "https://kagi.com/search?q=", "https://kagi.com/");

        companion object {
            fun fromId(id: String?): SearchEngine =
                entries.firstOrNull { it.id.equals(id, ignoreCase = true) } ?: GOOGLE
        }
    }

    const val HOME_URL = "https://www.google.com/"
    private const val PREFS_NAME = "nitorel_search_engine"
    private const val KEY_ENGINE = "engine"

    @Volatile
    var activeEngine: SearchEngine = SearchEngine.GOOGLE

    fun loadSearchEngine(context: Context): SearchEngine {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        activeEngine = SearchEngine.fromId(prefs.getString(KEY_ENGINE, SearchEngine.GOOGLE.id))
        return activeEngine
    }

    fun setSearchEngine(context: Context, engine: SearchEngine) {
        activeEngine = engine
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit {
            putString(KEY_ENGINE, engine.id)
        }
    }

    fun looksLikeWebAddress(raw: String): Boolean {
        val text = raw.trim()
        if (text.isEmpty()) return false
        val lower = text.lowercase()
        if (lower.startsWith("http://") || lower.startsWith("https://")) return true
        return !text.contains(' ') &&
            !lower.contains("://") &&
            (lower.startsWith("localhost") || Patterns.WEB_URL.matcher(text).matches())
    }

    fun toUrl(raw: String, engine: SearchEngine = activeEngine): String {
        val text = raw.trim()
        if (text.isEmpty()) return engine.homeUrl

        val lower = text.lowercase()
        if (lower.startsWith("http://") || lower.startsWith("https://")) return text

        val looksLikeHost = !text.contains(' ') &&
            (lower.startsWith("localhost") || Patterns.WEB_URL.matcher(text).matches())
        if (looksLikeHost && !lower.contains("://")) return "https://$text"

        return searchUrl(text, engine)
    }

    fun searchUrl(query: String, engine: SearchEngine = activeEngine): String =
        engine.queryPrefix + Uri.encode(query.trim())

    /** The first web link inside shared text, if there is one. */
    fun firstWebUrl(text: String): String? {
        val matcher = Patterns.WEB_URL.matcher(text)
        while (matcher.find()) {
            val found = matcher.group()
            val lower = found.lowercase()
            if (lower.startsWith("http://") || lower.startsWith("https://")) return found
        }
        return null
    }

    fun isWebUrl(url: String?): Boolean {
        val scheme = url?.let { it.toUri().scheme?.lowercase() } ?: return false
        return scheme == "http" || scheme == "https"
    }

    /**
     * Schemes a frame inside a page may load itself. Payment (3D Secure) and sign-in frames use
     * them, so they must not be cancelled like a top-level navigation to the same address.
     */
    fun loadsInFrame(scheme: String?): Boolean = scheme?.lowercase() in FRAME_SCHEMES

    private val FRAME_SCHEMES = setOf("about", "data", "blob")
}
