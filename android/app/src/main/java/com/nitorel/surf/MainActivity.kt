package com.nitorel.surf

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.SearchManager
import android.app.role.RoleManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.ListPopupWindow
import android.webkit.WebResourceResponse
import androidx.core.content.edit
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.materialswitch.MaterialSwitch
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.os.SystemClock
import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.view.animation.PathInterpolator
import androidx.core.view.updateLayoutParams
import android.util.Log
import android.view.ActionMode
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.Menu
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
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
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.net.toUri
import androidx.core.content.ContextCompat
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import com.nitorel.surf.databinding.ActivityMainBinding
import com.nitorel.surf.databinding.DialogNoteBinding
import com.nitorel.surf.databinding.ItemTabBinding
import com.nitorel.surf.databinding.SheetTabsBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var bridge: NitorelBridge
    private lateinit var tabStore: TabStore
    private lateinit var collections: CollectionsController
    private lateinit var collectionStore: CollectionStore
    private lateinit var queue: CaptureQueue
    private lateinit var history: HistoryStore
    private lateinit var favicons: FaviconCache
    private lateinit var notebooks: NotebooksController
    private lateinit var marks: MarksPanel
    private lateinit var blocker: ContentBlocker
    private lateinit var account: NitorelAccount
    private lateinit var sync: SyncEngine
    private lateinit var startPage: StartPage
    private var suggestions: ListPopupWindow? = null
    private var suggestionItems: List<Suggestion> = emptyList()
    private var pendingMarkdown: Pair<String, String>? = null
    private var quotesCache: Pair<Long, List<Pair<String, NitorelBridge.MarksItem>>>? = null

    private enum class SuggestionKind { TAB, COLLECTION, HISTORY, SEARCH }

    private data class Suggestion(
        val title: String,
        val subtitle: String,
        val url: String,
        val kind: SuggestionKind,
        val tab: Tab? = null,
    ) {
        override fun toString() = title
    }

    private val searchSuggest = SearchSuggest()
    private var shownNight = 0

    private val tabs = mutableListOf<Tab>()
    private var active: Tab? = null
    private var nextTabId = 1L

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var fullscreenView: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private var tabSheet: BottomSheetDialog? = null

    /** True while the bars are hidden for reading; scrolling up or a new page brings them back. */
    private var chromeHidden = false
    /** 0 with the bars shown, 1 with them hidden; the slide in between is drawn from this. */
    private var chromeProgress = 0f
    private var chromeAnimator: ValueAnimator? = null
    /** How far the page has been scrolled back up since it last moved down. */
    private var revealTravel = 0
    /** How far the page is pushed down below the open top bar (at the top of a page). */
    private var pageOffset = 0f
    private var pageAnimator: ValueAnimator? = null
    private var touchVelocity: VelocityTracker? = null
    private var touchLastY = 0f
    private var touchDownX = 0f
    private var touchDownY = 0f
    /** 0 undecided, 1 vertical drag, -1 sideways or several fingers. */
    private var touchAxis = 0
    private var touchTaken = 0f
    /** Bottom of the window the bars keep clear of (navigation bar, or the keyboard). */
    private var bottomInset = 0

    private val fileChooser =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            fileChooserCallback?.onReceiveValue(
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data),
            )
            fileChooserCallback = null
        }

    private val saveMarkdown =
        registerForActivityResult(ActivityResultContracts.CreateDocument("text/markdown")) { uri ->
            val (_, text) = pendingMarkdown ?: return@registerForActivityResult
            pendingMarkdown = null
            uri ?: return@registerForActivityResult
            val ok = runCatching { contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) } }.isSuccess
            notify(getString(if (ok) R.string.markdown_saved else R.string.page_error))
        }

    private val requestDefault =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            if (!isDefaultBrowser()) openDefaultAppsSettings()
        }

    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            val tab = active ?: return
            when {
                fullscreenView != null -> exitFullscreen()
                tab.start && tab.webView.url != null -> setStart(tab, false)
                tab.webView.canGoBack() -> tab.webView.goBack()
                openerOf(tab) != null -> closeTab(tab)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        Appearance.apply(this)
        super.onCreate(savedInstanceState)
        shownNight = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
        enableEdgeToEdge()
        // Debug builds can be inspected from chrome://inspect; release builds cannot.
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        Appearance.restore(this)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        applyInsets()

        bridge = NitorelBridge(this)
        queue = CaptureQueue(this, bridge)
        queue.onDelivered = { n -> notify(resources.getQuantityString(R.plurals.queue_delivered, n, n)) }
        tabStore = TabStore(this)
        history = HistoryStore(this)
        favicons = FaviconCache(this)
        blocker = ContentBlocker(this)
        account = NitorelAccount(this)
        collectionStore = CollectionStore(this)
        collections = CollectionsController(
            activity = this,
            store = collectionStore,
            openUrl = { url -> openTab(url) },
            openAll = ::openTabs,
            notify = { message -> notify(message) },
            favicon = favicons::get,
        )
        notebooks = NotebooksController(this, NotebookStore(this), openUrl = { openTab(it) }, notify = { notify(it) })
        sync = SyncEngine(this, account, collectionStore, notebooks.store)
        marks = MarksPanel(this, bridge, favicons::get, openUrl = { openTab(it) }, signIn = ::signInToNitorel, notify = { notify(it) })
        startPage = StartPage(this, history, collectionStore, notebooks.store, favicons::get, startActions)
        binding.pageContainer.addView(startPage.view)
        ViewCompat.requestApplyInsets(binding.root)
        startPage.view.isVisible = false
        bindControls()
        binding.miniHost.setOnClickListener { setChromeHidden(false) }
        ContextCompat.getDrawable(this, R.drawable.ic_lock)?.mutate()?.let { lock ->
            lock.setTint(ContextCompat.getColor(this, R.color.surf_muted))
            lock.setBounds(0, 0, dp(12), dp(12))
            binding.miniHost.setCompoundDrawablesRelative(lock, null, null, null)
        }
        onBackPressedDispatcher.addCallback(this, backCallback)

        // A private profile left behind by a killed process is removed before anything can use it.
        clearPrivateData()
        restoreTabs()
        if (!handleIntent(intent) && tabs.isEmpty()) openTab(null)
        blocker.start()
        queue.start()
        publishShortcuts()
        if (savedInstanceState == null) binding.root.postDelayed({ maybeAskDefault() }, 1_500)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        active?.webView?.onResume()
        sync.run { results -> reportSync(results, quiet = true) }
    }

    /**
     * The activity keeps running through a light/dark switch (uiMode is in configChanges, so tabs
     * stay loaded), so the views are rebuilt in the new colours here. Private tabs would not
     * survive that, so while one is open the switch waits for the next launch.
     */
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        val night = newConfig.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
        if (night == shownNight) return
        if (tabs.any { it.isPrivate }) {
            notify(getString(R.string.appearance_after_private))
            return
        }
        shownNight = night
        recreate()
    }

    override fun onPause() {
        active?.webView?.onPause()
        saveTabs()
        history.save()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        tabSheet?.dismiss()
        collections.dismiss()
        notebooks.dismiss()
        marks.dismiss()
        suggestions?.dismiss()
        queue.stop()
        binding.pageContainer.removeAllViews()
        val hadPrivate = tabs.any { it.isPrivate }
        tabs.forEach { it.webView.destroy() }
        tabs.clear()
        if (hadPrivate) clearPrivateData()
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
        mode.menu.add(Menu.NONE, MENU_QUOTE_SELECTION, Menu.FIRST + 1, R.string.quote_to_marks)
            .setOnMenuItemClickListener {
                readSelection(tab) { selection ->
                    mode.finish()
                    if (selection.isNotBlank()) {
                        notify(getString(R.string.saving))
                        queue.saveQuoteToMarks(tab.displayUrl, tab.title, selection) { report(it, R.string.saved_quote) }
                    }
                }
                true
            }
        mode.menu.add(Menu.NONE, MENU_DAY_SELECTION, Menu.FIRST + 2, R.string.add_to_day)
            .setOnMenuItemClickListener {
                readSelection(tab) { selection ->
                    mode.finish()
                    if (selection.isNotBlank()) sendToDay(NitorelBridge.selectionNote(selection, tab.title, tab.displayUrl))
                }
                true
            }
        mode.menu.add(Menu.NONE, MENU_ASK_SELECTION, Menu.FIRST + 3, R.string.ask_surf)
            .setOnMenuItemClickListener {
                readSelection(tab) { selection ->
                    mode.finish()
                    if (selection.isNotBlank()) askSurf("selection", selection)
                }
                true
            }
        // The floating toolbar is already laid out by now; redraw it so the new item shows.
        mode.invalidate()
    }

    // region Layout

    private fun applyInsets() {
        WindowInsetsControllerCompat(window, binding.root).apply {
            // Dark icons on paper, light ones on the night palette.
            val light = resources.getBoolean(R.bool.light_system_bars)
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
        // The bars are padded by the system bars' stable size, so hiding the status and navigation
        // bars while reading moves nothing: the page simply gets the freed space.
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val stable = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.systemBars())
            val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            // Insets arrive on every frame of the system bars' own animation: only a real change may
            // cause a layout pass, or the bars' slide would stutter.
            val left = maxOf(stable.left, cutout.left)
            val right = maxOf(stable.right, cutout.right)
            if (view.paddingLeft != left || view.paddingRight != right || view.paddingBottom != ime.bottom) {
                view.setPadding(left, 0, right, ime.bottom)
            }
            val top = maxOf(stable.top, cutout.top)
            if (binding.topBar.paddingTop != top) {
                binding.topBar.setPadding(0, top, 0, 0)
                binding.root.post { layoutChrome() }
            }
            bottomInset = if (ime.bottom > 0) 0 else stable.bottom
            val toolbarMargin = bottomInset + dp(TOOLBAR_GAP_DP)
            if ((binding.toolbar.layoutParams as ViewGroup.MarginLayoutParams).bottomMargin != toolbarMargin) {
                binding.toolbar.updateLayoutParams<ViewGroup.MarginLayoutParams> { bottomMargin = toolbarMargin }
                binding.miniHost.updateLayoutParams<ViewGroup.MarginLayoutParams> { bottomMargin = toolbarMargin }
            }
            // The start page scrolls under the floating toolbar; its last row stays reachable.
            if (::startPage.isInitialized) {
                val pad = bottomInset + dp(TOOLBAR_GAP_DP + 72)
                startPage.view.clipToPadding = false
                if (startPage.view.paddingBottom != pad) startPage.view.setPadding(0, 0, 0, pad)
            }
            WindowInsetsCompat.CONSUMED
        }
        // The page starts under the top bar; keep that true when the bar's height changes.
        binding.topBar.addOnLayoutChangeListener { _, _, top, _, bottom, _, oldTop, _, oldBottom ->
            if (bottom - top != oldBottom - oldTop) layoutChrome()
        }
        binding.toolbar.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> drawChrome() }
        binding.miniHost.addOnLayoutChangeListener { _, l, _, r, _, ol, _, or, _ -> if (r - l != or - ol) drawChrome() }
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
        binding.home.setOnClickListener { active?.let { setStart(it, true) } }
        binding.home.setOnLongClickListener {
            openTab(null, isPrivate = true)
            true
        }
        binding.save.setOnClickListener { showSaveMenu() }
        binding.collections.setOnClickListener { collections.show() }
        binding.menu.setOnClickListener { showMoreMenu() }
        binding.tabs.setOnClickListener { showTabSheet() }
        binding.tabs.setOnLongClickListener {
            openTab(null)
            focusAddress()
            true
        }
        binding.address.addTextChangedListener(
            object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
                override fun afterTextChanged(s: Editable?) {
                    if (binding.address.hasFocus()) showSuggestions(s?.toString().orEmpty())
                }
            },
        )
        binding.address.setOnFocusChangeListener { _, focused ->
            val tab = active
            if (focused) {
                setAddressIcon(R.drawable.ic_search)
                val full = if (tab == null || tab.start) "" else searchTerms(tab.displayUrl) ?: tab.displayUrl
                binding.address.setText(full)
                binding.address.selectAll()
            } else {
                searchSuggest.cancel()
                suggestions?.dismiss()
                showAddress(if (tab == null || tab.start) "" else tab.displayUrl)
            }
        }
    }

    // region Address suggestions

    /**
     * Open tabs, collection links and history that match what is typed, then the search engine's
     * predictions for it (never in a private tab).
     */
    private fun showSuggestions(text: String) {
        val query = text.trim().lowercase()
        val tab = active
        if (query.isEmpty() || query == tab?.displayUrl?.lowercase()) {
            searchSuggest.cancel()
            suggestions?.dismiss()
            return
        }
        val words = query.split(' ').filter { it.isNotBlank() }
        val matches = { title: String, url: String -> words.all { title.lowercase().contains(it) || shortUrl(url).lowercase().contains(it) } }
        val found = mutableListOf<Suggestion>()
        tabs.filter { it !== tab && !it.start && matches(it.title, it.displayUrl) }.take(2).forEach {
            found += Suggestion(it.title.ifBlank { shortUrl(it.displayUrl) }, getString(R.string.suggest_tab, shortUrl(it.displayUrl)), it.displayUrl, SuggestionKind.TAB, it)
        }
        if (tab?.isPrivate != true) {
            collectionStore.allItems().filter { matches(it.title, it.url) }.take(2).forEach {
                found += Suggestion(it.title.ifBlank { shortUrl(it.url) }, getString(R.string.suggest_collection, shortUrl(it.url)), it.url, SuggestionKind.COLLECTION)
            }
            history.search(query, 4).forEach { v ->
                found += Suggestion(v.title.ifBlank { shortUrl(v.url) }, shortUrl(v.url), v.url, SuggestionKind.HISTORY)
            }
        }
        val local = found.distinctBy { it.url }.take(5)
        renderSuggestions(local)
        if (tab?.isPrivate == true) return
        searchSuggest.fetch(text) { predictions ->
            if (!binding.address.hasFocus() || binding.address.text.toString() != text) return@fetch
            val searches = predictions.map { Suggestion(it, "", AddressInput.searchUrl(it), SuggestionKind.SEARCH) }
            renderSuggestions(local + searches)
        }
    }

    private fun openSuggestion(pick: Suggestion) {
        suggestions?.dismiss()
        hideKeyboard()
        binding.address.clearFocus()
        if (pick.tab != null) showTab(pick.tab) else load(pick.url)
    }

    private fun renderSuggestions(list: List<Suggestion>) {
        if (list.isEmpty()) {
            suggestions?.dismiss()
            return
        }
        suggestionItems = list
        val popup = suggestions ?: ListPopupWindow(this).also { p ->
            p.anchorView = binding.topBar
            p.isModal = false
            p.inputMethodMode = ListPopupWindow.INPUT_METHOD_NEEDED
            p.setBackgroundDrawable(ContextCompat.getDrawable(this, R.drawable.popup_background))
            p.setOnItemClickListener { _: AdapterView<*>, _, position, _ ->
                suggestionItems.getOrNull(position)?.let(::openSuggestion)
            }
            suggestions = p
        }
        popup.setAdapter(
            object : ArrayAdapter<Suggestion>(this, R.layout.item_suggestion, R.id.suggestion_title, list) {
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val view = super.getView(position, convertView, parent)
                    val item = list[position]
                    // The row handles its own tap: the ↖ button inside it would otherwise keep the
                    // list from seeing row taps.
                    view.setOnClickListener { openSuggestion(item) }
                    val icon = view.findViewById<ImageView>(R.id.suggestion_icon)
                    val bitmap = if (item.kind == SuggestionKind.SEARCH) null else favicons.get(item.url)
                    if (bitmap != null) {
                        icon.imageTintList = null
                        icon.setImageBitmap(bitmap)
                    } else {
                        icon.imageTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.surf_muted))
                        icon.setImageResource(
                            when (item.kind) {
                                SuggestionKind.SEARCH -> R.drawable.ic_search
                                SuggestionKind.TAB -> R.drawable.ic_tab
                                SuggestionKind.COLLECTION -> R.drawable.ic_folder
                                SuggestionKind.HISTORY -> R.drawable.ic_history
                            },
                        )
                    }
                    view.findViewById<TextView>(R.id.suggestion_url).apply {
                        this.text = item.subtitle
                        isVisible = item.subtitle.isNotEmpty()
                    }
                    view.findViewById<ImageButton>(R.id.suggestion_fill).apply {
                        isVisible = item.kind == SuggestionKind.SEARCH
                        setOnClickListener {
                            binding.address.setText(item.title)
                            binding.address.setSelection(binding.address.text.length)
                        }
                    }
                    return view
                }
            },
        )
        if (!popup.isShowing) popup.show()
    }

    // endregion

    // endregion

    // region Tabs

    private fun restoreTabs() {
        val (saved, activeIndex) = tabStore.load()
        saved.forEach { item ->
            val tab = createTab(openerId = null, isPrivate = false)
            tab.pendingUrl = item.url
            tab.url = item.url
            tab.title = item.title
            tabs += tab
        }
        tabs.getOrNull(activeIndex)?.let(::showTab) ?: tabs.lastOrNull()?.let(::showTab)
    }

    /** Opens [url] in a new tab and shows it; with no url the tab shows the start page. */
    private fun openTab(url: String?, opener: Tab? = null, isPrivate: Boolean = opener?.isPrivate == true, child: Boolean = false): Tab {
        val tab = createTab(opener?.id, isPrivate)
        val at = opener?.let { tabs.indexOf(it) + 1 } ?: tabs.size
        tabs.add(at.coerceIn(0, tabs.size), tab)
        if (url != null) tab.pendingUrl = url else if (!child) tab.start = true
        showTab(tab)
        return tab
    }

    /** Opens several links as tabs; only the last is shown and loads now, the rest load when opened. */
    private fun openTabs(urls: List<String>) {
        if (urls.isEmpty()) return
        for (url in urls.dropLast(1)) {
            val tab = createTab(openerId = null, isPrivate = false)
            tab.pendingUrl = url
            tab.url = url
            tabs += tab
        }
        openTab(urls.last())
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
        setChromeHidden(false)
        showStart(tab)
        binding.privateBadge.isVisible = tab.isPrivate
        binding.address.setBackgroundResource(if (tab.isPrivate) R.drawable.address_field_private else R.drawable.address_field)
        showAddress(if (tab.start) "" else tab.displayUrl)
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
            if (next != null) showTab(next) else openTab(null)
        }
        tab.webView.stopLoading()
        if (tab.isPrivate) tab.webView.clearCache(true)
        tab.webView.destroy()
        if (tab.isPrivate && tabs.none { it.isPrivate }) clearPrivateData()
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
            openTab(null)
            focusAddress()
        }
        view.newTab.setOnLongClickListener {
            sheet.dismiss()
            openTab(null, isPrivate = true)
            true
        }
        for (tab in tabs) {
            val row = ItemTabBinding.inflate(LayoutInflater.from(sheet.context), view.tabList, false)
            val title = tab.title.ifBlank { getString(if (tab.start) R.string.research_desk else R.string.untitled_tab) }
            row.tabTitle.text = if (tab.isPrivate) getString(R.string.private_title_prefix, title) else title
            row.tabUrl.text = if (tab.start) "" else tab.displayUrl
            if (!tab.isPrivate) favicons.get(tab.displayUrl)?.let {
                row.tabIcon.setImageBitmap(it)
                row.tabIcon.isVisible = true
            }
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

    // RequiresFeature: MULTI_PROFILE is checked in privateProfileSupported().
    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private fun createTab(openerId: Long?, isPrivate: Boolean): Tab {
        val web = WebView(this)
        Appearance.restore(this)
        // A private tab gets its own cookie and storage profile, deleted when the last one closes.
        if (isPrivate && privateProfileSupported()) {
            ProfileStore.getInstance().getOrCreateProfile(PRIVATE_PROFILE)
            WebViewCompat.setProfile(web, PRIVATE_PROFILE)
        }
        val tab = Tab(nextTabId++, web, openerId, isPrivate)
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
            if (isPrivate) cacheMode = WebSettings.LOAD_NO_CACHE
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, false)
        }
        if (isPrivate && !privateProfileSupported()) {
            notify(getString(R.string.private_shared_cookies))
        }
        web.webViewClient = PageClient(tab)
        web.webChromeClient = ChromeClient(tab)
        web.setOnScrollChangeListener { _, _, y, _, oldY -> onPageScrolled(tab, y, oldY) }
        web.setOnTouchListener { _, event ->
            onPageTouch(tab, event)
            false
        }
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
            menu.add(R.string.open_in_private_tab).setOnMenuItemClickListener {
                openTab(link, isPrivate = true)
                true
            }
            menu.add(R.string.save_link_to_marks).setOnMenuItemClickListener {
                askMarksNote(link)
                true
            }
            menu.add(R.string.add_to_collection).setOnMenuItemClickListener {
                collections.pickAndAdd(link, link)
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
        if (intent?.action == OAuthCallbackActivity.ACTION) {
            val callback = intent.data
            intent.action = Intent.ACTION_MAIN
            intent.data = null
            if (callback != null) account.complete(callback, ::onSignedIn)
            return tabs.isNotEmpty()
        }
        when (intent?.action) {
            ACTION_NEW_TAB, ACTION_PRIVATE_TAB, ACTION_COLLECTIONS, ACTION_DUMP_NOTE -> {
                val action = intent.action
                intent.action = Intent.ACTION_MAIN
                when (action) {
                    ACTION_NEW_TAB -> { openTab(null); focusAddress() }
                    ACTION_PRIVATE_TAB -> { openTab(null, isPrivate = true); focusAddress() }
                    ACTION_COLLECTIONS -> { if (tabs.isEmpty()) openTab(null); collections.show() }
                    ACTION_DUMP_NOTE -> { if (tabs.isEmpty()) openTab(null); askFreeNote(toDay = false) }
                }
                return true
            }
        }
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
        setStart(tab, false)
        suggestions?.dismiss()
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
        binding.forward.isEnabled = canGoForward
        drawChrome()
        backCallback.isEnabled = canGoBack || fullscreenView != null || (tab != null && openerOf(tab) != null) ||
            (tab?.start == true && tab.webView.url != null)
    }

    /**
     * Away from the keyboard the bar shows the site (or the search words) beside a lock or globe;
     * editing shows the full address.
     */
    private fun showAddress(url: String?) {
        if (binding.address.hasFocus()) return
        val value = url.orEmpty()
        binding.address.setText(searchTerms(value) ?: value.toUri().host?.removePrefix("www.") ?: value)
        binding.miniHost.text = searchTerms(value) ?: value.toUri().host?.removePrefix("www.") ?: getString(R.string.address_hint)
        setAddressIcon(
            when {
                value.isEmpty() || searchTerms(value) != null -> R.drawable.ic_search
                value.startsWith("https://") -> R.drawable.ic_lock
                else -> R.drawable.ic_globe
            },
        )
    }

    private fun setAddressIcon(icon: Int) {
        val drawable = ContextCompat.getDrawable(this, icon)?.mutate()?.apply {
            val size = dp(18)
            setBounds(0, 0, size, size)
        }
        binding.address.setCompoundDrawablesRelative(drawable, null, null, null)
    }

    /** The words of a search on Surf's search engine, shown instead of its long address. */
    private fun searchTerms(url: String): String? {
        val uri = runCatching { url.toUri() }.getOrNull() ?: return null
        val host = uri.host ?: return null
        if (!host.matches(Regex("(www\\.)?google\\.[a-z.]+")) || uri.path != "/search") return null
        return runCatching { uri.getQueryParameter("q") }.getOrNull()?.takeIf { it.isNotBlank() }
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
        setChromeHidden(false, animate = false)
        updateNavigation()
    }

    /**
     * The bars fold with the finger, like Safari on iPhone: scrolling down slides the top bar away
     * (a glass strip stays behind the status bar) and shrinks the toolbar into a small pill with
     * the site's name, exactly as far as the page moves. A small scroll back up does nothing; a
     * quick flick down, a long scroll back up, the top of the page or a tap on the pill unfolds
     * them. When the finger and fling rest, a half-folded bar settles to the nearer end.
     */
    private fun onPageScrolled(tab: Tab, y: Int, oldY: Int) {
        if (tab !== active || fullscreenView != null) return
        val dy = y - oldY
        if (dy == 0) return
        if (y <= 0 && oldY > 0) {
            // Back at the top of the page: open up, with the page's head below the bar again.
            setChromeHidden(false)
            return
        }
        foldBy(dy)
    }

    /** Folds the bars by a scroll of [dy] (positive: the page moved up). */
    private fun foldBy(dy: Int) {
        if (binding.address.hasFocus() || dy == 0) return
        chromeAnimator?.cancel()
        chromeAnimator = null
        val fold = dp(FOLD_DISTANCE_DP).toFloat()
        var p = chromeProgress
        if (dy > 0) {
            revealTravel = 0
            p += dy / fold
        } else {
            revealTravel -= dy
            if (revealTravel > dp(REVEAL_DISTANCE_DP)) p += dy / fold
        }
        // While the page's head is below the bar, the bar is as open as the head is uncovered.
        val gap = foldGap()
        if (gap > 0 && pageOffset > 0f) p = minOf(p, 1f - pageOffset / gap)
        setChromeProgress(p.coerceIn(0f, 1f))
        binding.root.removeCallbacks(settleChrome)
        binding.root.postDelayed(settleChrome, SETTLE_DELAY_MS)
    }

    /**
     * At the top of a page the first part of a scroll moves the page itself out from under the
     * bar, 1:1 with the finger, before the page starts scrolling; the touch is shifted by what
     * was taken so the page sees only the rest. Also measures the flick that unfolds the bars.
     */
    private fun onPageTouch(tab: Tab, e: MotionEvent) {
        if (tab !== active || fullscreenView != null) return
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touchLastY = e.rawY
                touchDownX = e.rawX
                touchDownY = e.rawY
                touchAxis = 0
                touchTaken = 0f
                pageAnimator?.cancel()
                touchVelocity?.recycle()
                touchVelocity = VelocityTracker.obtain()
                trackVelocity(e)
            }
            MotionEvent.ACTION_POINTER_DOWN -> touchAxis = -1
            MotionEvent.ACTION_MOVE -> {
                trackVelocity(e)
                val slop = ViewConfiguration.get(this).scaledTouchSlop
                if (touchAxis == 0) {
                    val ax = kotlin.math.abs(e.rawX - touchDownX)
                    val ay = kotlin.math.abs(e.rawY - touchDownY)
                    if (ax > slop || ay > slop) touchAxis = if (ay > ax) 1 else -1
                }
                val d = e.rawY - touchLastY
                touchLastY = e.rawY
                if (touchAxis != 1 || e.pointerCount > 1) return
                val gap = foldGap().toFloat()
                val take = when {
                    d < 0 && pageOffset > 0f -> maxOf(d, -pageOffset)
                    d > 0 && tab.webView.scrollY <= 0 && pageOffset < gap -> minOf(d, gap - pageOffset)
                    else -> 0f
                }
                if (take == 0f) return
                setPageOffset(pageOffset + take)
                e.offsetLocation(0f, -take)
                touchTaken += kotlin.math.abs(take)
                foldBy(-take.toInt())
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                trackVelocity(e)
                val tracker = touchVelocity
                touchVelocity = null
                tracker?.computeCurrentVelocity(1000)
                val vy = (tracker?.yVelocity ?: 0f) / resources.displayMetrics.density
                tracker?.recycle()
                // A drag the page never saw must not end in a tap on whatever is under the finger.
                if (e.actionMasked == MotionEvent.ACTION_UP && touchTaken > ViewConfiguration.get(this).scaledTouchSlop) {
                    e.action = MotionEvent.ACTION_CANCEL
                }
                val gap = foldGap().toFloat()
                if (pageOffset > 0f && pageOffset < gap) {
                    val open = tab.webView.scrollY <= 0 && (vy > 0f || pageOffset > gap / 2)
                    animatePageOffset(if (open) gap else 0f)
                }
                if (touchAxis == 1 && vy > REVEAL_VELOCITY_DP) setChromeHidden(false)
            }
        }
    }

    private fun trackVelocity(e: MotionEvent) {
        val tracker = touchVelocity ?: return
        // Raw coordinates: the page itself moves under the finger while it is taken.
        val copy = MotionEvent.obtain(e)
        copy.setLocation(e.rawX, e.rawY)
        tracker.addMovement(copy)
        copy.recycle()
    }

    /** After the finger and any fling rest, a half-folded bar finishes the way it was going. */
    private val settleChrome = Runnable {
        val p = chromeProgress
        if (p <= 0f || p >= 1f || chromeAnimator != null) return@Runnable
        setChromeHidden(pageOffset <= 0f && p >= 0.5f)
    }

    /** How far the top bar slides: everything above the status bar's strip. */
    private fun foldGap() = (binding.topBar.height - binding.topBar.paddingTop).coerceAtLeast(0)

    /**
     * The page sits under the status bar's strip and never changes size. [pageOffset] pushes it
     * down below the open top bar at the top of a page; lower down the open bars float over it.
     */
    private fun setPageOffset(value: Float) {
        pageOffset = value.coerceIn(0f, foldGap().toFloat())
        binding.pageContainer.translationY = pageOffset
    }

    private fun animatePageOffset(target: Float) {
        pageAnimator?.cancel()
        pageAnimator = ValueAnimator.ofFloat(pageOffset, target).apply {
            duration = CHROME_SHOW_MS.toLong()
            interpolator = EMPHASIZED_DECELERATE
            addUpdateListener { setPageOffset(it.animatedValue as Float) }
            start()
        }
    }

    /** Puts a page that has just appeared below the open bar if it is at its top. */
    private fun placePage(scrollY: Int) {
        pageAnimator?.cancel()
        setPageOffset(if (scrollY <= 0) foldGap().toFloat() else 0f)
    }

    /** Folds the bars (hidden = true) or unfolds them, with Material motion. */
    private fun setChromeHidden(hidden: Boolean, animate: Boolean = true) {
        if (hidden && binding.address.hasFocus()) return
        binding.root.removeCallbacks(settleChrome)
        revealTravel = 0
        val target = if (hidden) 1f else 0f
        if (!hidden && active?.let { it.start || it.webView.scrollY <= 0 } != false) {
            if (animate) animatePageOffset(foldGap().toFloat()) else placePage(0)
        }
        chromeAnimator?.cancel()
        chromeAnimator = null
        if (!animate || chromeProgress == target) {
            setChromeProgress(target)
            return
        }
        val distance = kotlin.math.abs(target - chromeProgress)
        chromeAnimator = ValueAnimator.ofFloat(chromeProgress, target).apply {
            duration = ((if (hidden) CHROME_HIDE_MS else CHROME_SHOW_MS) * distance).toLong().coerceAtLeast(1)
            interpolator = EMPHASIZED_DECELERATE
            addUpdateListener { setChromeProgress(it.animatedValue as Float) }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (chromeAnimator === animation) chromeAnimator = null
                }
            })
            start()
        }
    }

    private fun setChromeProgress(p: Float) {
        chromeProgress = p
        chromeHidden = p >= 0.5f
        drawChrome()
    }

    /**
     * Draws the bars for [chromeProgress]: 0 open, 1 folded. The top bar slides up behind the
     * status bar's strip; the toolbar shrinks towards the pill, its buttons fading first, and the
     * pill grows out of it.
     */
    private fun drawChrome() {
        val p = chromeProgress
        binding.topBar.translationY = -foldGap() * p
        binding.addressRow.alpha = (1f - p * 1.4f).coerceIn(0f, 1f)
        binding.addressRow.isInvisible = p >= 1f

        val bar = binding.toolbar
        val pill = binding.miniHost
        val barW = bar.width.toFloat().coerceAtLeast(1f)
        val barH = bar.height.toFloat().coerceAtLeast(1f)
        val pillW = pill.width.toFloat().coerceAtLeast(1f)
        val pillH = pill.height.toFloat().coerceAtLeast(1f)
        bar.pivotX = barW / 2f
        bar.pivotY = barH
        bar.scaleX = lerp(1f, pillW / barW, p)
        bar.scaleY = lerp(1f, pillH / barH, p)
        bar.alpha = 1f - smooth(0.55f, 0.95f, p)
        val buttons = (1f - p * 2.2f).coerceIn(0f, 1f)
        for (i in 0 until bar.childCount) bar.getChildAt(i).let { it.alpha = buttons * (if (it.isEnabled) 1f else 0.35f) }
        bar.isInvisible = p >= 1f
        pill.pivotX = pillW / 2f
        pill.pivotY = pillH
        pill.scaleX = lerp(barW / pillW, 1f, p)
        pill.scaleY = lerp(barH / pillH, 1f, p)
        pill.alpha = smooth(0.45f, 0.9f, p)
        pill.isInvisible = p <= 0.4f
        pill.isClickable = p >= 0.5f
    }

    private fun lerp(a: Float, b: Float, t: Float) = a + (b - a) * t

    private fun smooth(from: Float, to: Float, t: Float): Float {
        val x = ((t - from) / (to - from)).coerceIn(0f, 1f)
        return x * x * (3f - 2f * x)
    }

    /** Keeps the page under the status bar's strip when the bar's height or the status bar changes. */
    private fun layoutChrome() {
        val top = binding.topBar.paddingTop
        val params = binding.pageContainer.layoutParams as ViewGroup.MarginLayoutParams
        if (params.topMargin != top || params.bottomMargin != 0) {
            binding.pageContainer.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = top
                bottomMargin = 0
            }
        }
        val tab = active
        placePage(if (tab == null || tab.start) 0 else tab.webView.scrollY)
        drawChrome()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private inner class PageClient(private val tab: Tab) : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            return if (AddressInput.isWebUrl(uri.toString())) false else openExternally(tab, uri)
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            blocker.intercept(request, tab.pageHost)

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            tab.url = url.orEmpty()
            tab.pageHost = url?.toUri()?.host?.lowercase()
            tab.progress = 0
            if (tab.start) setStart(tab, false)
            if (tab === active) {
                setChromeHidden(false)
                showAddress(url)
                setLoading(true, 0)
                updateNavigation()
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            tab.url = url.orEmpty()
            tab.progress = 100
            view.title?.let { tab.title = it }
            if (!tab.isPrivate) history.updateTitle(tab.url, tab.title)
            saveTabs()
            tab.pendingAsk?.takeIf { url == PageTools.ASK_URL }?.let { stageAsk(tab, it, attempt = 0) }
            if (tab === active) {
                // A new page starts at its top: give it back the room under the open bar.
                if (!tab.start) placePage(view.scrollY)
                showAddress(url)
                setLoading(false, 100)
                updateNavigation()
            }
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            tab.url = url.orEmpty()
            tab.pageHost = url?.toUri()?.host?.lowercase()
            if (!tab.isPrivate && !isReload) history.record(tab.url, view.title.orEmpty())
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
            if (!tab.isPrivate) history.updateTitle(tab.url, tab.title)
        }

        override fun onReceivedIcon(view: WebView, icon: Bitmap?) {
            if (!tab.isPrivate && icon != null) favicons.put(tab.url, icon)
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            // Pages may open a tab only from a tap; scripted pop-ups are dropped.
            if (!isUserGesture) return false
            val child = openTab(null, opener = tab, child = true)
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
        if (tab.start || !AddressInput.isWebUrl(url)) {
            askFreeNote(toDay = false)
            return
        }
        val sheet = Sheet(this)
        sheet.title(tab.title.ifBlank { getString(R.string.save_sheet_title) })
        sheet.subtitle(shortUrl(url))
        sheet.tiles(
            Sheet.Tile(R.drawable.ic_bookmark, getString(R.string.marks)) { askMarksNote(url) },
            Sheet.Tile(R.drawable.ic_inbox, getString(R.string.tile_dump)) { readSelection(tab) { selection -> askDumpNote(tab, selection) } },
            Sheet.Tile(R.drawable.ic_today, getString(R.string.tile_day)) { readSelection(tab) { selection -> askDayNote(tab, selection) } },
        )
        sheet.action(R.drawable.ic_folder, getString(R.string.add_to_collection)) { collections.pickAndAdd(url, tab.title) }
        sheet.action(R.drawable.ic_book, getString(R.string.save_to_notebook)) {
            notebooks.pickNotebook(R.string.save_to_notebook) { nb -> clipPage(tab) { clip -> saveClipToNotebook(clip, nb) } }
        }
        sheet.action(R.drawable.ic_share, getString(R.string.share_link)) { share(url, tab.title) }
        sheet.show()
    }

    /** Everything else Surf can do with the page and the app, behind the ⋮ button. */
    private fun showMoreMenu() {
        val tab = active
        val onPage = tab != null && !tab.start && AddressInput.isWebUrl(tab.displayUrl)
        val sheet = Sheet(this)
        sheet.title(getString(R.string.app_name))
        if (onPage && tab != null) {
            sheet.subtitle(shortUrl(tab.displayUrl))
            sheet.tiles(
                Sheet.Tile(R.drawable.ic_private, getString(R.string.tile_private)) { openTab(null, isPrivate = true); focusAddress() },
                Sheet.Tile(R.drawable.ic_article, getString(R.string.tile_reader)) { openReader(tab) },
                Sheet.Tile(R.drawable.ic_sparkle, getString(R.string.ask_surf)) {
                    readSelection(tab) { sel -> if (sel.isNotBlank()) askSurf("selection", sel) else askSurfPage(tab) }
                },
                Sheet.Tile(R.drawable.ic_cut, getString(R.string.tile_clip)) { clipMenu(tab) },
            )
        } else {
            sheet.action(R.drawable.ic_private, getString(R.string.new_private_tab)) { openTab(null, isPrivate = true); focusAddress() }
        }
        sheet.divider()
        sheet.action(R.drawable.ic_bookmark, getString(R.string.marks)) { marks.show() }
        sheet.action(R.drawable.ic_book, getString(R.string.notebooks)) { notebooks.show() }
        sheet.action(R.drawable.ic_history, getString(R.string.history)) { showHistory() }
        sheet.divider()
        val host = tab?.pageHost?.takeIf { onPage }
        if (host != null && blocker.enabled) {
            val allowed = blocker.isAllowed(host)
            sheet.action(
                R.drawable.ic_shield,
                getString(if (allowed) R.string.blocker_resume_site else R.string.blocker_pause_site),
                host.removePrefix("www."),
            ) {
                val allow = !blocker.isAllowed(host)
                blocker.setAllowed(host, allow)
                notify(getString(if (allow) R.string.blocker_paused_for else R.string.blocker_resumed_for, host.removePrefix("www.")))
                tab.webView.reload()
            }
        }
        sheet.action(
            R.drawable.ic_shield,
            getString(if (blocker.enabled) R.string.blocker_turn_off else R.string.blocker_turn_on),
            getString(if (blocker.enabled) R.string.blocker_status_on else R.string.blocker_status_off),
        ) {
            blocker.enabled = !blocker.enabled
            notify(getString(if (blocker.enabled) R.string.blocker_on else R.string.blocker_off))
            tab?.webView?.reload()
        }
        sheet.action(R.drawable.ic_contrast, getString(R.string.appearance), getString(Appearance.current(this).label)) { showAppearance() }
        sheet.action(R.drawable.ic_account, getString(R.string.nitorel_account), account.email) { showAccount() }
        if (!isDefaultBrowser()) sheet.action(R.drawable.ic_check_circle, getString(R.string.make_default)) { askDefault() }
        sheet.show()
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
                queue.saveToMarks(url, view.note.text?.toString().orEmpty()) { result ->
                    report(result, saved = R.string.saved_marks)
                }
            }
            .show()
    }

    /** Asks what to add to today's Day log, starting from the selection when there is one. */
    private fun askDayNote(tab: Tab, selection: String) {
        val view = DialogNoteBinding.inflate(layoutInflater)
        view.noteLayout.hint = getString(R.string.day_note_hint)
        view.noteLayout.counterMaxLength = 20_000
        view.note.filters = arrayOf(android.text.InputFilter.LengthFilter(20_000))
        val quote = selection.trim()
        view.note.setText(quote)
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.add_to_day)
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
                sendToDay(note)
            }
            .show()
    }

    /** A note with no page behind it (start page, the "Note to Dump" shortcut). */
    private fun askFreeNote(toDay: Boolean) {
        val view = DialogNoteBinding.inflate(layoutInflater)
        view.noteLayout.hint = getString(if (toDay) R.string.day_note_hint else R.string.dump_note_hint)
        MaterialAlertDialogBuilder(this)
            .setTitle(if (toDay) R.string.add_to_day else R.string.dump_note_title)
            .setView(view.root)
            .setNegativeButton(R.string.action_cancel, null)
            .setNeutralButton(if (toDay) R.string.send_to_dump else R.string.add_to_day) { _, _ ->
                val text = view.note.text?.toString().orEmpty()
                if (text.isNotBlank()) if (toDay) sendToDump(text) else sendToDay(text)
            }
            .setPositiveButton(R.string.action_send) { _, _ ->
                val text = view.note.text?.toString().orEmpty()
                if (text.isNotBlank()) if (toDay) sendToDay(text) else sendToDump(text)
            }
            .show()
        view.note.requestFocus()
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
        queue.sendToDump(note) { result -> report(result, saved = R.string.saved_dump) }
    }

    private fun sendToDay(note: String) {
        notify(getString(R.string.saving))
        queue.sendToDay(note) { result -> report(result, saved = R.string.saved_day) }
    }

    /** The text selected in the tab's page, or "" (never throws). */
    private fun readSelection(tab: Tab, then: (String) -> Unit) {
        if (tab.start) return then("")
        PageTools.selection(tab.webView, then)
    }

    private fun report(result: NitorelBridge.Result, saved: Int) {
        Log.i(LOG_TAG, "Nitorel capture: $result")
        when (result) {
            NitorelBridge.Result.Saved -> notify(getString(saved))
            NitorelBridge.Result.Duplicate -> notify(getString(R.string.duplicate_marks))
            NitorelBridge.Result.Queued -> notify(getString(R.string.queued_offline))
            NitorelBridge.Result.SignedOut -> notify(getString(R.string.signed_out), R.string.sign_in) {
                signInToNitorel()
            }
            is NitorelBridge.Result.Failed -> notify(getString(R.string.save_failed_detail, result.detail))
        }
    }

    /** The browser's own sign-in (cookies) is what Dump, Marks and Day use: the Nitorel profile page. */
    private fun signInToNitorel() {
        openTab(NitorelBridge.NITOREL_PROFILE)
    }

    // endregion

    // region Start page

    private val startActions = object : StartPage.Actions {
        override fun focusAddress() = this@MainActivity.focusAddress()
        override fun open(url: String) = load(url)
        override fun openCollection(id: String) = collections.show(id)
        override fun openMarks(library: Boolean) = marks.show(library)
        override fun openNote(id: String, notebookId: String?) = notebooks.edit(id, notebookId)
        override fun newNote() = notebooks.edit(null, null)
        override fun openNotebooks() = notebooks.show()
        override fun queuedCount() = queue.size
        override fun private() = active?.isPrivate == true
        override fun loadQuotes(done: (List<Pair<String, NitorelBridge.MarksItem>>) -> Unit) {
            quotesCache?.takeIf { System.currentTimeMillis() - it.first < 10 * 60_000 }?.let { return done(it.second) }
            bridge.library(null, null) { read ->
                val items = (read as? NitorelBridge.Read.Ok)?.value?.items.orEmpty()
                val quotes = items.flatMap { item -> NitorelBridge.quotesIn(item.note, 1).map { it to item } }
                quotesCache = System.currentTimeMillis() to quotes
                done(quotes)
            }
        }
    }

    private fun setStart(tab: Tab, on: Boolean) {
        if (tab.start == on) return
        tab.start = on
        if (tab === active) {
            showStart(tab)
            showAddress(if (on) "" else tab.displayUrl)
            updateNavigation()
        }
    }

    private fun showStart(tab: Tab) {
        val show = tab.start
        if (show) {
            startPage.render()
            startPage.view.bringToFront()
            startPage.view.scrollTo(0, 0)
        }
        startPage.view.isVisible = show
        tab.webView.isVisible = !show
        // Real blur only over Surf's own start page: drawing a web page a second time for the blur
        // makes WebView render just the part under the bars, leaving the rest of the page blank.
        val glassSource = if (show) startPage.view else null
        binding.topBar.glass.source = glassSource
        binding.toolbar.glass.source = glassSource
        binding.miniHost.glass.source = glassSource
        placePage(if (show) 0 else tab.webView.scrollY)
    }

    private fun focusAddress() {
        setChromeHidden(false)
        binding.address.requestFocus()
        showKeyboard()
    }

    // endregion

    // region Page tools

    /** Reads the page with Defuddle; [then] gets the article (Markdown) or, failing that, its title and link. */
    private fun clipPage(tab: Tab, markdown: Boolean = true, then: (Clip) -> Unit) {
        notify(getString(R.string.reading_page))
        PageTools.extract(this, tab.webView, markdown) { clip ->
            then(clip?.takeIf { it.content.isNotBlank() } ?: Clip(tab.displayUrl, tab.title, "", "", "", "", "", 0, ""))
        }
    }

    private fun openReader(tab: Tab) {
        PageTools.extract(this, tab.webView, markdown = false) { clip ->
            if (clip == null || clip.content.isBlank()) {
                notify(getString(R.string.reader_unavailable))
                return@extract
            }
            ReaderPanel(this, clip, openUrl = { openTab(it, opener = tab) }) { clipMenu(tab) }.show()
        }
    }

    private fun clipMenu(tab: Tab) {
        clipPage(tab) { clip ->
            val options = mutableListOf(
                R.string.clip_to_phone,
                R.string.save_to_notebook,
                R.string.clip_to_marks,
            )
            if (account.signedIn) options += R.string.clip_to_vault
            MaterialAlertDialogBuilder(this)
                .setTitle(clip.title.ifBlank { clip.url })
                .setItems(options.map(::getString).toTypedArray()) { _, which ->
                    when (options[which]) {
                        R.string.clip_to_phone -> {
                            val name = PageTools.fileName(clip.title) + ".md"
                            pendingMarkdown = name to PageTools.clipMarkdown(clip)
                            saveMarkdown.launch(name)
                        }
                        R.string.save_to_notebook -> notebooks.pickNotebook(R.string.save_to_notebook) { nb -> saveClipToNotebook(clip, nb) }
                        R.string.clip_to_marks -> {
                            notify(getString(R.string.saving))
                            queue.saveToMarks(clip.url, PageTools.marksNote(clip)) { report(it, R.string.saved_marks) }
                        }
                        R.string.clip_to_vault -> saveClipToVault(clip)
                    }
                }
                .show()
        }
    }

    private fun saveClipToNotebook(clip: Clip, notebookId: String?) {
        notebooks.store.addPage(notebookId, clip.url, clip.title, PageTools.clipMarkdown(clip))
        val name = notebooks.store.notebook(notebookId)?.name ?: getString(R.string.drafts)
        notify(getString(R.string.saved_to_notebook, name))
    }

    /** Writes the clip into the vault's `Marks/` folder (Nitorel Pro), never over an existing file. */
    private fun saveClipToVault(clip: Clip) {
        notify(getString(R.string.saving))
        val base = PageTools.fileName(clip.title)
        val text = PageTools.clipMarkdown(clip)
        account.io.execute {
            var status = 0
            var savedAs = ""
            for (n in 1..20) {
                val name = if (n == 1) "$base.md" else "$base ($n).md"
                status = runCatching {
                    account.sync("PUT", "/api/sync/file?path=${Uri.encode("Marks/$name")}", text, mapOf("content-type" to "text/markdown; charset=utf-8", "if-none-match" to "*")).status
                }.getOrDefault(0)
                if (status != 412) {
                    savedAs = name
                    break
                }
            }
            runOnUiThread {
                notify(
                    when (status) {
                        in 200..299 -> getString(R.string.saved_to_vault, "Marks/$savedAs")
                        401, 403 -> getString(R.string.signed_out)
                        402 -> getString(R.string.pro_required)
                        else -> getString(R.string.save_failed_detail, "http_$status")
                    },
                )
            }
        }
    }

    private fun askSurfPage(tab: Tab) {
        clipPage(tab) { clip ->
            if (clip.content.isNotBlank()) {
                askSurf("page", listOf(clip.title, clip.content).filter { it.isNotBlank() }.joinToString("\n\n"))
            } else {
                PageTools.mainText(tab.webView) { text ->
                    if (text.isBlank()) notify(getString(R.string.no_page_text)) else askSurf("page", text)
                }
            }
        }
    }

    /** Opens Surf's assistant (nitorel.surf/sor) next to the page with the text attached, like desktop. */
    private fun askSurf(kind: String, text: String) {
        val source = active
        val tab = tabs.firstOrNull { it.displayUrl == PageTools.ASK_URL && it.isPrivate == source?.isPrivate }
            ?.also(::showTab)
            ?: openTab(PageTools.ASK_URL, opener = source)
        val script = PageTools.askScript(kind, text)
        if (tab.webView.url == PageTools.ASK_URL && tab.progress >= 100) stageAsk(tab, script, 0) else tab.pendingAsk = script
    }

    private fun stageAsk(tab: Tab, script: String, attempt: Int) {
        tab.pendingAsk = null
        tab.webView.evaluateJavascript(script) { result ->
            when {
                result == "true" -> notify(getString(R.string.ask_attached))
                attempt < 8 && tab.webView.url == PageTools.ASK_URL ->
                    tab.webView.postDelayed({ stageAsk(tab, script, attempt + 1) }, 700)
                else -> notify(getString(R.string.ask_not_ready))
            }
        }
    }

    // endregion

    // region History

    private fun showHistory() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.history))
        sheet.headerView(
            com.google.android.material.button.MaterialButton(sheet.context, null, com.google.android.material.R.attr.materialButtonTonalStyle).apply {
                setText(R.string.clear_history)
                setOnClickListener {
                    MaterialAlertDialogBuilder(this@MainActivity)
                        .setMessage(R.string.clear_history_confirm)
                        .setNegativeButton(R.string.action_cancel, null)
                        .setPositiveButton(R.string.clear_history) { _, _ ->
                            history.clear()
                            sheet.dismiss()
                        }
                        .show()
                }
            },
        )
        val recent = history.recent(150)
        if (recent.isEmpty()) sheet.message(getString(R.string.history_empty))
        recent.forEach { v ->
            sheet.row(v.title.ifBlank { v.url }, v.url, favicons.get(v.url)) {
                sheet.dismiss()
                load(v.url)
            }
        }
        sheet.show()
    }

    // endregion

    // region Nitorel account and sync

    private fun showAppearance() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.appearance))
        val chosen = Appearance.current(this)
        Appearance.Mode.entries.forEach { mode ->
            sheet.action(
                if (mode == chosen) R.drawable.ic_check_circle else R.drawable.ic_contrast,
                getString(mode.label),
                if (mode == Appearance.Mode.SYSTEM) getString(R.string.appearance_system_body) else null,
            ) { if (mode != chosen) Appearance.set(this, mode) }
        }
        sheet.show()
    }

    private fun onSignedIn(error: String?) {
        if (error == null) {
            notify(getString(R.string.connected_as, account.email.orEmpty()))
            showAccount()
        } else {
            notify(getString(R.string.connect_failed, error))
        }
    }

    private fun showAccount() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.nitorel_account))
        sheet.message(getString(R.string.account_explainer))
        if (!account.signedIn) {
            sheet.row(getString(R.string.connect_account), getString(R.string.connect_account_hint)) {
                sheet.dismiss()
                account.signIn(this) { error -> onSignedIn(error) }
            }
            sheet.show()
            return
        }
        sheet.section(account.email.orEmpty())
        fun toggle(label: Int, checked: Boolean, onChange: (Boolean) -> Unit) = MaterialSwitch(sheet.context).apply {
            setText(label)
            isChecked = checked
            setPadding(sheet.dp(4), sheet.dp(8), 0, sheet.dp(8))
            setOnCheckedChangeListener { _, on -> onChange(on) }
            sheet.body.addView(this)
        }
        toggle(R.string.sync_collections, sync.collectionsEnabled) { on ->
            if (!on) {
                sync.collectionsEnabled = false
                return@toggle
            }
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.sync_collections)
                .setMessage(getString(R.string.sync_collections_consent, account.email.orEmpty()))
                .setNegativeButton(R.string.action_cancel) { _, _ -> sheet.dismiss(); showAccount() }
                .setPositiveButton(R.string.turn_on) { _, _ ->
                    sync.collectionsEnabled = true
                    sync.run(force = true) { reportSync(it, quiet = false) }
                }
                .setCancelable(false)
                .show()
        }
        toggle(R.string.sync_vault, sync.vaultEnabled) { on ->
            if (!on) {
                sync.vaultEnabled = false
                return@toggle
            }
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.sync_vault)
                .setMessage(R.string.sync_vault_consent)
                .setNegativeButton(R.string.action_cancel) { _, _ -> sheet.dismiss(); showAccount() }
                .setPositiveButton(R.string.turn_on) { _, _ ->
                    sync.vaultEnabled = true
                    sync.run(force = true) { reportSync(it, quiet = false) }
                }
                .setCancelable(false)
                .show()
        }
        if (sync.lastRun > 0) {
            sheet.message(getString(R.string.last_sync, java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(sync.lastRun))))
        }
        sheet.row(getString(R.string.sync_now), null) {
            sheet.dismiss()
            notify(getString(R.string.syncing))
            sync.run(force = true) { reportSync(it, quiet = false) }
        }
        sheet.row(getString(R.string.disconnect_account), null) {
            sheet.dismiss()
            account.signOut()
            sync.reset()
            notify(getString(R.string.disconnected))
        }
        sheet.show()
    }

    private fun reportSync(results: Map<String, SyncEngine.Outcome>, quiet: Boolean) {
        if (results.isEmpty()) {
            if (!quiet) notify(getString(R.string.sync_nothing))
            return
        }
        val problems = results.filterValues { it != SyncEngine.Outcome.OK }
        if (problems.isEmpty()) {
            if (!quiet) notify(getString(R.string.sync_done))
            if (active?.start == true) active?.let(::showStart)
            return
        }
        val (part, outcome) = problems.entries.first().let { it.key to it.value }
        val message = when (outcome) {
            SyncEngine.Outcome.SIGNED_OUT -> R.string.sync_signed_out
            SyncEngine.Outcome.PRO_REQUIRED -> R.string.pro_required
            SyncEngine.Outcome.NO_CLOUD_STATE -> R.string.sync_no_cloud_state
            SyncEngine.Outcome.CONFLICT -> R.string.sync_conflict
            SyncEngine.Outcome.OFFLINE -> R.string.sync_offline
            else -> R.string.sync_failed
        }
        val detail = sync.details[part]?.takeIf { outcome == SyncEngine.Outcome.SIGNED_OUT || outcome == SyncEngine.Outcome.ERROR }
        val text = getString(message) + (detail?.let { " ($it)" } ?: "")
        if (!quiet || outcome != SyncEngine.Outcome.OFFLINE) notify(text)
    }

    // endregion

    // region Default browser, shortcuts, private data

    private fun isDefaultBrowser(): Boolean {
        val roles = getSystemService(RoleManager::class.java)
        return roles?.isRoleAvailable(RoleManager.ROLE_BROWSER) == true && roles.isRoleHeld(RoleManager.ROLE_BROWSER)
    }

    /** Asks now and then (never twice in three days, at most three times) to make Surf the default browser. */
    private fun maybeAskDefault() {
        if (isFinishing || isDefaultBrowser()) return
        val prefs = getSharedPreferences("prompts", MODE_PRIVATE)
        val asked = prefs.getInt("default_asked", 0)
        val last = prefs.getLong("default_last", 0)
        if (asked >= 3 || System.currentTimeMillis() - last < 3L * 24 * 60 * 60 * 1000) return
        prefs.edit {
            putInt("default_asked", asked + 1)
            putLong("default_last", System.currentTimeMillis())
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.make_default_title)
            .setMessage(R.string.make_default_body)
            .setNegativeButton(R.string.not_now, null)
            .setPositiveButton(R.string.make_default) { _, _ -> askDefault() }
            .show()
    }

    private fun askDefault() {
        val roles = getSystemService(RoleManager::class.java)
        if (roles?.isRoleAvailable(RoleManager.ROLE_BROWSER) == true && !roles.isRoleHeld(RoleManager.ROLE_BROWSER)) {
            runCatching { requestDefault.launch(roles.createRequestRoleIntent(RoleManager.ROLE_BROWSER)) }
                .onFailure { openDefaultAppsSettings() }
        } else {
            openDefaultAppsSettings()
        }
    }

    private fun openDefaultAppsSettings() {
        runCatching { startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
    }

    /** Long-press shortcuts on the launcher icon. Dynamic, so the debug build's own package is used. */
    private fun publishShortcuts() {
        val manager = getSystemService(ShortcutManager::class.java) ?: return
        fun shortcut(id: String, label: Int, icon: Int, action: String) = ShortcutInfo.Builder(this, id)
            .setShortLabel(getString(label))
            .setIcon(Icon.createWithResource(this, icon))
            .setIntent(Intent(action).setClass(this, MainActivity::class.java))
            .build()
        runCatching {
            manager.dynamicShortcuts = listOf(
                shortcut("new_tab", R.string.new_tab, R.drawable.sc_new_tab, ACTION_NEW_TAB),
                shortcut("private_tab", R.string.new_private_tab, R.drawable.sc_private, ACTION_PRIVATE_TAB),
                shortcut("collections", R.string.collections, R.drawable.sc_collections, ACTION_COLLECTIONS),
                shortcut("dump_note", R.string.dump_note_shortcut, R.drawable.sc_dump, ACTION_DUMP_NOTE),
            )
        }
    }

    private fun privateProfileSupported() = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    /** Forgets everything private tabs left: their profile's cookies and storage, and the shared cache. */
    @SuppressLint("RequiresFeature")
    private fun clearPrivateData() {
        if (privateProfileSupported()) {
            runCatching { ProfileStore.getInstance().deleteProfile(PRIVATE_PROFILE) }
        }
    }

    // endregion

    // region Nitorel (feedback)

    private fun notify(message: String, action: Int? = null, onAction: (() -> Unit)? = null) {
        val bar = Snackbar.make(binding.root, message, Snackbar.LENGTH_LONG)
        if (!chromeHidden) bar.setAnchorView(binding.toolbar)
        if (action != null && onAction != null) bar.setAction(action) { onAction() }
        bar.show()
    }

    // endregion

    private companion object {
        val BLOCKED_SCHEMES = setOf("javascript", "file", "content", "data", "about", "chrome")
        const val MENU_DUMP_SELECTION = 0x5f01
        const val MENU_QUOTE_SELECTION = 0x5f02
        const val MENU_DAY_SELECTION = 0x5f03
        const val MENU_ASK_SELECTION = 0x5f04
        const val PRIVATE_PROFILE = "surf-private"
        const val ACTION_NEW_TAB = "com.nitorel.surf.action.NEW_TAB"
        const val ACTION_PRIVATE_TAB = "com.nitorel.surf.action.PRIVATE_TAB"
        const val ACTION_COLLECTIONS = "com.nitorel.surf.action.COLLECTIONS"
        const val ACTION_DUMP_NOTE = "com.nitorel.surf.action.DUMP_NOTE"
        const val LOG_TAG = "NitorelSurf"
        /** Scroll distance over which the bars fold, finger-tracked. */
        const val FOLD_DISTANCE_DP = 96
        /** A scroll back up shorter than this leaves the bars folded. */
        const val REVEAL_DISTANCE_DP = 220
        /** A flick down (page scrolling up) faster than this, in dp per second, unfolds the bars. */
        const val REVEAL_VELOCITY_DP = 900f
        const val SETTLE_DELAY_MS = 140L
        const val CHROME_HIDE_MS = 260f
        const val CHROME_SHOW_MS = 360f
        const val TOOLBAR_GAP_DP = 10

        // Material 3 emphasized decelerate: settles softly.
        val EMPHASIZED_DECELERATE = PathInterpolator(0.05f, 0.7f, 0.1f, 1f)
    }
}
