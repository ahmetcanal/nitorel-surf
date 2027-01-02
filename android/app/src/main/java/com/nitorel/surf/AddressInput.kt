package com.nitorel.surf

import android.content.Context
import android.net.Uri
import android.util.Patterns
import androidx.core.content.edit
import androidx.core.net.toUri
import org.json.JSONArray
import org.json.JSONObject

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

    data class SearchBang(val shortcut: String, val name: String, val template: String)

    val BUILT_IN_BANGS: List<SearchBang> = listOf(
        SearchBang("gh", "GitHub", "https://github.com/search?q=%s"),
        SearchBang("yt", "YouTube", "https://www.youtube.com/results?search_query=%s"),
        SearchBang("mdn", "MDN Web Docs", "https://developer.mozilla.org/en-US/search?q=%s"),
        SearchBang("w", "Wikipedia (TR)", "https://tr.wikipedia.org/w/index.php?search=%s"),
        SearchBang("wen", "Wikipedia (EN)", "https://en.wikipedia.org/w/index.php?search=%s"),
        SearchBang("npm", "npm", "https://www.npmjs.com/search?q=%s"),
        SearchBang("so", "Stack Overflow", "https://stackoverflow.com/search?q=%s"),
        SearchBang("arch", "Arch Wiki", "https://wiki.archlinux.org/index.php?search=%s"),
        SearchBang("r", "Reddit", "https://www.reddit.com/search/?q=%s"),
        SearchBang("x", "X", "https://x.com/search?q=%s"),
        SearchBang("g", "Google", "https://www.google.com/search?q=%s"),
        SearchBang("ddg", "DuckDuckGo", "https://duckduckgo.com/?q=%s"),
        SearchBang("ppx", "Perplexity", "https://www.perplexity.ai/search?q=%s"),
    )

    val CUSTOM_BANG_PRESETS: List<SearchBang> = listOf(
        SearchBang("sx", "SearXNG (LAN)", "http://192.168.1.10:8080/search?q=%s"),
        SearchBang("ek", "Ekşi Sözlük", "https://eksisozluk.com/?q=%s"),
        SearchBang("tr", "Tureng", "https://tureng.com/tr/turkce-ingilizce/%s"),
        SearchBang("doc", "DevDocs", "https://devdocs.io/#q=%s"),
    )

    const val HOME_URL = "https://www.google.com/"
    private const val PREFS_NAME = "nitorel_search_engine"
    private const val KEY_ENGINE = "engine"
    private const val KEY_CUSTOM_NAME = "custom_name"
    private const val KEY_CUSTOM_TEMPLATE = "custom_template"
    private const val KEY_CUSTOM_BANGS = "custom_bangs"
    private val BANG_SHORTCUT_RE = Regex("^[a-z0-9_-]{1,20}$")

    @Volatile
    var activeEngine: SearchEngine = SearchEngine.GOOGLE

    @Volatile
    var customEngineName: String? = null

    @Volatile
    var customEngineTemplate: String? = null

    @Volatile
    var customBangs: List<SearchBang> = emptyList()

    fun isUsingCustomEngine(): Boolean =
        !customEngineTemplate.isNullOrBlank() && isValidCustomTemplate(customEngineTemplate!!)

    fun activeEngineLabel(context: Context? = null): String =
        if (isUsingCustomEngine()) {
            customEngineName?.takeIf { it.isNotBlank() }
                ?: context?.getString(R.string.custom_search_engine_fallback)
                ?: "Custom"
        } else {
            activeEngine.label
        }

    /**
     * Validates a `%s` search template URL.
     * Accepts `https://` for any host, and `http://` for loopback or private LAN hosts
     * (self-hosted SearXNG on localhost / 192.168.x.x / .local).
     */
    fun isValidCustomTemplate(template: String): Boolean {
        val t = template.trim()
        if (!t.contains("%s") || t.length > 512 || t.contains(' ')) return false
        val probe = t.replace("%s", "test")
        val lower = probe.lowercase()
        val isHttps = lower.startsWith("https://")
        val isHttp = lower.startsWith("http://")
        if (!isHttps && !isHttp) return false
        val host = extractHost(probe) ?: return false
        if (host.contains('@')) return false
        return if (isHttps) true else NavigationRules.isLocalHost(host)
    }

    private fun extractHost(url: String): String? {
        val afterScheme = url.substringAfter("://", "")
        if (afterScheme.isEmpty()) return null
        val authority = afterScheme.substringBefore('/').substringBefore('?').substringBefore('#')
        if (authority.isEmpty() || authority.contains('@')) return null
        return if (authority.startsWith('[')) {
            authority.substringAfter('[').substringBefore(']', "").takeIf { it.isNotEmpty() }
        } else {
            authority.substringBefore(':').takeIf { it.isNotEmpty() }
        }
    }

    fun loadSearchEngine(context: Context): SearchEngine {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        activeEngine = SearchEngine.fromId(prefs.getString(KEY_ENGINE, SearchEngine.GOOGLE.id))
        val tpl = prefs.getString(KEY_CUSTOM_TEMPLATE, null)?.takeIf(::isValidCustomTemplate)
        customEngineTemplate = tpl
        customEngineName = if (tpl != null) prefs.getString(KEY_CUSTOM_NAME, null) else null
        customBangs = parseBangsJson(prefs.getString(KEY_CUSTOM_BANGS, null))
        return activeEngine
    }

    fun setSearchEngine(context: Context, engine: SearchEngine) {
        activeEngine = engine
        customEngineTemplate = null
        customEngineName = null
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit {
            putString(KEY_ENGINE, engine.id)
            remove(KEY_CUSTOM_TEMPLATE)
            remove(KEY_CUSTOM_NAME)
        }
    }

    fun setCustomSearchEngine(context: Context, name: String, template: String): Boolean {
        val cleanTemplate = template.trim()
        if (!isValidCustomTemplate(cleanTemplate)) return false
        val cleanName = name.trim().take(32)
        customEngineTemplate = cleanTemplate
        customEngineName = cleanName.ifEmpty { null }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit {
            putString(KEY_CUSTOM_TEMPLATE, cleanTemplate)
            if (cleanName.isNotEmpty()) putString(KEY_CUSTOM_NAME, cleanName) else remove(KEY_CUSTOM_NAME)
        }
        return true
    }

    fun addCustomBang(context: Context, shortcutRaw: String, nameRaw: String, templateRaw: String): Boolean {
        val shortcut = shortcutRaw.trim().lowercase().trimStart('@', '!')
        val template = templateRaw.trim()
        if (!BANG_SHORTCUT_RE.matches(shortcut) || !isValidCustomTemplate(template)) return false
        val name = nameRaw.trim().take(48).ifEmpty { shortcut.uppercase() }
        val next = customBangs.filterNot { it.shortcut == shortcut } + SearchBang(shortcut, name, template)
        saveCustomBangs(context, next.take(40))
        return true
    }

    fun removeCustomBang(context: Context, shortcut: String) {
        val clean = shortcut.trim().lowercase().trimStart('@', '!')
        saveCustomBangs(context, customBangs.filterNot { it.shortcut == clean })
    }

    fun saveCustomBangs(context: Context, list: List<SearchBang>) {
        val valid = list.filter { BANG_SHORTCUT_RE.matches(it.shortcut) && isValidCustomTemplate(it.template) }.take(40)
        customBangs = valid
        val arr = JSONArray()
        valid.forEach { b ->
            arr.put(
                JSONObject()
                    .put("shortcut", b.shortcut)
                    .put("name", b.name)
                    .put("template", b.template),
            )
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit {
            putString(KEY_CUSTOM_BANGS, arr.toString())
        }
    }

    private fun parseBangsJson(raw: String?): List<SearchBang> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val sc = obj.optString("shortcut").trim().lowercase().trimStart('@', '!')
                    val tpl = obj.optString("template").trim()
                    val name = obj.optString("name").trim().take(48).ifEmpty { sc.uppercase() }
                    if (BANG_SHORTCUT_RE.matches(sc) && isValidCustomTemplate(tpl)) {
                        add(SearchBang(sc, name, tpl))
                    }
                }
            }
        }.getOrDefault(emptyList())
    }

    /** Resolves `@gh electron` or `!yt lo-fi` to a target URL, or null if no bang matched. */
    fun resolveBang(rawQuery: String, extraBangs: List<SearchBang> = customBangs): String? {
        val trimmed = rawQuery.trim()
        if (trimmed.length < 3) return null
        if (trimmed[0] != '@' && trimmed[0] != '!') return null
        val ws = trimmed.indexOfFirst { it.isWhitespace() }
        if (ws <= 1) return null
        val key = trimmed.substring(1, ws).lowercase()
        val rest = trimmed.substring(ws + 1).trim()
        if (rest.isEmpty()) return null
        val match = (extraBangs + BUILT_IN_BANGS).firstOrNull { it.shortcut == key } ?: return null
        return match.template.replace("%s", encodeQuery(rest))
    }

    private fun encodeQuery(q: String): String =
        runCatching { Uri.encode(q) }.getOrElse { java.net.URLEncoder.encode(q, "UTF-8").replace("+", "%20") }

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

        resolveBang(text)?.let { return it }

        val lower = text.lowercase()
        if (lower.startsWith("http://") || lower.startsWith("https://")) return text

        val looksLikeHost = !text.contains(' ') &&
            (lower.startsWith("localhost") || Patterns.WEB_URL.matcher(text).matches())
        if (looksLikeHost && !lower.contains("://")) {
            val hostOnly = text.substringBefore('/').substringBefore(':')
            val scheme = if (NavigationRules.isLocalHost(hostOnly)) "http://" else "https://"
            return "$scheme$text"
        }

        return searchUrl(text, engine)
    }

    fun searchUrl(query: String, engine: SearchEngine = activeEngine): String {
        val encoded = encodeQuery(query.trim())
        val custom = customEngineTemplate?.takeIf(::isValidCustomTemplate)
        if (custom != null && engine == activeEngine) {
            return custom.replace("%s", encoded)
        }
        return engine.queryPrefix + encoded
    }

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

    fun loadsInFrame(scheme: String?): Boolean = scheme?.lowercase() in FRAME_SCHEMES

    private val FRAME_SCHEMES = setOf("about", "data", "blob")
}
