package com.nitorel.surf

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.core.content.edit
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Checks https://nitorel.surf/version.json for a newer signed Android APK release.
 * Fails closed: network errors or unexpected URLs never nag the user.
 */
class UpdateChecker(context: Context) {

    data class UpdateInfo(
        val available: Boolean,
        val latestVersion: String,
        val latestVersionCode: Int,
        val url: String,
        val notes: String,
        val notesEn: String,
    ) {
        /** Release notes in the app's language; blank if version.json has none for it. */
        fun notesFor(languageCode: String): String = if (languageCode == "tr") notes else notesEn
    }

    private val prefs = context.getSharedPreferences("nitorel_update", Context.MODE_PRIVATE)
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    @Volatile
    var latest: UpdateInfo? = loadCached()
        private set

    /** With [force], [done] gets this check's own answer: null when version.json could not be read. */
    fun check(force: Boolean = false, done: ((UpdateInfo?) -> Unit)? = null) {
        val lastAt = prefs.getLong("checked_at", 0L)
        if (!force && System.currentTimeMillis() - lastAt < CACHE_TTL_MS && latest != null) {
            done?.let { cb -> main.post { cb(latest) } }
            return
        }
        io.execute {
            val info = runCatching { fetchRemote() }.getOrNull()
            if (info != null) {
                latest = info
                saveCached(info)
            }
            done?.let { cb -> main.post { cb(if (force) info else latest) } }
        }
    }

    private fun fetchRemote(): UpdateInfo? {
        val conn = URL(VERSION_URL).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 5_000
            conn.readTimeout = 5_000
            conn.useCaches = false
            conn.instanceFollowRedirects = false
            if (conn.responseCode != 200) return null
            val bytes = conn.inputStream.use { it.readBytes() }
            if (bytes.size > MAX_BYTES) return null
            return parseVersionJson(String(bytes, Charsets.UTF_8), BuildConfig.VERSION_CODE, BuildConfig.VERSION_NAME)
        } finally {
            conn.disconnect()
        }
    }

    private fun loadCached(): UpdateInfo? {
        val version = prefs.getString("version", null) ?: return null
        val url = prefs.getString("url", null)?.takeIf(::isTrustedReleaseUrl) ?: return null
        val code = prefs.getInt("version_code", 0)
        val notes = prefs.getString("notes", "").orEmpty()
        val notesEn = prefs.getString("notes_en", "").orEmpty()
        val available = isUpdateAvailable(code, version, BuildConfig.VERSION_CODE, BuildConfig.VERSION_NAME)
        return UpdateInfo(available, version, code, url, notes, notesEn)
    }

    private fun saveCached(info: UpdateInfo) {
        prefs.edit {
            putLong("checked_at", System.currentTimeMillis())
            putString("version", info.latestVersion)
            putInt("version_code", info.latestVersionCode)
            putString("url", info.url)
            putString("notes", info.notes)
            putString("notes_en", info.notesEn)
        }
    }

    companion object {
        const val VERSION_URL = "https://nitorel.surf/version.json"
        private const val CACHE_TTL_MS = 12 * 60 * 60 * 1000L
        private const val MAX_BYTES = 64 * 1024

        fun parseVersionJson(raw: String, currentCode: Int, currentName: String): UpdateInfo? {
            val root = JSONObject(raw)
            val android = root.optJSONObject("android") ?: return null
            val version = android.optString("version").trim()
            if (version.isEmpty()) return null
            val versionCode = android.optInt("versionCode", 0)
            val url = android.optString("url").trim().ifEmpty { "https://nitorel.surf/android" }
            if (!isTrustedReleaseUrl(url)) return null
            val notes = android.optString("notes").trim()
            val notesEn = android.optString("notes_en").trim()
            val available = isUpdateAvailable(versionCode, version, currentCode, currentName)
            return UpdateInfo(available, version, versionCode, url, notes, notesEn)
        }

        fun isTrustedReleaseUrl(url: String): Boolean =
            url.startsWith("https://github.com/ahmetcanal/nitorel-surf/releases/") ||
                url.startsWith("https://nitorel.surf/")

        fun isUpdateAvailable(remoteCode: Int, remoteName: String, currentCode: Int, currentName: String): Boolean {
            if (remoteCode > 0 && currentCode > 0) return remoteCode > currentCode
            val r = remoteName.split('.').mapNotNull { it.toIntOrNull() }
            val c = currentName.split('.').mapNotNull { it.toIntOrNull() }
            val n = maxOf(r.size, c.size)
            for (i in 0 until n) {
                val rv = r.getOrElse(i) { 0 }
                val cv = c.getOrElse(i) { 0 }
                if (rv != cv) return rv > cv
            }
            return false
        }
    }
}
