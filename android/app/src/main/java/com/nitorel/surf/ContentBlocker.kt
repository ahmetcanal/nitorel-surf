package com.nitorel.surf

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import androidx.core.content.edit
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/*
 * Blocks ad and tracker requests by host, from the same public filter lists desktop's blocker uses
 * (EasyList, EasyPrivacy, Peter Lowe's list, served from Ghostery's adblocker repository). Android's
 * WebView has no extension or filter engine, so only plain `||host^` network rules are used: cosmetic
 * rules and rules with options are skipped. Pages themselves are never blocked, only what they load
 * from a listed host. Lists refresh weekly; sites can be allowed one by one.
 */
class ContentBlocker(context: Context) {
    private val prefs = context.getSharedPreferences("content_blocker", Context.MODE_PRIVATE)
    private val cache = File(context.filesDir, "blocked-hosts.txt")
    private val io = Executors.newSingleThreadExecutor()

    @Volatile private var hosts: Set<String> = emptySet()

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", true)
        set(value) = prefs.edit { putBoolean("enabled", value) }

    val hostCount: Int get() = hosts.size

    fun start() {
        io.execute {
            hosts = runCatching { cache.readLines().toHashSet() }.getOrDefault(emptySet())
            val age = System.currentTimeMillis() - prefs.getLong("updated", 0)
            if (hosts.isEmpty() || age > REFRESH_MS) refresh()
        }
    }

    private fun refresh() {
        val next = HashSet<String>(80_000)
        var ok = 0
        for (url in LISTS) {
            runCatching {
                val connection = URL(url).openConnection() as HttpURLConnection
                connection.connectTimeout = 15_000
                connection.readTimeout = 30_000
                connection.instanceFollowRedirects = false
                if (connection.responseCode == 200) {
                    connection.inputStream.bufferedReader().useLines { lines -> lines.forEach { parse(it)?.let(next::add) } }
                    ok++
                }
                connection.disconnect()
            }
        }
        if (ok == 0 || next.isEmpty()) return
        val tmp = File(cache.path + ".tmp")
        tmp.writeText(next.joinToString("\n"))
        tmp.renameTo(cache)
        hosts = next
        prefs.edit { putLong("updated", System.currentTimeMillis()) }
    }

    fun isAllowed(pageHost: String?): Boolean = pageHost != null && pageHost.removePrefix("www.") in allowed()

    fun setAllowed(pageHost: String, allow: Boolean) {
        val host = pageHost.removePrefix("www.")
        val next = allowed().toMutableSet().apply { if (allow) add(host) else remove(host) }
        prefs.edit { putStringSet("allowed", next) }
    }

    private fun allowed(): Set<String> = prefs.getStringSet("allowed", emptySet()) ?: emptySet()

    /** An empty answer for a blocked request, or null to let it load. Runs on WebView's IO thread. */
    fun intercept(request: WebResourceRequest, pageHost: String?): WebResourceResponse? {
        if (!enabled || request.isForMainFrame || hosts.isEmpty()) return null
        val url: Uri = request.url
        val host = url.host?.lowercase() ?: return null
        if (pageHost != null && (host == pageHost || isAllowed(pageHost))) return null
        if (!blocked(host)) return null
        return WebResourceResponse("text/plain", "utf-8", 204, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    private fun blocked(host: String): Boolean {
        var h = host
        while (true) {
            if (h in hosts) return true
            val dot = h.indexOf('.')
            if (dot < 0 || h.indexOf('.', dot + 1) < 0) return false
            h = h.substring(dot + 1)
        }
    }

    private companion object {
        const val PREFIX = "https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets"
        val LISTS = listOf(
            "$PREFIX/easylist/easylist.txt",
            "$PREFIX/easylist/easyprivacy.txt",
            "$PREFIX/peter-lowe/serverlist.txt",
        )
        const val REFRESH_MS = 7L * 24 * 60 * 60 * 1000
        private val HOST_RULE = Regex("^\\|\\|([a-z0-9.-]+\\.[a-z]{2,})\\^(\\${'$'}third-party)?$")

        /** `||ads.example.com^` (optionally `$third-party`) -> `ads.example.com`. */
        fun parse(line: String): String? = HOST_RULE.find(line.trim().lowercase())?.groupValues?.get(1)
    }
}
