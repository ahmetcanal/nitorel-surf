package com.nitorel.surf

import android.content.Context
import android.webkit.WebView
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject

/** One open page. Its WebView is created up front, but a restored tab loads only when shown. */
class Tab(
    val id: Long,
    val webView: WebView,
    /** The tab that opened this one (a link with target=_blank); back from here returns to it. */
    var openerId: Long?,
    /** A private tab: its own cookie profile when WebView offers one, no history, never saved. */
    val isPrivate: Boolean = false,
) {
    var title: String = ""
    var url: String = ""
    var progress: Int = 100

    /** A URL to load the first time the tab is shown. */
    var pendingUrl: String? = null

    /** True while the tab shows Surf's start page instead of its WebView. */
    var start: Boolean = false

    /** Page or selection text waiting to be handed to nitorel.surf/sor once it has loaded. */
    var pendingAsk: String? = null

    /** The tab asks for sites' desktop pages (a desktop browser's user agent). */
    var desktop: Boolean = false

    /** The host of the page in this tab, read from WebView's network thread by the content blocker. */
    @Volatile var pageHost: String? = null

    val displayUrl: String get() = webView.url ?: pendingUrl ?: url
}

/** Keeps the open tabs (address, title, which one is active) across app restarts. */
class TabStore(context: Context) {
    data class Saved(val url: String, val title: String)

    private val prefs = context.getSharedPreferences("tabs", Context.MODE_PRIVATE)

    fun save(tabs: List<Tab>, active: Tab?) {
        val list = JSONArray()
        for (tab in tabs) {
            if (tab.isPrivate) continue
            val url = tab.displayUrl.takeIf(AddressInput::isWebUrl) ?: continue
            list.put(JSONObject().put("url", url).put("title", tab.title))
        }
        val activeIndex = tabs.filter { !it.isPrivate && AddressInput.isWebUrl(it.displayUrl) }.indexOf(active)
        prefs.edit {
            putString(KEY, JSONObject().put("active", activeIndex).put("tabs", list).toString())
        }
    }

    /** The saved tabs and the index of the active one; empty when nothing was saved. */
    fun load(): Pair<List<Saved>, Int> {
        val raw = prefs.getString(KEY, null) ?: return emptyList<Saved>() to -1
        return runCatching {
            val json = JSONObject(raw)
            val list = json.getJSONArray("tabs")
            val saved = (0 until list.length()).mapNotNull { i ->
                val item = list.getJSONObject(i)
                val url = item.optString("url")
                if (AddressInput.isWebUrl(url)) Saved(url, item.optString("title")) else null
            }
            saved to json.optInt("active", saved.lastIndex).coerceIn(-1, saved.lastIndex)
        }.getOrDefault(emptyList<Saved>() to -1)
    }

    private companion object {
        const val KEY = "open_tabs"
    }
}
