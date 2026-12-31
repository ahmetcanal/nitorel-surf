package com.nitorel.surf

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import androidx.core.content.edit
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Search predictions from the search engine Surf already searches with (Google), for what is
 * typed in the address bar. Only the typed text is sent, without cookies; private tabs never ask.
 */
class SearchSuggest {
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val cache = LruCache<String, List<String>>(64)

    // Main thread only: a newer request makes older answers stale.
    private var generation = 0

    /** Answers on the main thread, only if no newer request was made meanwhile. */
    fun fetch(text: String, done: (List<String>) -> Unit) {
        val query = text.trim()
        val gen = ++generation
        if (!worthAsking(query)) return
        val language = AppLanguage.activeLanguageCode()
        val cacheKey = "$language:${query.lowercase()}"
        cache.get(cacheKey)?.let { return done(it) }
        main.postDelayed({
            if (gen != generation) return@postDelayed
            io.execute {
                val found = runCatching { load(query, language) }.getOrDefault(emptyList())
                main.post {
                    cache.put(cacheKey, found)
                    if (gen == generation) done(found)
                }
            }
        }, DEBOUNCE_MS)
    }

    fun isEnabled(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, true)

    fun setEnabled(context: Context, on: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putBoolean(KEY_ENABLED, on) }
        if (!on) cancel()
    }

    fun cancel() {
        generation++
    }

    private fun worthAsking(query: String) =
        query.isNotEmpty() && query.length <= MAX_QUERY && "://" !in query && !query.startsWith("about:")

    private fun load(query: String, language: String = AppLanguage.activeLanguageCode()): List<String> {
        val url = "$ENDPOINT?client=firefox&ie=utf-8&oe=utf-8&hl=${Uri.encode(language)}&q=${Uri.encode(query)}"
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 3_000
            connection.readTimeout = 3_000
            connection.useCaches = false
            connection.instanceFollowRedirects = false
            if (connection.responseCode != 200) return emptyList()
            val text = connection.inputStream.use { input ->
                val bytes = input.readBytes()
                if (bytes.size > MAX_BYTES) return emptyList()
                String(bytes, Charsets.UTF_8)
            }
            val list = JSONArray(text).optJSONArray(1) ?: return emptyList()
            return (0 until list.length())
                .mapNotNull { list.optString(it).trim().takeIf { s -> s.isNotEmpty() && s.length <= MAX_QUERY } }
                .filterNot { it.equals(query, ignoreCase = true) }
                .distinct()
                .take(MAX_RESULTS)
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        const val PREFS = "search_suggest"
        const val KEY_ENABLED = "enabled"
        const val ENDPOINT = "https://suggestqueries.google.com/complete/search"
        const val DEBOUNCE_MS = 120L
        const val MAX_QUERY = 120
        const val MAX_BYTES = 64 * 1024
        const val MAX_RESULTS = 5
    }
}
