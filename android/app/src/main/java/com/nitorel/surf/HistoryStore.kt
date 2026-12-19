package com.nitorel.surf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.AtomicFile
import android.util.LruCache
import androidx.core.graphics.scale
import androidx.core.net.toUri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors

/** Pages the user visited in normal tabs (never private ones), for address suggestions and the start page. */
class HistoryStore(context: Context) {
    data class Visit(val url: String, var title: String, var lastVisit: Long, var count: Int)

    private val file = AtomicFile(File(context.filesDir, "history.json"))
    private val main = Handler(Looper.getMainLooper())
    private val visits = LinkedHashMap<String, Visit>()
    private val saveLater = Runnable { save() }

    init {
        runCatching {
            val list = JSONArray(String(file.readFully(), Charsets.UTF_8))
            for (i in 0 until list.length()) {
                val o = list.getJSONObject(i)
                val url = o.optString("url")
                if (AddressInput.isWebUrl(url)) {
                    visits[url] = Visit(url, o.optString("title"), o.optLong("at"), o.optInt("n", 1))
                }
            }
        }
    }

    fun record(url: String, title: String) {
        if (!AddressInput.isWebUrl(url)) return
        val visit = visits.getOrPut(url) { Visit(url, title, 0, 0) }
        visit.count += 1
        visit.lastVisit = System.currentTimeMillis()
        if (title.isNotBlank()) visit.title = title
        if (visits.size > MAX) {
            visits.values.sortedBy { it.lastVisit }.take(visits.size - MAX).forEach { visits.remove(it.url) }
        }
        main.removeCallbacks(saveLater)
        main.postDelayed(saveLater, 2_000)
    }

    fun updateTitle(url: String, title: String) {
        if (title.isBlank()) return
        visits[url]?.title = title
    }

    fun recent(limit: Int): List<Visit> = visits.values.sortedByDescending { it.lastVisit }.take(limit)

    /** Visits whose address or title matches every word of [query], best first. */
    fun search(query: String, limit: Int): List<Visit> {
        val words = query.lowercase().split(' ').filter { it.isNotBlank() }
        if (words.isEmpty()) return emptyList()
        val now = System.currentTimeMillis()
        return visits.values
            .filter { v -> words.all { w -> shortUrl(v.url).lowercase().contains(w) || v.title.lowercase().contains(w) } }
            .sortedByDescending { v ->
                val days = (now - v.lastVisit) / 86_400_000.0
                val hostHit = v.url.toUri().host?.removePrefix("www.")?.startsWith(words[0]) == true
                v.count / (1 + days) + if (hostHit) 100 else 0
            }
            .take(limit)
    }

    fun clear() {
        visits.clear()
        save()
    }

    fun save() {
        val list = JSONArray()
        visits.values.forEach { list.put(JSONObject().put("url", it.url).put("title", it.title).put("at", it.lastVisit).put("n", it.count)) }
        val out = file.startWrite()
        try {
            out.write(list.toString().toByteArray(Charsets.UTF_8))
            file.finishWrite(out)
        } catch (_: Exception) {
            file.failWrite(out)
        }
    }

    private companion object {
        const val MAX = 3000
    }
}

/** Site icons by host, from what pages report, kept on disk so lists show them offline too. */
class FaviconCache(context: Context) {
    private val dir = File(context.cacheDir, "favicons").apply { mkdirs() }
    private val memory = LruCache<String, Bitmap>(200)
    private val missing = mutableSetOf<String>()
    private val io = Executors.newSingleThreadExecutor()

    fun put(url: String, icon: Bitmap) {
        val host = hostOf(url) ?: return
        memory.put(host, icon)
        missing.remove(host)
        val copy = icon.scale(64, 64)
        io.execute { runCatching { File(dir, key(host)).outputStream().use { copy.compress(Bitmap.CompressFormat.PNG, 100, it) } } }
    }

    fun get(url: String): Bitmap? {
        val host = hostOf(url) ?: return null
        memory.get(host)?.let { return it }
        if (host in missing) return null
        val file = File(dir, key(host))
        val bitmap = if (file.exists()) BitmapFactory.decodeFile(file.path) else null
        if (bitmap != null) memory.put(host, bitmap) else missing += host
        return bitmap
    }

    private fun hostOf(url: String) = url.toUri().host?.lowercase()?.removePrefix("www.")

    private fun key(host: String): String =
        MessageDigest.getInstance("SHA-256").digest(host.toByteArray()).joinToString("") { "%02x".format(it) }.take(32) + ".png"
}

/**
 * The part of an address worth showing and matching: host and path, without the scheme, "www.",
 * the query or the fragment. Search pages carry long tracking queries that matched any letter.
 */
fun shortUrl(url: String): String {
    val uri = runCatching { url.toUri() }.getOrNull() ?: return url
    val host = uri.host?.removePrefix("www.") ?: return url
    val path = uri.path.orEmpty().trimEnd('/')
    return host + path
}
