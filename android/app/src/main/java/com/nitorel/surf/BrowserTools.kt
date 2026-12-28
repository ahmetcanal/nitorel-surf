package com.nitorel.surf

import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.net.Uri
import android.print.PrintAttributes
import android.print.PrintManager
import android.text.Editable
import android.text.TextWatcher
import android.text.format.Formatter
import android.view.Gravity
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.Locale

/**
 * Find in page: a bar over the top of the page with the match count, previous, next and close.
 * Matches are highlighted by WebView itself (findAllAsync).
 */
class FindBar(
    private val activity: Activity,
    private val host: FrameLayout,
    private val onShownChanged: (Boolean) -> Unit = {},
) {
    private var web: WebView? = null
    private val count: TextView
    private val field: EditText
    val view: LinearLayout

    val isShowing: Boolean get() = view.parent != null

    init {
        val ctx = activity
        view = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundResource(R.drawable.dock_card)
            setPadding(dp(12), dp(4), dp(6), dp(8))
            elevation = dp(4).toFloat()
            isClickable = true
        }
        field = EditText(ctx).apply {
            hint = ctx.getString(R.string.find_in_page_hint)
            textSize = 16f
            isSingleLine = true
            background = null
            imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            setTextColor(ContextCompat.getColor(ctx, R.color.surf_ink))
            setHintTextColor(ContextCompat.getColor(ctx, R.color.surf_muted))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
                override fun afterTextChanged(s: Editable?) = search(s?.toString().orEmpty())
            })
            setOnEditorActionListener { _, action, event ->
                val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
                if (action == EditorInfo.IME_ACTION_SEARCH || enter) {
                    web?.findNext(true)
                    true
                } else {
                    false
                }
            }
        }
        count = TextView(ctx).apply {
            textSize = 13f
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setTextColor(ContextCompat.getColor(ctx, R.color.surf_muted))
            setPadding(dp(6), 0, dp(4), 0)
        }
        view.addView(field, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        view.addView(count)
        view.addView(button(R.drawable.ic_expand_less, R.string.find_previous) { web?.findNext(false) })
        view.addView(button(R.drawable.ic_expand_more, R.string.find_next) { web?.findNext(true) })
        view.addView(button(R.drawable.ic_close, R.string.action_close) { hide() })
    }

    private fun button(icon: Int, label: Int, onClick: () -> Unit) = ImageButton(activity).apply {
        setImageResource(icon)
        contentDescription = activity.getString(label)
        val outValue = android.util.TypedValue()
        activity.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, outValue, true)
        setBackgroundResource(outValue.resourceId)
        imageTintList = ContextCompat.getColorStateList(activity, R.color.surf_ink)
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(dp(44), dp(44))
    }

    /** Opens the bar for [webView], below [top] pixels (the status bar). */
    fun show(webView: WebView, top: Int) {
        if (web !== webView) {
            web?.clearMatches()
            web?.setFindListener(null)
        }
        web = webView
        webView.setFindListener { active, total, done ->
            if (!done) return@setFindListener
            count.text = when {
                field.text.isNullOrEmpty() -> ""
                total == 0 -> activity.getString(R.string.find_no_matches)
                else -> "${active + 1}/$total"
            }
        }
        if (!isShowing) {
            host.addView(
                view,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP).apply {
                    topMargin = top + dp(8)
                    marginStart = dp(12)
                    marginEnd = dp(12)
                },
            )
            onShownChanged(true)
        }
        field.requestFocus()
        field.selectAll()
        activity.getSystemService(InputMethodManager::class.java)?.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT)
        if (!field.text.isNullOrEmpty()) search(field.text.toString())
    }

    private fun search(text: String) {
        if (text.isEmpty()) {
            web?.clearMatches()
            count.text = ""
        } else {
            web?.findAllAsync(text)
        }
    }

    fun hide() {
        if (!isShowing) return
        activity.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(field.windowToken, 0)
        web?.clearMatches()
        web?.setFindListener(null)
        web = null
        host.removeView(view)
        onShownChanged(false)
    }

    private fun dp(value: Int) = (value * activity.resources.displayMetrics.density).toInt()
}

/** Browser tools behind the ⋮ menu that need no Surf state: desktop site, text size, site data, print, shortcuts. */
object BrowserTools {
    private const val PREFS = "browser_tools"
    private const val KEY_TEXT_ZOOM = "text_zoom"
    val TEXT_ZOOMS = listOf(75, 90, 100, 110, 125, 150, 175, 200)

    /**
     * WebView's own mobile user agent without the embedded `; wv` and `Version/4.0` markers,
     * keeping the phone's real Android release, device model and Chromium version so sign-in
     * and verification providers treat Surf as a mobile browser rather than an in-app WebView.
     */
    fun mobileUserAgent(raw: String): String =
        raw.replace("; wv)", ")")
            .replace(Regex("\\bVersion/\\d+\\.\\d+\\s*"), "")
            .replace(Regex("\\s{2,}"), " ")
            .trim()

    /**
     * The phone's WebView user agent dressed as desktop Chrome on Linux: no "Mobile", no "Android",
     * no "; wv" marker. Sites that sniff the user agent then serve their desktop pages.
     */
    fun desktopUserAgent(mobile: String): String {
        val chrome = Regex("Chrome/([\\d.]+)").find(mobile)?.groupValues?.get(1) ?: "131.0.0.0"
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$chrome Safari/537.36"
    }

    fun setDesktopMode(web: WebView, on: Boolean) {
        val base = WebViewDefaults.userAgent(web)
        web.settings.userAgentString = if (on) desktopUserAgent(base) else mobileUserAgent(base)
        web.settings.useWideViewPort = true
        web.settings.loadWithOverviewMode = true
    }

    fun textZoom(context: Context): Int =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_TEXT_ZOOM, 100)

    fun setTextZoom(context: Context, zoom: Int) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putInt(KEY_TEXT_ZOOM, zoom) }

    /** Google Translate's page proxy: the whole page translated, its links still working. */
    fun translatedUrl(url: String, language: String = Locale.getDefault().language.ifBlank { "tr" }): String =
        Uri.Builder().scheme("https").authority("translate.google.com").path("translate")
            .appendQueryParameter("sl", "auto")
            .appendQueryParameter("tl", language)
            .appendQueryParameter("hl", language)
            .appendQueryParameter("u", url)
            .build().toString()

    /**
     * Forgets what the site of [url] stored: its cookies (for the host and its parent domains) and,
     * from inside the page, localStorage, sessionStorage, IndexedDB and Cache Storage. Then [done].
     */
    fun clearSiteData(web: WebView, url: String, done: () -> Unit) {
        val uri = url.toUri()
        val host = uri.host ?: return done()
        // A private tab keeps its data in its own profile: clear that one, not the normal one.
        val profile = if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.getProfile(web) else null
        val cookies = profile?.cookieManager ?: CookieManager.getInstance()
        val domains = host.split('.').let { parts -> (0 until (parts.size - 1).coerceAtLeast(1)).map { parts.drop(it).joinToString(".") } }
        val names = cookies.getCookie(url).orEmpty().split(';').map { it.substringBefore('=').trim() }.filter { it.isNotEmpty() }
        for (name in names) {
            for (domain in domains) {
                for (scheme in listOf("https", "http")) {
                    val target = "$scheme://$domain/"
                    cookies.setCookie(target, "$name=; Max-Age=0; Path=/")
                    cookies.setCookie(target, "$name=; Max-Age=0; Path=/; Domain=.$domain")
                }
            }
        }
        cookies.flush()
        val origin = "${uri.scheme}://${uri.authority}"
        (profile?.webStorage ?: WebStorage.getInstance()).deleteOrigin(origin)
        web.evaluateJavascript(CLEAR_STORAGE_JS) { done() }
    }

    private const val CLEAR_STORAGE_JS = "(function(){try{localStorage.clear()}catch(e){}" +
        "try{sessionStorage.clear()}catch(e){}" +
        "try{if(indexedDB.databases)indexedDB.databases().then(function(l){l.forEach(function(d){if(d.name)indexedDB.deleteDatabase(d.name)})})}catch(e){}" +
        "try{if(self.caches)caches.keys().then(function(k){k.forEach(function(n){caches.delete(n)})})}catch(e){}" +
        "try{if(navigator.serviceWorker)navigator.serviceWorker.getRegistrations().then(function(r){r.forEach(function(x){x.unregister()})})}catch(e){}" +
        "return true})()"

    /** Hands the page to Android's print service; "Save as PDF" is one of its printers. */
    fun print(activity: Activity, web: WebView, title: String) {
        val name = title.ifBlank { web.url ?: "Nitorel Surf" }
        val manager = activity.getSystemService(PrintManager::class.java) ?: return
        manager.print(name, web.createPrintDocumentAdapter(name), PrintAttributes.Builder().build())
    }

    /**
     * Asks the launcher to pin a shortcut that opens [url] in Surf. False when the launcher
     * can't pin shortcuts.
     */
    fun pinShortcut(activity: Activity, url: String, title: String, icon: Bitmap?): Boolean {
        val manager = activity.getSystemService(ShortcutManager::class.java) ?: return false
        if (!manager.isRequestPinShortcutSupported) return false
        val label = title.ifBlank { url.toUri().host ?: url }.take(40)
        val intent = Intent(Intent.ACTION_VIEW, url.toUri()).setClass(activity, MainActivity::class.java)
        val info = ShortcutInfo.Builder(activity, "page_" + url.hashCode().toUInt().toString(16))
            .setShortLabel(label)
            .setLongLabel(label)
            .setIcon(icon?.let { Icon.createWithBitmap(it) } ?: Icon.createWithResource(activity, R.drawable.sc_new_tab))
            .setIntent(intent)
            .build()
        return runCatching { manager.requestPinShortcut(info, null) }.getOrDefault(false)
    }
}

/** WebView's own user agent, read once from a settings object before Surf changes it. */
object WebViewDefaults {
    @Volatile private var cached: String? = null

    fun userAgent(web: WebView): String =
        cached ?: android.webkit.WebSettings.getDefaultUserAgent(web.context).also { cached = it }
}

/** Surf's downloads, read from Android's DownloadManager (which keeps the files and their state). */
class DownloadsList(private val context: Context) {
    data class Item(val id: Long, val title: String, val status: Int, val size: Long, val done: Long, val mime: String?)

    private val manager = context.getSystemService(DownloadManager::class.java)

    fun recent(limit: Int = 100): List<Item> {
        val items = mutableListOf<Item>()
        runCatching {
            manager.query(DownloadManager.Query()).use { c ->
                val id = c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
                val title = c.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)
                val status = c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)
                val size = c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
                val done = c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                val mime = c.getColumnIndexOrThrow(DownloadManager.COLUMN_MEDIA_TYPE)
                while (c.moveToNext()) {
                    items += Item(c.getLong(id), c.getString(title).orEmpty(), c.getInt(status), c.getLong(size), c.getLong(done), c.getString(mime))
                }
            }
        }
        return items.sortedByDescending { it.id }.take(limit)
    }

    fun describe(item: Item): String = when (item.status) {
        DownloadManager.STATUS_SUCCESSFUL -> Formatter.formatShortFileSize(context, item.size.coerceAtLeast(item.done))
        DownloadManager.STATUS_FAILED -> context.getString(R.string.download_failed)
        DownloadManager.STATUS_PAUSED -> context.getString(R.string.download_paused)
        else -> if (item.size > 0) "${item.done * 100 / item.size}%" else context.getString(R.string.download_running)
    }

    /** Opens a finished download in the app that handles its type. False if none can. */
    fun open(item: Item): Boolean {
        if (item.status != DownloadManager.STATUS_SUCCESSFUL) return false
        val uri = manager.getUriForDownloadedFile(item.id) ?: return false
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, item.mime ?: manager.getMimeTypeForDownloadedFile(item.id))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(view)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }

    fun remove(item: Item) {
        runCatching { manager.remove(item.id) }
    }

    /** Android's own Downloads screen. */
    fun openSystemList(): Boolean = try {
        context.startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }
}

