package com.nitorel.surf

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.util.Log
import android.view.ActionMode
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.Menu
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.PopupMenu
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isVisible
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import com.nitorel.surf.databinding.ActivityMainBinding
import com.nitorel.surf.databinding.DialogNoteBinding
import com.nitorel.surf.databinding.ItemTabBinding
import com.nitorel.surf.databinding.SheetTabsBinding
import org.json.JSONArray

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var bridge: NitorelBridge
    private lateinit var tabStore: TabStore

    private val tabs = mutableListOf<Tab>()
    private var active: Tab? = null
    private var nextTabId = 1L

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var fullscreenView: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private var tabSheet: BottomSheetDialog? = null

    private val fileChooser =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            fileChooserCallback?.onReceiveValue(
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data),
            )
            fileChooserCallback = null
        }

    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            val tab = active ?: return
            when {
                fullscreenView != null -> exitFullscreen()
                tab.webView.canGoBack() -> tab.webView.goBack()
                openerOf(tab) != null -> closeTab(tab)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        applyInsets()

        bridge = NitorelBridge(this)
        tabStore = TabStore(this)
        bindControls()
        onBackPressedDispatcher.addCallback(this, backCallback)

        restoreTabs()
        if (!handleIntent(intent) && tabs.isEmpty()) openTab(AddressInput.HOME_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        active?.webView?.onResume()
    }

    override fun onPause() {
        active?.webView?.onPause()
        saveTabs()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        tabSheet?.dismiss()
        binding.pageContainer.removeAllViews()
        tabs.forEach { it.webView.destroy() }
        tabs.clear()
        bridge.destroy()
        super.onDestroy()
    }

    /** Adds "Send to Dump" to the menu Android shows over selected page text. */
    override fun onActionModeStarted(mode: ActionMode) {
        super.onActionModeStarted(mode)
        val tab = active ?: return
        if (mode.type != ActionMode.TYPE_FLOATING || !tab.webView.hasFocus()) return
        if (mode.menu.findItem(MENU_DUMP_SELECTION) != null) return
        mode.menu.add(Menu.NONE, MENU_DUMP_SELECTION, Menu.FIRST, R.string.dump_selection)
            .setOnMenuItemClickListener {
                readSelection(tab) { selection ->
                    mode.finish()
                    if (selection.isNotBlank()) {
                        sendToDump(NitorelBridge.selectionNote(selection, tab.title, tab.displayUrl))
                    }
                }
                true
            }
        // The floating toolbar is already laid out by now; redraw it so the new item shows.
        mode.invalidate()
    }

    // region Layout

    private fun applyInsets() {
        WindowInsetsControllerCompat(window, binding.root).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    private fun bindControls() {
        binding.address.setOnEditorActionListener { _, actionId, event ->
            val isEnter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_GO || isEnter) {
                load(AddressInput.toUrl(binding.address.text.toString()))
                true
            } else {
                false
            }
        }
        binding.reload.setOnClickListener {
            val web = active?.webView ?: return@setOnClickListener
            if (web.progress < 100) web.stopLoading() else web.reload()
        }
        binding.back.setOnClickListener { active?.webView?.takeIf { it.canGoBack() }?.goBack() }
        binding.forward.setOnClickListener { active?.webView?.takeIf { it.canGoForward() }?.goForward() }
        binding.home.setOnClickListener { load(AddressInput.HOME_URL) }
        binding.save.setOnClickListener { showSaveMenu() }
        binding.tabs.setOnClickListener { showTabSheet() }
        binding.tabs.setOnLongClickListener {
            openTab(AddressInput.HOME_URL)
            true
        }
    }

    // endregion

    // region Tabs

    private fun restoreTabs() {
        val (saved, activeIndex) = tabStore.load()
        saved.forEach { item ->
            val tab = createTab(openerId = null)
            tab.pendingUrl = item.url
            tab.url = item.url
            tab.title = item.title
            tabs += tab
        }
        tabs.getOrNull(activeIndex)?.let(::showTab) ?: tabs.lastOrNull()?.let(::showTab)
    }

    /** Opens [url] in a new tab and shows it. */
    private fun openTab(url: String?, opener: Tab? = null): Tab {
        val tab = createTab(opener?.id)
        val at = opener?.let { tabs.indexOf(it) + 1 } ?: tabs.size
        tabs.add(at.coerceIn(0, tabs.size), tab)
        url?.let { tab.pendingUrl = it }
        showTab(tab)
        return tab
    }

    private fun showTab(tab: Tab) {
        val previous = active
        if (previous !== tab) {
            previous?.webView?.let {
                it.onPause()
                binding.pageContainer.removeView(it)
            }
            binding.pageContainer.addView(
                tab.webView,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
            )
            tab.webView.onResume()
            active = tab
        }
        tab.pendingUrl?.let { url ->
            tab.pendingUrl = null
            tab.webView.loadUrl(url)
        }
        binding.address.clearFocus()
        tab.webView.requestFocus()
        showAddress(tab.displayUrl)
        setLoading(tab.progress < 100, tab.progress)
        updateNavigation()
        updateTabCount()
        saveTabs()
    }

    private fun closeTab(tab: Tab) {
        val index = tabs.indexOf(tab)
        if (index < 0) return
        val opener = openerOf(tab)
        tabs.removeAt(index)
        tabs.filter { it.openerId == tab.id }.forEach { it.openerId = null }

        if (active === tab) {
            binding.pageContainer.removeView(tab.webView)
            active = null
            val next = opener ?: tabs.getOrNull(index) ?: tabs.getOrNull(index - 1)
            if (next != null) showTab(next) else openTab(AddressInput.HOME_URL)
        }
        tab.webView.stopLoading()
        tab.webView.destroy()
        updateTabCount()
        updateNavigation()
        saveTabs()
    }

    /** Saved on every change, not only on pause, so tabs survive the process being killed. */
    private fun saveTabs() = tabStore.save(tabs, active)

    private fun openerOf(tab: Tab): Tab? = tab.openerId?.let { id -> tabs.firstOrNull { it.id == id } }

    private fun updateTabCount() {
        binding.tabCount.text = if (tabs.size > 99) "99+" else tabs.size.toString()
        binding.tabs.contentDescription = getString(R.string.tabs_title, tabs.size)
    }

    private fun showTabSheet() {
        val sheet = BottomSheetDialog(this)
        val view = SheetTabsBinding.inflate(LayoutInflater.from(sheet.context))
        view.tabsTitle.text = getString(R.string.tabs_title, tabs.size)
        view.newTab.setOnClickListener {
            sheet.dismiss()
            openTab(AddressInput.HOME_URL)
            binding.address.requestFocus()
            showKeyboard()
        }
        for (tab in tabs) {
            val row = ItemTabBinding.inflate(LayoutInflater.from(sheet.context), view.tabList, false)
            row.tabTitle.text = tab.title.ifBlank { getString(R.string.untitled_tab) }
            row.tabUrl.text = tab.displayUrl
            if (tab === active) row.root.setBackgroundResource(R.drawable.tab_row_active)
            row.root.setOnClickListener {
                sheet.dismiss()
                showTab(tab)
            }
            row.tabClose.setOnClickListener {
                // Closing can switch or add tabs, so the list is rebuilt rather than patched.
                sheet.dismiss()
                closeTab(tab)
                showTabSheet()
            }
            view.tabList.addView(row.root)
        }
        sheet.setContentView(view.root)
        sheet.setOnDismissListener { if (tabSheet === sheet) tabSheet = null }
        tabSheet = sheet
        sheet.show()
    }

    // endregion

    // region WebView

    @SuppressLint("SetJavaScriptEnabled")
    private fun createTab(openerId: Long?): Tab {
        val web = WebView(this)
        val tab = Tab(nextTabId++, web, openerId)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            mediaPlaybackRequiresUserGesture = true
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
            // New windows open as tabs, and only from a tap (see onCreateWindow).
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            setGeolocationEnabled(false)
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, false)
        }
        web.webViewClient = PageClient(tab)
        web.webChromeClient = ChromeClient(tab)
        web.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            startDownload(url, userAgent, contentDisposition, mimeType)
        }
        web.setOnCreateContextMenuListener { menu, _, _ ->
            val hit = web.hitTestResult
            if (hit.type != WebView.HitTestResult.SRC_ANCHOR_TYPE) return@setOnCreateContextMenuListener
            val link = hit.extra?.takeIf(AddressInput::isWebUrl) ?: return@setOnCreateContextMenuListener
            menu.setHeaderTitle(link)
            menu.add(R.string.open_in_new_tab).setOnMenuItemClickListener {
                openTab(link, opener = tab)
                true
            }
            menu.add(R.string.save_link_to_marks).setOnMenuItemClickListener {
                askMarksNote(link)
                true
            }
            menu.add(R.string.copy_link).setOnMenuItemClickListener {
                getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(ClipData.newPlainText(link, link))
                true
            }
            menu.add(R.string.share_link).setOnMenuItemClickListener {
                share(link, null)
                true
            }
        }
        return tab
    }

    /** Opens the link, search or shared text an intent carries, in a new tab. False if it carried none. */
    private fun handleIntent(intent: Intent?): Boolean {
        val url = when (intent?.action) {
            Intent.ACTION_VIEW -> intent.dataString?.takeIf(AddressInput::isWebUrl)
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)?.let { text ->
                AddressInput.firstWebUrl(text) ?: text.takeIf { it.isNotBlank() }?.let(AddressInput::searchUrl)
            }
            Intent.ACTION_WEB_SEARCH -> intent.getStringExtra(SearchManager.QUERY)
                ?.takeIf { it.isNotBlank() }
                ?.let(AddressInput::toUrl)
            else -> null
        } ?: return false
        // Handled once: a recreated activity must not open the same link again.
        intent?.action = Intent.ACTION_MAIN
        openTab(url)
        return true
    }

    private fun load(url: String) {
        val tab = active ?: openTab(null)
        hideKeyboard()
        binding.address.clearFocus()
        tab.webView.loadUrl(url)
        tab.webView.requestFocus()
    }

    private fun share(url: String, title: String?) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, url)
            title?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
        }
        startActivity(Intent.createChooser(send, getString(R.string.share_via)))
    }

    private fun startDownload(url: String, userAgent: String, contentDisposition: String?, mimeType: String?) {
        if (!AddressInput.isWebUrl(url)) {
            Toast.makeText(this, R.string.page_error, Toast.LENGTH_SHORT).show()
            return
        }
        val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
        val request = DownloadManager.Request(url.toUri()).apply {
            setMimeType(mimeType)
            addRequestHeader("User-Agent", userAgent)
            CookieManager.getInstance().getCookie(url)?.let { addRequestHeader("Cookie", it) }
            setTitle(fileName)
            setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
        }
        getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(this, getString(R.string.download_started, fileName), Toast.LENGTH_SHORT).show()
    }

    /** Hands a non-web link (mail, phone, app links) to another app, never to the page. */
    private fun openExternally(tab: Tab, uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return true
        if (scheme in BLOCKED_SCHEMES) return true

        val target = if (scheme == "intent") {
            val parsed = try {
                Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME)
            } catch (_: Exception) {
                return true
            }
            // A page may not pick the exact component or a selector: Android resolves the app.
            parsed.component = null
            parsed.selector = null
            parsed.addCategory(Intent.CATEGORY_BROWSABLE)
            parsed
        } else {
            Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
        }

        try {
            startActivity(target)
        } catch (_: ActivityNotFoundException) {
            val fallback = target.getStringExtra("browser_fallback_url")
            if (fallback != null && AddressInput.isWebUrl(fallback)) {
                tab.webView.loadUrl(fallback)
            } else {
                Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
            }
        }
        return true
    }

    private fun updateNavigation() {
        val tab = active
        val canGoBack = tab?.webView?.canGoBack() == true
        val canGoForward = tab?.webView?.canGoForward() == true
        binding.back.isEnabled = canGoBack
        binding.back.alpha = if (canGoBack) 1f else 0.35f
        binding.forward.isEnabled = canGoForward
        binding.forward.alpha = if (canGoForward) 1f else 0.35f
        backCallback.isEnabled = canGoBack || fullscreenView != null || (tab != null && openerOf(tab) != null)
    }

    private fun showAddress(url: String?) {
        if (!binding.address.hasFocus()) binding.address.setText(url.orEmpty())
    }

    private fun setLoading(loading: Boolean, progress: Int) {
        binding.reload.setImageResource(if (loading) R.drawable.ic_close else R.drawable.ic_refresh)
        binding.reload.contentDescription =
            getString(if (loading) R.string.action_stop else R.string.action_reload)
        binding.progress.isVisible = loading
        if (loading) binding.progress.setProgressCompat(progress, true)
    }

    private fun hideKeyboard() {
        getSystemService(InputMethodManager::class.java)
            .hideSoftInputFromWindow(binding.address.windowToken, 0)
    }

    private fun showKeyboard() {
        binding.address.post {
            getSystemService(InputMethodManager::class.java)
                .showSoftInput(binding.address, InputMethodManager.SHOW_IMPLICIT)
        }
    }

    private fun exitFullscreen() {
        val view = fullscreenView ?: return
        (window.decorView as ViewGroup).removeView(view)
        fullscreenView = null
        fullscreenCallback?.onCustomViewHidden()
        fullscreenCallback = null
        WindowInsetsControllerCompat(window, binding.root).show(WindowInsetsCompat.Type.systemBars())
        updateNavigation()
    }

    private inner class PageClient(private val tab: Tab) : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            return if (AddressInput.isWebUrl(uri.toString())) false else openExternally(tab, uri)
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            tab.url = url.orEmpty()
            tab.progress = 0
            if (tab === active) {
                showAddress(url)
                setLoading(true, 0)
                updateNavigation()
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            tab.url = url.orEmpty()
            tab.progress = 100
            view.title?.let { tab.title = it }
            saveTabs()
            if (tab === active) {
                showAddress(url)
                setLoading(false, 100)
                updateNavigation()
            }
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            tab.url = url.orEmpty()
            if (tab === active) {
                showAddress(url)
                updateNavigation()
            }
        }
    }

    private inner class ChromeClient(private val tab: Tab) : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            tab.progress = newProgress
            if (tab === active) setLoading(newProgress < 100, newProgress)
        }

        override fun onReceivedTitle(view: WebView, title: String?) {
            tab.title = title.orEmpty()
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            // Pages may open a tab only from a tap; scripted pop-ups are dropped.
            if (!isUserGesture) return false
            val child = openTab(null, opener = tab)
            val transport = resultMsg.obj as? WebView.WebViewTransport ?: run {
                closeTab(child)
                return false
            }
            transport.webView = child.webView
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView) {
            tabs.firstOrNull { it.webView === window }?.let(::closeTab)
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            // Camera, microphone and protected media stay off until Surf asks the user per site.
            request.deny()
        }

        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams,
        ): Boolean {
            fileChooserCallback?.onReceiveValue(null)
            fileChooserCallback = filePathCallback
            return try {
                fileChooser.launch(fileChooserParams.createIntent())
                true
            } catch (_: ActivityNotFoundException) {
                fileChooserCallback = null
                false
            }
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (fullscreenView != null) {
                callback.onCustomViewHidden()
                return
            }
            fullscreenView = view
            fullscreenCallback = callback
            (window.decorView as ViewGroup).addView(
                view,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
            )
            WindowInsetsControllerCompat(window, binding.root).apply {
                hide(WindowInsetsCompat.Type.systemBars())
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
            updateNavigation()
        }

        override fun onHideCustomView() = exitFullscreen()
    }

    // endregion

    // region Nitorel

    private fun showSaveMenu() {
        val tab = active ?: return
        val url = tab.displayUrl
        if (!AddressInput.isWebUrl(url)) {
            notify(getString(R.string.not_a_web_page))
            return
        }
        PopupMenu(this, binding.save).apply {
            menu.add(Menu.NONE, 1, 1, R.string.save_to_marks)
            menu.add(Menu.NONE, 2, 2, R.string.send_to_dump)
            menu.add(Menu.NONE, 3, 3, R.string.share_link)
            setOnMenuItemClickListener { item ->
                when (item.itemId) {
                    1 -> askMarksNote(url)
                    2 -> readSelection(tab) { selection -> askDumpNote(tab, selection) }
                    3 -> share(url, tab.title)
                }
                true
            }
            show()
        }
    }

    private fun askMarksNote(url: String) {
        val view = DialogNoteBinding.inflate(layoutInflater)
        view.noteLayout.hint = getString(R.string.marks_note_hint)
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.marks_note_title)
            .setMessage(url)
            .setView(view.root)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_save_short) { _, _ ->
                notify(getString(R.string.saving))
                bridge.saveToMarks(url, view.note.text?.toString().orEmpty()) { result ->
                    report(result, saved = R.string.saved_marks)
                }
            }
            .show()
    }

    /** Asks what to send to Dump, starting from the selected text when there is some. */
    private fun askDumpNote(tab: Tab, selection: String) {
        val view = DialogNoteBinding.inflate(layoutInflater)
        view.noteLayout.hint = getString(R.string.dump_note_hint)
        val quote = selection.trim()
        view.note.setText(quote)
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.dump_note_title)
            .setMessage(tab.title.ifBlank { tab.displayUrl })
            .setView(view.root)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_send) { _, _ ->
                val text = view.note.text?.toString().orEmpty()
                if (text.isBlank()) return@setPositiveButton
                val note = if (quote.isNotEmpty() && text.trim() == quote) {
                    NitorelBridge.selectionNote(text, tab.title, tab.displayUrl)
                } else {
                    NitorelBridge.pageNote(text, tab.title, tab.displayUrl)
                }
                sendToDump(note)
            }
            .show()
    }

    private fun sendToDump(note: String) {
        notify(getString(R.string.saving))
        bridge.sendToDump(note) { result -> report(result, saved = R.string.saved_dump) }
    }

    /** The text selected in the tab's page, or "" (never throws). */
    private fun readSelection(tab: Tab, then: (String) -> Unit) {
        tab.webView.evaluateJavascript(
            "(function(){try{return String(window.getSelection()).slice(0,4000)}catch(e){return ''}})()",
        ) { raw ->
            val text = runCatching { JSONArray("[$raw]").optString(0, "") }.getOrDefault("")
            then(if (text == "null") "" else text)
        }
    }

    private fun report(result: NitorelBridge.Result, saved: Int) {
        Log.i(LOG_TAG, "Nitorel capture: $result")
        when (result) {
            NitorelBridge.Result.Saved -> notify(getString(saved))
            NitorelBridge.Result.Duplicate -> notify(getString(R.string.duplicate_marks))
            NitorelBridge.Result.SignedOut -> notify(getString(R.string.signed_out), R.string.sign_in) {
                openTab(NitorelBridge.NITOREL_PROFILE)
            }
            is NitorelBridge.Result.Failed -> notify(getString(R.string.save_failed))
        }
    }

    private fun notify(message: String, action: Int? = null, onAction: (() -> Unit)? = null) {
        val bar = Snackbar.make(binding.root, message, Snackbar.LENGTH_LONG).setAnchorView(binding.toolbar)
        if (action != null && onAction != null) bar.setAction(action) { onAction() }
        bar.show()
    }

    // endregion

    private companion object {
        val BLOCKED_SCHEMES = setOf("javascript", "file", "content", "data", "about", "chrome")
        const val MENU_DUMP_SELECTION = 0x5f01
        const val LOG_TAG = "NitorelSurf"
    }
}
