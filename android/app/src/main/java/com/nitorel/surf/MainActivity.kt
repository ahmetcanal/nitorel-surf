package com.nitorel.surf

import android.view.WindowManager
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.button.MaterialButton
import com.nitorel.surf.databinding.DialogPassphraseBinding
import com.nitorel.surf.databinding.ItemSwitchBinding
import com.nitorel.surf.databinding.ViewAccountHeadBinding
import android.widget.EditText
import android.text.InputType
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.PictureInPictureParams
import android.app.SearchManager
import android.app.role.RoleManager
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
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
import androidx.core.view.updateLayoutParams
import android.util.Log
import android.view.ActionMode
import android.view.Gravity
import android.widget.LinearLayout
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
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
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
import androidx.core.graphics.drawable.toDrawable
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
    private lateinit var updateChecker: UpdateChecker
    private lateinit var startPage: StartPage
    private var suggestions: ListPopupWindow? = null
    private var suggestionItems: List<Suggestion> = emptyList()
    private var pendingMarkdown: Pair<String, String>? = null
    private var quotesCache: Pair<Long, List<Pair<String, NitorelBridge.MarksItem>>>? = null

    private enum class SuggestionKind { PASTE, TAB, COLLECTION, HISTORY, SEARCH }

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
    private val findBack: OnBackPressedCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = findBar.hide()
    }
    private val findBar: FindBar by lazy { FindBar(this, binding.root) { shown -> findBack.isEnabled = shown } }
    private val downloads by lazy { DownloadsList(this) }
    private val rules by lazy { NavigationRules(this) }
    private var osPermissionCallback: ((Map<String, Boolean>) -> Unit)? = null
    private val requestOsPermissions =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
            val cb = osPermissionCallback
            osPermissionCallback = null
            cb?.invoke(granted)
        }
    private val sitePermissions by lazy {
        SitePermissions(
            activity = this,
            requestOsPermissions = { perms, done ->
                osPermissionCallback = done
                requestOsPermissions.launch(perms)
            },
            onOsPermissionDenied = { notify(getString(R.string.permission_os_denied)) },
        )
    }
    private var active: Tab? = null
    private var nextTabId = 1L
    private var lastPageTapAt = 0L
    private var externalPrompt: androidx.appcompat.app.AlertDialog? = null

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var fullscreenView: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private var orientationBeforeFullscreen: Int? = null
    private var tabSheet: BottomSheetDialog? = null
    private var languageSheet: BottomSheetDialog? = null
    private var settings: SettingsPanel? = null

    /** True while the bars are hidden for reading; scrolling up or a new page brings them back. */
    private var chromeHidden = false

    /** The keyboard is up for a field in the page: the dock and the pill both step aside. */
    private var typingInPage = false

    /**
     * Something of the page's own sits on the bottom edge (a cookie banner, a side menu, a bottom
     * sheet): the dock and the pill step aside until it goes, or until a flick asks for the dock.
     */
    private var pageAside = false
    private var asideOverride = false

    /** The dock was shrunk into its key by hand: it stays there, page after page, until tapped. */
    private var dockMinimized = false
    private var asideGen = 0
    private val ui = android.os.Handler(android.os.Looper.getMainLooper())
    private val asidePoll = Runnable { checkAside(0) }
    /** 0 with the bars shown, 1 with them hidden; the slide in between is drawn from this. */
    private var chromeProgress = 0f
    /** Where the fold is heading; [chromeProgress] follows it frame by frame (see chaseChrome). */
    private var chromeTarget = 0f
    private var chaseRunning = false
    private var chaseLastNanos = 0L
    private var chaseTau = 0f
    private val choreographer by lazy { android.view.Choreographer.getInstance() }
    /** How far the page has been scrolled back up since it last moved down. */
    private var revealTravel = 0
    private var touchVelocity: VelocityTracker? = null
    private var touchMulti = false
    /** Bottom of the window the bars keep clear of (navigation bar, or the keyboard). */
    private var bottomInset = 0

    private val fileChooser =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            fileChooserCallback?.onReceiveValue(
                sitePermissions.parseFileChooserResult(result.resultCode, result.data),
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

    private val qrLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode != RESULT_OK) return@registerForActivityResult
            val text = result.data?.getStringExtra(QrScannerActivity.EXTRA_TEXT)?.trim().orEmpty()
            if (text.isNotEmpty()) handleQrResult(text)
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
        AppLanguage.apply(this)
        Appearance.apply(this)
        super.onCreate(savedInstanceState)
        shownNight = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
        enableEdgeToEdge()
        // Debug builds can be inspected from chrome://inspect; release builds cannot.
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        Appearance.restore(this)
        AppLanguage.restore(this)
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
        updateChecker = UpdateChecker(this)
        AddressInput.loadSearchEngine(this)
        marks = MarksPanel(this, bridge, favicons::get, openUrl = { openTab(it) }, signIn = ::signInToNitorel, notify = { notify(it) })
        buildChrome()
        applyThemePaletteColors()
        onBackPressedDispatcher.addCallback(this, backCallback)
        // Added last, so it is asked first: back closes the find bar before leaving the page.
        onBackPressedDispatcher.addCallback(this, findBack)

        // A private profile left behind by a killed process is removed before anything can use it.
        clearPrivateData()
        restoreTabs()
        if (!handleIntent(intent) && tabs.isEmpty()) openTab(null)
        blocker.start()
        queue.start()
        updateChecker.check()
        publishShortcuts()
        if (savedInstanceState == null) {
            if (!AppLanguage.hasBeenSelected(this)) {
                binding.root.post { showFirstRunLanguagePrompt() }
            } else if (!Appearance.isIntroCompleted(this)) {
                binding.root.postDelayed({ showWelcomeIntroTour(replay = false) }, 600)
            } else {
                binding.root.postDelayed({ maybeAskDefault() }, 1_500)
            }
        } else if (savedInstanceState.getBoolean(STATE_SETTINGS_OPEN)) {
            binding.root.post { if (!isFinishing && !isDestroyed) showSettings() }
        } else if (AppLanguage.hasBeenSelected(this) && !Appearance.isIntroCompleted(this)) {
            binding.root.postDelayed({ showWelcomeIntroTour(replay = false) }, 450)
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (fullscreenView != null && !isInPictureInPictureMode &&
            packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
        ) {
            runCatching { enterPictureInPictureMode(PictureInPictureParams.Builder().build()) }
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration,
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        FullscreenOrientationPolicy.onPictureInPictureChanged(
            enteringPip = isInPictureInPictureMode,
            hasFullscreenView = fullscreenView != null,
            savedOrientation = orientationBeforeFullscreen,
        )?.let { requestedOrientation = it }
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
     * The activity keeps running through a light/dark switch (uiMode is in configChanges). Only
     * Surf's own views are rebuilt in the new colours; the tabs' WebViews, private ones included,
     * move over as they are, so pages are not reloaded and keep their scroll position and forms.
     */
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        fitDock(newConfig.screenWidthDp)
        val night = newConfig.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
        if (night == shownNight) return
        shownNight = night
        restyle()
    }

    /**
     * On a phone the dock spans the screen less its margins; on a tablet, or a phone held
     * sideways, that would spread five buttons across a metre of glass, so past 600dp it keeps
     * a phone's width and sits centred above the pill.
     */
    private fun fitDock(screenWidthDp: Int) {
        val wide = screenWidthDp >= 600
        binding.dock.updateLayoutParams<FrameLayout.LayoutParams> {
            width = if (wide) dp(DOCK_MAX_WIDTH_DP) else ViewGroup.LayoutParams.MATCH_PARENT
            gravity = if (wide) Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL else Gravity.BOTTOM
        }
    }

    /** Surf's views: the dock, the pill, the status strip and the start page. */
    private fun buildChrome() {
        fitDock(resources.configuration.screenWidthDp)
        bindDockKey()
        startPage = StartPage(this, history, collectionStore, notebooks.store, favicons::get, startActions)
        binding.pageContainer.addView(startPage.view)
        ViewCompat.requestApplyInsets(binding.root)
        startPage.view.isVisible = false
        bindControls()
        binding.miniHost.setOnClickListener { setChromeHidden(false) }
        binding.miniHost.setOnLongClickListener {
            val url = active?.takeIf { !it.start }?.displayUrl?.takeIf(AddressInput::isWebUrl)
                ?: return@setOnLongClickListener false
            copyText(url, R.string.address_copied)
            true
        }
        ContextCompat.getDrawable(this, R.drawable.ic_lock)?.mutate()?.let { lock ->
            lock.setTint(ContextCompat.getColor(this, R.color.surf_muted))
            lock.setBounds(0, 0, dp(12), dp(12))
            binding.miniHost.setCompoundDrawablesRelative(lock, null, null, null)
        }
    }

    /** Rebuilds Surf's views in the current light/dark colours and puts the open tab back in them. */
    private fun restyle() {
        exitFullscreen()
        tabSheet?.dismiss()
        languageSheet?.dismiss()
        val settingsOpen = settings?.showing == true
        settings?.dialog?.dismiss()
        suggestions?.dismiss()
        collections.dismiss()
        notebooks.dismiss()
        marks.dismiss()
        val shown = active
        binding.pageContainer.removeAllViews()
        window.setBackgroundDrawable(ContextCompat.getColor(this, R.color.surf_paper).toDrawable())
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        // Sets the status and navigation bar icons for the new palette too.
        applyInsets()
        buildChrome()
        active = null
        shown?.let(::showTab) ?: tabs.lastOrNull()?.let(::showTab)
        if (settingsOpen) showSettings()
    }

    /** Choosing a language recreates the activity: the settings it was chosen in open again. */
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(STATE_SETTINGS_OPEN, settings?.showing == true)
    }

    override fun onPause() {
        active?.webView?.onPause()
        saveTabs()
        history.save()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        sitePermissions.destroy()
        fileChooserCallback?.onReceiveValue(null)
        tabSheet?.dismiss()
        languageSheet?.dismiss()
        settings?.dialog?.dismiss()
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
                    if (selection.isNotBlank()) askSurfOrCustomAi(tab, "selection", selection)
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
        // Laid out by the system bars' stable size, so nothing moves when they change.
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val stable = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.systemBars())
            val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            // Insets can arrive on every frame of a system animation: only a real change may cause
            // a layout pass, or the dock's fold would stutter.
            val left = maxOf(stable.left, cutout.left)
            val right = maxOf(stable.right, cutout.right)
            if (view.paddingLeft != left || view.paddingRight != right || view.paddingBottom != ime.bottom) {
                view.setPadding(left, 0, right, ime.bottom)
            }
            // Only a glass strip sits behind the status bar; the page starts below it.
            val top = maxOf(stable.top, cutout.top)
            if (binding.statusStrip.layoutParams.height != top) {
                binding.statusStrip.updateLayoutParams<ViewGroup.LayoutParams> { height = top }
                binding.pageContainer.updateLayoutParams<ViewGroup.MarginLayoutParams> { topMargin = top }
            }
            bottomInset = if (ime.bottom > 0) 0 else stable.bottom
            // Typing into a page (a login form, a comment box) needs every pixel above the
            // keyboard, so the dock folds away for as long as the keyboard stays up.
            val typing = ime.bottom > 0 && !binding.address.hasFocus()
            if (typing != typingInPage) {
                typingInPage = typing
                setChromeHidden(typing || pageAside)
                drawChrome()
                updateDockKey()
            }
            val dockMargin = bottomInset + dp(TOOLBAR_GAP_DP)
            if ((binding.dock.layoutParams as ViewGroup.MarginLayoutParams).bottomMargin != dockMargin) {
                binding.dock.updateLayoutParams<ViewGroup.MarginLayoutParams> { bottomMargin = dockMargin }
                binding.miniHost.updateLayoutParams<ViewGroup.MarginLayoutParams> { bottomMargin = dockMargin }
            }
            // The start page scrolls under the floating toolbar; its last row stays reachable.
            if (::startPage.isInitialized) {
                val pad = bottomInset + dp(TOOLBAR_GAP_DP + 132)
                startPage.view.clipToPadding = false
                if (startPage.view.paddingBottom != pad) startPage.view.setPadding(0, 0, 0, pad)
            }
            WindowInsetsCompat.CONSUMED
        }
        // The fold is drawn from the dock's and the pill's sizes.
        binding.dock.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> drawChrome() }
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
        binding.copyAddress.setOnClickListener {
            val url = active?.takeIf { !it.start }?.displayUrl?.takeIf(AddressInput::isWebUrl)
                ?: binding.address.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                ?: return@setOnClickListener
            copyText(url, R.string.address_copied)
            suggestions?.dismiss()
            hideKeyboard()
            binding.address.clearFocus()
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
        binding.minimize.setOnClickListener { minimizeDock() }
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
            // Leaving the address for a page field keeps the keyboard up; the dock then steps aside.
            if (!focused) ViewCompat.requestApplyInsets(binding.root)
            val tab = active
            val hasWebUrl = tab != null && !tab.start && AddressInput.isWebUrl(tab.displayUrl)
            binding.copyAddress.isVisible = focused && hasWebUrl
            binding.reload.isVisible = !(focused && hasWebUrl)
            if (focused) {
                setAddressIcon(R.drawable.ic_search)
                val full = if (tab == null || tab.start) "" else searchTerms(tab.displayUrl) ?: tab.displayUrl
                binding.address.setText(full)
                binding.address.selectAll()
                // ACTION_UP after focus gain can collapse the selection on touch; re-apply once posted.
                binding.address.post {
                    if (binding.address.hasFocus() && binding.address.text.toString() == full) {
                        binding.address.selectAll()
                        showPasteSuggestionIfAny(tab?.displayUrl)
                    }
                }
            } else {
                searchSuggest.cancel()
                suggestions?.dismiss()
                showAddress(if (tab == null || tab.start) "" else tab.displayUrl)
            }
        }
    }

    // region Address suggestions

    private fun clipboardPasteSuggestion(currentUrl: String?): Suggestion? {
        val cm = getSystemService(CLIPBOARD_SERVICE) as? ClipboardManager ?: return null
        val clip = cm.primaryClip?.takeIf { it.itemCount > 0 } ?: return null
        val raw = clip.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
        if (raw.isEmpty() || raw.length > 500 || raw.contains('\n')) return null
        if (currentUrl != null && raw.equals(currentUrl.trim(), ignoreCase = true)) return null
        val isUrl = AddressInput.looksLikeWebAddress(raw)
        val target = AddressInput.toUrl(raw)
        val label = getString(if (isUrl) R.string.paste_and_go else R.string.paste_and_search)
        return Suggestion(label, raw.take(80), target, SuggestionKind.PASTE)
    }

    private fun showPasteSuggestionIfAny(currentUrl: String?) {
        val paste = clipboardPasteSuggestion(currentUrl) ?: return
        renderSuggestions(listOf(paste))
    }

    /**
     * Open tabs, collection links and history that match what is typed, then the search engine's
     * predictions for it (never in a private tab).
     */
    private fun showSuggestions(text: String) {
        val query = text.trim().lowercase()
        val tab = active
        if (query.isEmpty() || query == tab?.displayUrl?.lowercase()) {
            searchSuggest.cancel()
            val paste = clipboardPasteSuggestion(tab?.displayUrl)
            if (paste != null) renderSuggestions(listOf(paste)) else suggestions?.dismiss()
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
        if (!searchSuggest.isEnabled(this)) return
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
            p.anchorView = binding.addressRow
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
                    val bitmap = if (item.kind == SuggestionKind.SEARCH || item.kind == SuggestionKind.PASTE) null else favicons.get(item.url)
                    if (bitmap != null) {
                        icon.imageTintList = null
                        icon.setImageBitmap(bitmap)
                    } else {
                        icon.imageTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.surf_muted))
                        icon.setImageResource(
                            when (item.kind) {
                                SuggestionKind.PASTE -> R.drawable.ic_copy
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
            findBar.hide()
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
            resetAside()
            checkAside(ASIDE_AFTER_TAP_MS)
        }
        tab.pendingUrl?.let { url ->
            tab.pendingUrl = null
            tab.webView.loadUrl(rules.rewrite(url) ?: url)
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
        val closedUrl = tab.displayUrl.takeIf { !tab.start && AddressInput.isWebUrl(it) }
        val closedPrivate = tab.isPrivate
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
        if (closedUrl != null) {
            notify(getString(R.string.tab_closed), R.string.action_undo) {
                openTab(closedUrl, isPrivate = closedPrivate)
            }
        }
    }

    /**
     * WebView's page process went away: the system reclaimed it, or a page crashed it. Its WebViews
     * are dead, so the tab gets a new one on the same address. A page the system dropped reloads
     * at once; one that crashed waits for a tap, so a page that crashes every time cannot loop.
     */
    private fun revive(tab: Tab, crashed: Boolean) {
        val index = tabs.indexOf(tab)
        val dead = tab.webView
        if (index < 0) {
            dead.destroy()
            return
        }
        val wasActive = active === tab
        if (wasActive) {
            exitFullscreen()
            tabSheet?.dismiss()
        }
        val url = (tab.pendingUrl ?: tab.url).takeIf(AddressInput::isWebUrl)
        val fresh = createTab(tab.openerId, tab.isPrivate, id = tab.id)
        fresh.title = tab.title
        fresh.url = url.orEmpty()
        fresh.start = tab.start
        // A tab in the background loads when it is next opened, as a restored tab does.
        if (!wasActive || !crashed) fresh.pendingUrl = url.takeUnless { tab.start }
        tabs[index] = fresh
        binding.pageContainer.removeView(dead)
        dead.destroy()
        if (wasActive) {
            active = null
            showTab(fresh)
            if (crashed && url != null && !fresh.start) {
                notify(getString(R.string.page_crashed), R.string.action_reload) {
                    if (tabs.contains(fresh)) fresh.webView.loadUrl(url)
                }
            }
        }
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
        val desktopTabs = sync.desktopTabs()
        if (desktopTabs.isNotEmpty()) {
            val header = TextView(sheet.context).apply {
                text = getString(R.string.desktop_tabs_header, desktopTabs.size)
                setTextColor(getColor(R.color.surf_muted))
                textSize = 13f
                setPadding(dp(4), dp(14), dp(4), dp(6))
            }
            view.tabList.addView(header)
            for (dt in desktopTabs) {
                val row = ItemTabBinding.inflate(LayoutInflater.from(sheet.context), view.tabList, false)
                row.tabTitle.text = dt.title.ifBlank { shortUrl(dt.url) }
                row.tabUrl.text = listOf(dt.workspace, shortUrl(dt.url)).filter { it.isNotBlank() }.joinToString(" · ")
                row.tabIcon.setImageResource(R.drawable.ic_desktop)
                row.tabIcon.isVisible = true
                row.tabClose.isVisible = false
                row.root.setOnClickListener {
                    sheet.dismiss()
                    openTab(dt.url)
                }
                view.tabList.addView(row.root)
            }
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
    private fun createTab(openerId: Long?, isPrivate: Boolean, id: Long = nextTabId++): Tab {
        val web = WebView(this)
        web.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
        Appearance.restore(this)
        AppLanguage.restore(this)
        // A private tab gets its own cookie and storage profile, deleted when the last one closes.
        if (isPrivate && privateProfileSupported()) {
            ProfileStore.getInstance().getOrCreateProfile(PRIVATE_PROFILE)
            WebViewCompat.setProfile(web, PRIVATE_PROFILE)
        }
        val tab = Tab(id, web, openerId, isPrivate)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            // Needed so files and camera captures chosen by the user (content:// URIs) can upload.
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            mediaPlaybackRequiresUserGesture = true
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
            // New windows open as tabs, gated by user gesture in onCreateWindow.
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            setGeolocationEnabled(false)
            if (isPrivate) cacheMode = WebSettings.LOAD_NO_CACHE
            textZoom = BrowserTools.textZoom(this@MainActivity)
        }
        BrowserTools.setDesktopMode(web, tab.desktop)
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, rules.thirdPartyCookies)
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
            startDownload(isPrivate, url, userAgent, contentDisposition, mimeType)
        }
        web.setOnCreateContextMenuListener { menu, _, _ ->
            val hit = web.hitTestResult
            if (hit.type == WebView.HitTestResult.IMAGE_TYPE || hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE) {
                val imageUrl = hit.extra?.takeIf(AddressInput::isWebUrl) ?: return@setOnCreateContextMenuListener
                menu.setHeaderTitle(imageUrl)
                menu.add(R.string.copy_image_address).setOnMenuItemClickListener {
                    copyText(imageUrl, R.string.link_copied)
                    true
                }
                menu.add(R.string.open_in_new_tab).setOnMenuItemClickListener {
                    openTab(imageUrl, opener = tab)
                    true
                }
                menu.add(R.string.share_link).setOnMenuItemClickListener {
                    share(imageUrl, null)
                    true
                }
                return@setOnCreateContextMenuListener
            }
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
                copyText(link, R.string.link_copied)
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
            ACTION_NEW_TAB, ACTION_PRIVATE_TAB, ACTION_COLLECTIONS, ACTION_DUMP_NOTE, ACTION_SCAN_QR -> {
                val action = intent.action
                intent.action = Intent.ACTION_MAIN
                when (action) {
                    ACTION_NEW_TAB -> { openTab(null); focusAddress() }
                    ACTION_PRIVATE_TAB -> { openTab(null, isPrivate = true); focusAddress() }
                    ACTION_COLLECTIONS -> { if (tabs.isEmpty()) openTab(null); collections.show() }
                    ACTION_DUMP_NOTE -> { if (tabs.isEmpty()) openTab(null); askFreeNote(toDay = false) }
                    ACTION_SCAN_QR -> { if (tabs.isEmpty()) openTab(null); openQrScanner() }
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
        tab.webView.loadUrl(rules.rewrite(url) ?: url)
        tab.webView.requestFocus()
    }

    private fun copyText(text: String, messageRes: Int = R.string.address_copied) {
        getSystemService(ClipboardManager::class.java)
            .setPrimaryClip(ClipData.newPlainText(text, text))
        notify(getString(messageRes))
    }

    private fun share(url: String, title: String?) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, url)
            title?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
        }
        startActivity(Intent.createChooser(send, getString(R.string.share_via)))
    }

    // RequiresFeature: MULTI_PROFILE is checked in privateProfileSupported().
    @SuppressLint("RequiresFeature")
    private fun startDownload(isPrivate: Boolean, url: String, userAgent: String, contentDisposition: String?, mimeType: String?) {
        if (!AddressInput.isWebUrl(url)) {
            Toast.makeText(this, R.string.page_error, Toast.LENGTH_SHORT).show()
            return
        }
        val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
        val request = DownloadManager.Request(url.toUri()).apply {
            setMimeType(mimeType)
            addRequestHeader("User-Agent", userAgent)
            // A private tab's download must carry its own profile's cookies, never the normal ones.
            val cookies = if (isPrivate && privateProfileSupported()) {
                ProfileStore.getInstance().getOrCreateProfile(PRIVATE_PROFILE).cookieManager
            } else {
                CookieManager.getInstance()
            }
            cookies.getCookie(url)?.let { addRequestHeader("Cookie", it) }
            setTitle(fileName)
            setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
        }
        getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(this, getString(R.string.download_started, fileName), Toast.LENGTH_SHORT).show()
    }

    /** Hands a non-web link (mail, phone, app links) to another app, never to the page. */
    private fun openExternally(tab: Tab, uri: Uri, tapped: Boolean): Boolean {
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
            // Nor grant itself access to our files or change how the activity starts.
            parsed.flags = 0
            parsed.clipData = null
            parsed.addCategory(Intent.CATEGORY_BROWSABLE)
            parsed
        } else {
            Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
        }

        // A tap opens the app at once. A page or frame acting on its own has to be allowed first.
        if (tapped) {
            launchExternal(tab, target)
        } else if (tab === active && externalPrompt?.isShowing != true) {
            externalPrompt = MaterialAlertDialogBuilder(this)
                .setTitle(R.string.open_app_title)
                .setMessage(getString(R.string.open_app_message, uri.scheme))
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.open_app_allow) { _, _ -> launchExternal(tab, target) }
                .show()
        }
        return true
    }

    private fun launchExternal(tab: Tab, target: Intent) {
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
        orientationBeforeFullscreen?.let { saved ->
            requestedOrientation = FullscreenOrientationPolicy.exitOrientation(saved)
        }
        orientationBeforeFullscreen = null
        setChromeHidden(false, animate = false)
        updateNavigation()
        updateDockKey()
    }

    /**
     * The dock folds with the finger: scrolling down shrinks it into a small pill with the site's
     * name, exactly as far as the page moves. A small scroll back up does nothing; a quick flick
     * down, a long scroll back up, the top of the page or a tap on the pill unfolds it. When the
     * finger and fling rest, a half-folded dock settles to the nearer end. Nothing covers the top
     * of the page, so the page itself never moves or changes size.
     */
    private fun onPageScrolled(tab: Tab, y: Int, oldY: Int) {
        if (tab !== active || fullscreenView != null || typingInPage || pageAside) return
        val dy = y - oldY
        if (dy == 0) return
        if (y <= 0 && oldY > 0) {
            setChromeHidden(false)
            return
        }
        foldBy(dy)
    }

    /** Folds the dock by a scroll of [dy] (positive: the page moved up). */
    private fun foldBy(dy: Int) {
        if (binding.address.hasFocus() || dy == 0) return
        val fold = dp(FOLD_DISTANCE_DP).toFloat()
        var p = chromeTarget
        if (dy > 0) {
            revealTravel = 0
            p += dy / fold
        } else {
            revealTravel -= dy
            if (revealTravel > dp(REVEAL_DISTANCE_DP)) p += dy / fold
        }
        chaseChrome(p.coerceIn(0f, 1f), CHASE_SCROLL_MS)
        binding.root.removeCallbacks(settleChrome)
        binding.root.postDelayed(settleChrome, SETTLE_DELAY_MS)
    }

    /** Measures the flick that unfolds the dock. The page gets every touch unchanged. */
    private fun onPageTouch(tab: Tab, e: MotionEvent) {
        if (tab !== active || fullscreenView != null) return
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touchVelocity?.recycle()
                touchVelocity = VelocityTracker.obtain().also { it.addMovement(e) }
                touchMulti = false
            }
            MotionEvent.ACTION_POINTER_DOWN -> touchMulti = true
            MotionEvent.ACTION_MOVE -> touchVelocity?.addMovement(e)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (e.actionMasked == MotionEvent.ACTION_UP && !touchMulti) {
                    lastPageTapAt = SystemClock.elapsedRealtime()
                }
                val tracker = touchVelocity ?: return
                touchVelocity = null
                tracker.addMovement(e)
                tracker.computeCurrentVelocity(1000)
                val vy = tracker.yVelocity / resources.displayMetrics.density
                val vx = tracker.xVelocity / resources.displayMetrics.density
                tracker.recycle()
                if (!touchMulti && vy > REVEAL_VELOCITY_DP && vy > kotlin.math.abs(vx) * 1.5f) {
                    // A flick down asks for the dock even over the page's own bottom bar.
                    if (pageAside) bringDockBack() else setChromeHidden(false)
                }
                // A tap can open a menu or close a banner; look again once it has moved.
                checkAside(ASIDE_AFTER_TAP_MS)
                checkAside(ASIDE_AFTER_TAP_MS * 3)
                // A payment window opens only after the server answers.
                checkAside(ASIDE_AFTER_TAP_MS * 10)
                checkAside(ASIDE_AFTER_TAP_MS * 23)
            }
        }
    }

    /** After the finger and any fling rest, a half-folded dock finishes the way it was going. */
    private val settleChrome = Runnable {
        val p = chromeProgress
        val t = chromeTarget
        if (t <= 0f || t >= 1f) return@Runnable
        setChromeHidden(t >= 0.5f)
    }

    /** Folds the dock into the pill (hidden = true) or opens it. */
    private fun setChromeHidden(hidden: Boolean, animate: Boolean = true) {
        if (hidden && binding.address.hasFocus()) return
        if (!hidden && (typingInPage || pageAside)) return
        binding.root.removeCallbacks(settleChrome)
        revealTravel = 0
        val target = if (hidden) 1f else 0f
        if (!animate) {
            chromeTarget = target
            chaseRunning = false
            choreographer.removeFrameCallback(chaseFrame)
            setChromeProgress(target)
        } else {
            chaseChrome(target, CHASE_SETTLE_MS)
        }
    }

    /**
     * Every fold, by the finger or by a settle, goes through one per-frame chase: the drawn
     * position eases towards [chromeTarget] on the display's own frames. Scroll positions reach
     * the app in uneven batches; chasing them instead of jumping to them keeps the fold moving
     * without freezes or jumps, and a new target never fights a running animation.
     */
    private fun chaseChrome(target: Float, timeConstantMs: Float) {
        chromeTarget = target
        chaseTau = timeConstantMs
        if (!chaseRunning) {
            chaseRunning = true
            chaseLastNanos = 0L
            choreographer.postFrameCallback(chaseFrame)
        }
    }

    private val chaseFrame = object : android.view.Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            val dt = if (chaseLastNanos == 0L) 16.6f else ((frameTimeNanos - chaseLastNanos) / 1_000_000f).coerceIn(1f, 64f)
            chaseLastNanos = frameTimeNanos
            val gap = chromeTarget - chromeProgress
            val next = if (kotlin.math.abs(gap) < 0.002f) {
                chromeTarget
            } else {
                chromeProgress + gap * (1f - kotlin.math.exp(-dt / chaseTau))
            }
            setChromeProgress(next)
            if (next == chromeTarget) {
                chaseRunning = false
            } else {
                choreographer.postFrameCallback(this)
            }
        }
    }

    private fun setChromeProgress(p: Float) {
        chromeProgress = p
        chromeHidden = p >= 0.5f
        drawChrome()
    }

    /**
     * Draws the dock for [chromeProgress]: 0 open, 1 folded. The dock shrinks towards the pill
     * from its bottom centre, its contents fading first, and the pill grows out of it.
     */
    private fun drawChrome() {
        val p = chromeProgress
        val dock = binding.dock
        val pill = binding.miniHost
        val dockW = dock.width.toFloat().coerceAtLeast(1f)
        val dockH = dock.height.toFloat().coerceAtLeast(1f)
        val pillW = pill.width.toFloat().coerceAtLeast(1f)
        val pillH = pill.height.toFloat().coerceAtLeast(1f)
        // The dock sinks a little and fades while the pill rises out of the same spot. Both keep
        // their proportions: stretching them made text and outlines smear mid-fold.
        val sink = (dockH - pillH) * 0.35f
        dock.pivotX = dockW / 2f
        dock.pivotY = dockH
        val dockScale = lerp(1f, 0.9f, smooth(0f, 1f, p))
        dock.scaleX = dockScale
        dock.scaleY = dockScale
        dock.translationY = sink * smooth(0f, 1f, p)
        dock.alpha = 1f - smooth(0.15f, 0.7f, p)
        val contents = 1f - smooth(0f, 0.45f, p)
        binding.addressRow.alpha = contents
        binding.progress.alpha = contents
        val buttons = binding.toolbar
        for (i in 0 until buttons.childCount) {
            buttons.getChildAt(i).let { it.alpha = contents * (if (it.isEnabled) 1f else 0.35f) }
        }
        dock.isInvisible = p >= 0.99f
        pill.pivotX = pillW / 2f
        pill.pivotY = pillH
        val pillIn = smooth(0.35f, 1f, p)
        val pillScale = lerp(1.18f, 1f, pillIn)
        pill.scaleX = pillScale
        pill.scaleY = pillScale
        pill.translationY = -sink * (1f - pillIn) * 0.6f
        pill.alpha = pillIn
        pill.isInvisible = p <= 0.35f || typingInPage || pageAside
        pill.isClickable = p >= 0.5f && !typingInPage && !pageAside
    }

    /** Asks the active page, after [delayMs], whether something of its own covers the bottom edge. */
    private fun checkAside(delayMs: Long) {
        if (dockMinimized) return
        val tab = active ?: return
        val gen = asideGen
        ui.postDelayed({
            if (gen != asideGen || tab !== active || tab.start || fullscreenView != null) return@postDelayed
            tab.webView.evaluateJavascript(ASIDE_PROBE) { result ->
                if (gen != asideGen || tab !== active) return@evaluateJavascript
                setPageAside(result == "true")
                // Watched while it shows, so the dock returns when it goes.
                ui.removeCallbacks(asidePoll)
                if (pageAside) ui.postDelayed(asidePoll, ASIDE_POLL_MS)
            }
        }, delayMs)
    }

    private fun setPageAside(on: Boolean) {
        if (dockMinimized) return
        if (on == pageAside) return
        if (on && (asideOverride || binding.address.hasFocus())) return
        pageAside = on
        setChromeHidden(on || typingInPage)
        drawChrome()
        updateDockKey()
    }

    /** The dock key, or a flick: the dock comes back over the page's own bottom UI for this page. */
    private fun bringDockBack() {
        // Brought back over a page's own bottom UI: it stays for that page. Brought back from a
        // hand-shrunk key: the page may still be checked.
        asideOverride = !dockMinimized || asideOverride
        dockMinimized = false
        pageAside = false
        updateDockKey()
        setChromeHidden(false)
        drawChrome()
    }

    /** The dock's own shrink button: the dock folds into its key until the key is tapped. */
    private fun minimizeDock() {
        binding.address.clearFocus()
        dockMinimized = true
        pageAside = true
        setChromeHidden(true)
        drawChrome()
        updateDockKey()
    }

    // region Dock key

    private val keyPrefs by lazy { getSharedPreferences("dock_key", MODE_PRIVATE) }
    private var keyDownX = 0f
    private var keyDownY = 0f
    private var keyStartX = 0f
    private var keyStartY = 0f
    private var keyDragging = false
    private val keyRest = Runnable { binding.dockKey.animate().alpha(KEY_REST_ALPHA).setDuration(400).start() }

    /**
     * Like the old floating home button on iPhones: a small key that can be dragged anywhere,
     * settles against the nearer side, fades while left alone and brings the dock back on a tap.
     */
    @SuppressLint("ClickableViewAccessibility")
    private fun bindDockKey() {
        val key = binding.dockKey
        val slop = android.view.ViewConfiguration.get(this).scaledTouchSlop
        key.setOnClickListener { bringDockBack() }
        key.setOnTouchListener { v, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    keyDownX = e.rawX
                    keyDownY = e.rawY
                    keyStartX = v.translationX
                    keyStartY = v.translationY
                    keyDragging = false
                    v.drawableHotspotChanged(e.x, e.y)
                    v.isPressed = true
                    wakeKey()
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - keyDownX
                    val dy = e.rawY - keyDownY
                    if (!keyDragging && kotlin.math.hypot(dx, dy) > slop) {
                        keyDragging = true
                        v.isPressed = false
                        v.animate().scaleX(1.08f).scaleY(1.08f).setDuration(120).start()
                    }
                    if (keyDragging) {
                        v.translationX = keyStartX + dx
                        v.translationY = keyStartY + dy
                    }
                }
                MotionEvent.ACTION_UP -> {
                    v.isPressed = false
                    if (keyDragging) snapKey() else v.performClick()
                }
                MotionEvent.ACTION_CANCEL -> {
                    v.isPressed = false
                    if (keyDragging) snapKey()
                }
            }
            true
        }
        // A turned phone or a new window size: the key keeps its side and height.
        binding.root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob ->
            if (key.isVisible && (r - l != or - ol || b - t != ob - ot)) key.post { placeKey(animate = false) }
        }
    }

    private fun updateDockKey() {
        val show = pageAside && !typingInPage && fullscreenView == null
        val key = binding.dockKey
        ui.removeCallbacks(keyRest)
        key.animate().cancel()
        if (show) {
            if (key.isVisible && key.alpha > 0f) return
            key.isVisible = true
            key.alpha = 0f
            key.scaleX = 0.6f
            key.scaleY = 0.6f
            key.post {
                placeKey(animate = false)
                key.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(240)
                    .setInterpolator(android.view.animation.OvershootInterpolator(1.6f)).start()
                ui.postDelayed(keyRest, KEY_REST_DELAY_MS)
            }
        } else if (key.isVisible) {
            key.animate().alpha(0f).scaleX(0.6f).scaleY(0.6f).setDuration(160)
                .withEndAction { if (!pageAside) key.isVisible = false }.start()
        }
    }

    private fun wakeKey() {
        ui.removeCallbacks(keyRest)
        binding.dockKey.animate().alpha(1f).setDuration(120).start()
        ui.postDelayed(keyRest, KEY_REST_DELAY_MS)
    }

    /** Where the key may sit: inside the screen, below the status strip, above the nav bar. */
    private fun keyBounds(): android.graphics.RectF {
        val root = binding.root
        val key = binding.dockKey
        val m = dp(10).toFloat()
        val width = (root.width - root.paddingLeft - root.paddingRight).toFloat()
        val height = (root.height - root.paddingBottom).toFloat()
        val top = binding.statusStrip.height + m
        return android.graphics.RectF(m, top, (width - key.width - m).coerceAtLeast(m), (height - bottomInset - key.height - m).coerceAtLeast(top))
    }

    /** Puts the key at its kept side and height (the end side, a little below the middle at first). */
    private fun placeKey(animate: Boolean) {
        val b = keyBounds()
        val x = if (keyPrefs.getBoolean(KEY_START, false)) b.left else b.right
        val y = b.top + keyPrefs.getFloat(KEY_Y, 0.62f).coerceIn(0f, 1f) * (b.bottom - b.top)
        val key = binding.dockKey
        if (animate) {
            key.animate().translationX(x).translationY(y).scaleX(1f).scaleY(1f).setDuration(260)
                .setInterpolator(android.view.animation.OvershootInterpolator(1.1f)).start()
        } else {
            key.translationX = x
            key.translationY = y
        }
    }

    /** A dropped key settles against the nearer side, and keeps that side and height. */
    private fun snapKey() {
        keyDragging = false
        val b = keyBounds()
        val key = binding.dockKey
        val centre = key.translationX + key.width / 2f
        val start = centre < binding.root.width / 2f
        val y = key.translationY.coerceIn(b.top, b.bottom)
        val fraction = if (b.bottom > b.top) (y - b.top) / (b.bottom - b.top) else 0f
        keyPrefs.edit().putBoolean(KEY_START, start).putFloat(KEY_Y, fraction).apply()
        placeKey(animate = true)
        wakeKey()
    }

    // endregion

    /** A new page or another tab: what covered the old one no longer counts. */
    private fun resetAside() {
        asideGen++
        ui.removeCallbacks(asidePoll)
        asideOverride = false
        if (pageAside && !dockMinimized) {
            pageAside = false
            drawChrome()
            updateDockKey()
        }
    }

    private fun lerp(a: Float, b: Float, t: Float) = a + (b - a) * t

    private fun smooth(from: Float, to: Float, t: Float): Float {
        val x = ((t - from) / (to - from)).coerceIn(0f, 1f)
        return x * x * (3f - 2f * x)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private inner class PageClient(private val tab: Tab) : WebViewClient() {
        // Without this the whole app is ended with the page process.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === tab.webView) revive(tab, detail.didCrash()) else view.destroy()
            return true
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (!AddressInput.isWebUrl(uri.toString())) {
                if (!request.isForMainFrame && AddressInput.loadsInFrame(uri.scheme)) return false
                // A redirect right after a tap still counts, but only for the page itself.
                val recentTap = request.isForMainFrame && tab === active &&
                    SystemClock.elapsedRealtime() - lastPageTapAt <= POPUP_GESTURE_WINDOW_MS
                return openExternally(tab, uri, request.hasGesture() || recentTap)
            }
            // Tracking parameters and HTTPS-first, for links the page opens (see NavigationRules).
            if (request.isForMainFrame && request.method.equals("GET", ignoreCase = true)) {
                rules.rewrite(uri.toString())?.let { next ->
                    view.loadUrl(next)
                    return true
                }
            }
            return false
        }

        override fun onPageCommitVisible(view: WebView, url: String?) {
            rules.upgradeSucceeded(url)
            hideCookieBanners(tab)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
            if (!request.isForMainFrame) return
            rules.fallback(request.url.toString())?.let { http -> view.post { view.loadUrl(http) } }
        }

        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: android.webkit.SslErrorHandler, error: android.net.http.SslError) {
            // The certificate is never accepted. Only a page we upgraded to HTTPS goes back to the
            // http:// address that was asked for.
            handler.cancel()
            rules.fallback(error.url)?.let { http -> view.post { view.loadUrl(http) } }
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (!request.isForMainFrame || (response.statusCode != 404 && response.statusCode != 410)) return
            val url = request.url.toString()
            if (request.url.host.equals("web.archive.org", ignoreCase = true)) return
            view.post {
                if (tab !== active) return@post
                notify(getString(R.string.page_missing, response.statusCode), R.string.open_archive) {
                    tab.webView.loadUrl(NavigationRules.waybackUrl(url))
                }
            }
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            blocker.intercept(request, tab.pageHost)

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            tab.url = url.orEmpty()
            tab.pageHost = url?.toUri()?.host?.lowercase()
            tab.progress = 0
            if (tab.start) setStart(tab, false)
            if (tab === active) {
                resetAside()
                setChromeHidden(false)
                showAddress(url)
                setLoading(true, 0)
                updateNavigation()
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            hideCookieBanners(tab)
            tab.url = url.orEmpty()
            tab.progress = 100
            view.title?.let { tab.title = it }
            if (!tab.isPrivate) history.updateTitle(tab.url, tab.title)
            saveTabs()
            tab.pendingAsk?.takeIf { url == PageTools.ASK_URL }?.let { stageAsk(tab, it, attempt = 0) }
            if (tab === active) {
                showAddress(url)
                setLoading(false, 100)
                updateNavigation()
                // Banners and sheets often arrive after the page itself.
                ASIDE_AFTER_LOAD_MS.forEach(::checkAside)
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
            // Pages may open a tab from a direct tap or an async OAuth/3DS callback right after a tap.
            val recentTap = tab === active && SystemClock.elapsedRealtime() - lastPageTapAt <= POPUP_GESTURE_WINDOW_MS
            if (!isUserGesture && !recentTap) return false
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
            if (tab !== active) {
                request.deny()
                return
            }
            sitePermissions.onPermissionRequest(request, tab.isPrivate)
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            sitePermissions.onPermissionRequestCanceled(request)
        }

        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams,
        ): Boolean {
            fileChooserCallback?.onReceiveValue(null)
            fileChooserCallback = filePathCallback
            sitePermissions.prepareFileChooser(fileChooserParams) { intent ->
                try {
                    fileChooser.launch(intent)
                } catch (_: ActivityNotFoundException) {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = null
                }
            }
            return true
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (fullscreenView != null) {
                callback.onCustomViewHidden()
                return
            }
            fullscreenView = view
            updateDockKey()
            fullscreenCallback = callback
            orientationBeforeFullscreen = requestedOrientation
            FullscreenOrientationPolicy.enterOrientation(isInPictureInPictureMode)?.let {
                requestedOrientation = it
            }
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
        sheet.action(R.drawable.ic_copy, getString(R.string.copy_address)) { copyText(url, R.string.address_copied) }
        sheet.action(R.drawable.ic_share, getString(R.string.share_link)) { share(url, tab.title) }
        sheet.show()
    }

    /** Everything else Surf can do with the page and the app, behind the ⋮ button. */
    private fun showMoreMenu() {
        val tab = active
        val onPage = tab != null && !tab.start && AddressInput.isWebUrl(tab.displayUrl)
        val sheet = Sheet(this)
        sheet.title(getString(R.string.app_name))
        val update = updateChecker.latest?.takeIf { it.available }
        if (update != null) {
            sheet.action(
                R.drawable.ic_download,
                getString(R.string.update_available_title, update.latestVersion),
                update.notesFor(AppLanguage.activeLanguageCode())
                    .ifBlank { getString(R.string.update_available_body) },
            ) {
                openTab(update.url)
            }
        }
        if (onPage && tab != null) {
            sheet.subtitle(shortUrl(tab.displayUrl))
            sheet.tiles(
                Sheet.Tile(R.drawable.ic_private, getString(R.string.tile_private)) { openTab(null, isPrivate = true); focusAddress() },
                Sheet.Tile(R.drawable.ic_article, getString(R.string.tile_reader)) { openReader(tab) },
                Sheet.Tile(R.drawable.ic_sparkle, getString(R.string.ask_surf)) {
                    readSelection(tab) { sel ->
                        if (sel.isNotBlank()) {
                            askSurfOrCustomAi(tab, "selection", sel)
                        } else {
                            askSurfPageOrCustomAi(tab)
                        }
                    }
                },
                Sheet.Tile(R.drawable.ic_cut, getString(R.string.tile_clip)) { clipMenu(tab) },
            )
        } else {
            sheet.action(R.drawable.ic_private, getString(R.string.new_private_tab)) { openTab(null, isPrivate = true); focusAddress() }
        }
        if (onPage && tab != null) {
            sheet.action(R.drawable.ic_copy, getString(R.string.copy_address)) { copyText(tab.displayUrl, R.string.address_copied) }
            sheet.action(R.drawable.ic_article, getString(R.string.copy_citation)) { showCitationPicker(tab) }
            if (account.signedIn) {
                sheet.action(R.drawable.ic_desktop, getString(R.string.send_to_desktop)) {
                    sync.sendTabToDesktop(tab.title, tab.displayUrl) { outcome ->
                        val msg = when (outcome) {
                            SyncEngine.Outcome.OK -> getString(R.string.sent_to_desktop)
                            SyncEngine.Outcome.NO_CLOUD_STATE -> getString(R.string.send_to_desktop_need_sync)
                            SyncEngine.Outcome.LOCKED -> getString(R.string.sync_locked)
                            SyncEngine.Outcome.OFFLINE -> getString(R.string.sync_offline)
                            else -> getString(R.string.sync_failed)
                        }
                        notify(msg)
                    }
                }
            }
            sheet.action(R.drawable.ic_inbox, getString(R.string.action_save)) { showSaveMenu() }
        }
        sheet.divider()
        sheet.action(R.drawable.ic_qr_code, getString(R.string.scan_qr)) { openQrScanner() }
        sheet.action(R.drawable.ic_bookmark, getString(R.string.marks)) { marks.show() }
        sheet.action(R.drawable.ic_folder, getString(R.string.collections)) { collections.show() }
        sheet.action(R.drawable.ic_book, getString(R.string.notebooks)) { notebooks.show() }
        sheet.action(R.drawable.ic_history, getString(R.string.history)) { showHistory() }
        sheet.action(R.drawable.ic_download, getString(R.string.downloads)) { showDownloads() }
        if (onPage && tab != null) {
            sheet.divider()
            pageToolActions(sheet, tab)
        }
        sheet.divider()
        val host = tab?.pageHost?.takeIf { onPage }
        if (host != null && blocker.enabled) {
            val allowed = blocker.isAllowed(host)
            sheet.action(
                R.drawable.ic_shield,
                getString(if (allowed) R.string.blocker_broken_site_resume else R.string.blocker_broken_site_pause),
                host.removePrefix("www."),
            ) {
                val allow = !blocker.isAllowed(host)
                blocker.setAllowed(host, allow)
                notify(getString(if (allow) R.string.blocker_paused_for else R.string.blocker_resumed_for, host.removePrefix("www.")))
                tab.webView.reload()
            }
        }
        sheet.action(R.drawable.ic_settings, getString(R.string.settings), getString(R.string.settings_hint)) { showSettings() }
        sheet.show()
    }

    private fun showSearchEnginePicker() {
        val engines = AddressInput.SearchEngine.entries
        val usingCustom = AddressInput.isUsingCustomEngine()
        val sheet = Sheet(this)
        sheet.title(getString(R.string.search_engine))
        for (engine in engines) {
            val activeMark = if (!usingCustom && engine == AddressInput.activeEngine) "✓" else null
            sheet.action(R.drawable.ic_search, engine.label, activeMark) {
                AddressInput.setSearchEngine(this, engine)
                notify(getString(R.string.search_engine_changed, engine.label))
            }
        }
        sheet.action(
            R.drawable.ic_globe,
            getString(R.string.custom_search_engine),
            if (usingCustom) "✓ ${AddressInput.activeEngineLabel(this)}" else null,
        ) {
            askCustomSearchEngine()
        }
        sheet.show()
    }

    private fun askCustomSearchEngine() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
        }
        val nameInput = EditText(this).apply {
            hint = getString(R.string.custom_search_name_hint)
            setText(AddressInput.customEngineName.orEmpty())
            inputType = InputType.TYPE_CLASS_TEXT
        }
        val urlInput = EditText(this).apply {
            hint = getString(R.string.custom_search_url_hint)
            setText(AddressInput.customEngineTemplate.orEmpty())
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        box.addView(nameInput)
        box.addView(urlInput)
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.custom_search_engine)
            .setView(box)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_save_short) { _, _ ->
                val name = nameInput.text?.toString().orEmpty()
                val tpl = urlInput.text?.toString().orEmpty()
                if (AddressInput.setCustomSearchEngine(this, name, tpl)) {
                    notify(getString(R.string.search_engine_changed, AddressInput.activeEngineLabel(this)))
                } else {
                    notify(getString(R.string.custom_search_invalid))
                }
            }
            .show()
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

    private fun bindDumpListSelector(view: DialogNoteBinding, show: Boolean) {
        if (!show) {
            view.dumpListLayout.visibility = View.GONE
            return
        }
        view.dumpListLayout.visibility = View.VISIBLE
        val inboxLabel = getString(R.string.dump_list_inbox)
        view.dumpList.setAdapter(
            android.widget.ArrayAdapter(this, android.R.layout.simple_dropdown_item_1line, listOf(inboxLabel)),
        )
        bridge.dumpOptions { read ->
            if (read is NitorelBridge.Read.Ok && view.dumpList.isAttachedToWindow) {
                val options = listOf(inboxLabel) + read.value
                view.dumpList.setAdapter(
                    android.widget.ArrayAdapter(this, android.R.layout.simple_dropdown_item_1line, options),
                )
            }
        }
    }

    private fun selectedDumpList(view: DialogNoteBinding): String? {
        val raw = view.dumpList.text?.toString()?.trim().orEmpty()
        if (raw.isEmpty() || raw.equals(getString(R.string.dump_list_inbox), ignoreCase = true)) return null
        return raw
    }

    /** A note with no page behind it (start page, the "Note to Dump" shortcut). */
    private fun askFreeNote(toDay: Boolean) {
        val view = DialogNoteBinding.inflate(layoutInflater)
        view.noteLayout.hint = getString(if (toDay) R.string.day_note_hint else R.string.dump_note_hint)
        bindDumpListSelector(view, show = !toDay)
        MaterialAlertDialogBuilder(this)
            .setTitle(if (toDay) R.string.add_to_day else R.string.dump_note_title)
            .setView(view.root)
            .setNegativeButton(R.string.action_cancel, null)
            .setNeutralButton(if (toDay) R.string.send_to_dump else R.string.add_to_day) { _, _ ->
                val text = view.note.text?.toString().orEmpty()
                if (text.isNotBlank()) {
                    if (toDay) sendToDump(NitorelBridge.withDumpList(text, selectedDumpList(view))) else sendToDay(text)
                }
            }
            .setPositiveButton(R.string.action_send) { _, _ ->
                val text = view.note.text?.toString().orEmpty()
                if (text.isNotBlank()) {
                    if (toDay) sendToDay(text) else sendToDump(NitorelBridge.withDumpList(text, selectedDumpList(view)))
                }
            }
            .show()
        view.note.requestFocus()
    }

    /** Asks what to send to Dump, starting from the selected text when there is some. */
    private fun askDumpNote(tab: Tab, selection: String) {
        val view = DialogNoteBinding.inflate(layoutInflater)
        view.noteLayout.hint = getString(R.string.dump_note_hint)
        bindDumpListSelector(view, show = true)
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
                sendToDump(NitorelBridge.withDumpList(note, selectedDumpList(view)))
            }
            .show()
    }

    private fun openQrScanner() {
        qrLauncher.launch(Intent(this, QrScannerActivity::class.java))
    }

    private fun handleQrResult(raw: String) {
        if (AddressInput.isWebUrl(raw)) {
            load(raw)
            return
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.qr_result_title)
            .setMessage(raw)
            .setNegativeButton(R.string.action_close, null)
            .setNeutralButton(R.string.send_to_dump) { _, _ -> sendToDump(raw) }
            .setPositiveButton(R.string.qr_search_web) { _, _ -> load(AddressInput.searchUrl(raw)) }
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
        override fun openCollections() = collections.show()
        override fun writeNote(toDay: Boolean) = askFreeNote(toDay)
        override fun scanQr() = openQrScanner()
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
        binding.dock.glass.source = glassSource
        binding.miniHost.glass.source = glassSource
    }

    private fun focusAddress() {
        if (pageAside) bringDockBack()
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
                            val name = PageTools.fileName(clip.title, getString(R.string.default_clip_filename)) + ".md"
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

    /** Writes the clip into the vault's `Marks/` folder (free with an account), never over an existing file. */
    private fun saveClipToVault(clip: Clip) {
        notify(getString(R.string.saving))
        val base = PageTools.fileName(clip.title, getString(R.string.default_clip_filename))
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

    // region Page tools (find, translate, desktop site, text size, home screen, print, site data)

    private fun pageToolActions(sheet: Sheet, tab: Tab) {
        val url = tab.displayUrl
        sheet.action(R.drawable.ic_search, getString(R.string.find_in_page)) {
            setChromeHidden(true)
            findBar.show(tab.webView, binding.statusStrip.layoutParams.height)
        }
        sheet.action(R.drawable.ic_translate, getString(R.string.translate_page), getString(R.string.translate_page_body)) {
            openTab(BrowserTools.translatedUrl(url), opener = tab, isPrivate = tab.isPrivate)
        }
        sheet.action(
            if (tab.desktop) R.drawable.ic_check_circle else R.drawable.ic_desktop,
            getString(R.string.desktop_site),
            if (tab.desktop) getString(R.string.desktop_site_on) else null,
        ) {
            tab.desktop = !tab.desktop
            BrowserTools.setDesktopMode(tab.webView, tab.desktop)
            tab.webView.reload()
        }
        sheet.action(
            R.drawable.ic_zoom_in,
            getString(R.string.text_size),
            getString(R.string.text_size_value, BrowserTools.textZoom(this)),
        ) { showTextSize() }
        sheet.action(R.drawable.ic_add_home, getString(R.string.add_to_home)) {
            if (!BrowserTools.pinShortcut(this, url, tab.title, favicons.get(url))) {
                notify(getString(R.string.add_to_home_unsupported))
            }
        }
        sheet.action(R.drawable.ic_print, getString(R.string.print_page)) { BrowserTools.print(this, tab.webView, tab.title) }
        val host = url.toUri().host?.removePrefix("www.")
        if (host != null) {
            sheet.action(R.drawable.ic_cleaning, getString(R.string.clear_site_data), host) {
                MaterialAlertDialogBuilder(this)
                    .setMessage(getString(R.string.clear_site_data_confirm, host))
                    .setNegativeButton(R.string.action_cancel, null)
                    .setPositiveButton(R.string.clear) { _, _ ->
                        sitePermissions.clearForUrl(url)
                        BrowserTools.clearSiteData(tab.webView, url) {
                            tab.webView.reload()
                            notify(getString(R.string.clear_site_data_done, host))
                        }
                    }
                    .show()
            }
        }
    }

    /** Hides consent windows of common cookie-banner providers while blocking is on for the site. */
    private fun hideCookieBanners(tab: Tab) {
        if (!blocker.enabled || !rules.hideCookieBanners || blocker.isAllowed(tab.pageHost) || blocker.isBuiltInExemptHost(tab.pageHost)) return
        if (!AddressInput.isWebUrl(tab.webView.url.orEmpty())) return
        tab.webView.evaluateJavascript(NavigationRules.COOKIE_BANNER_JS, null)
    }

    /** Everything that can be set in Surf, on one screen. */
    private fun showSettings() {
        settings?.dialog?.dismiss()
        settings = SettingsPanel(this) { buildSettings(this) }.also {
            it.render()
            it.show()
        }
    }

    private fun buildSettings(panel: SettingsPanel) = with(panel) {
        /** Opens a page from the settings: the screen closes, or it would cover the tab. */
        fun open(url: String) {
            dialog.dismiss()
            openTab(url)
        }

        section(getString(R.string.settings_section_nitorel))
        link(
            getString(R.string.nitorel_account),
            account.email.takeIf { account.signedIn } ?: getString(R.string.settings_account_none),
        ) { showAccount() }

        section(getString(R.string.settings_section_general))
        link(getString(R.string.language), getString(AppLanguage.current(this@MainActivity).label)) { showLanguagePicker() }
        link(getString(R.string.appearance), getString(Appearance.current(this@MainActivity).label)) { showAppearance() }
        link(getString(R.string.theme_palette), getString(Appearance.currentPalette(this@MainActivity).label)) { showThemePalettePicker() }
        link(
            getString(R.string.accent_color),
            Appearance.accentLabel(this@MainActivity),
        ) { showAccentColorPicker() }
        link(getString(R.string.text_size), getString(R.string.text_size_value, BrowserTools.textZoom(this@MainActivity))) { showTextSize() }
        link(
            getString(R.string.default_browser),
            getString(if (isDefaultBrowser()) R.string.default_browser_yes else R.string.default_browser_no),
        ) { askDefault() }
        link(getString(R.string.intro_tour), getString(R.string.intro_tour_body)) {
            dialog.dismiss()
            showWelcomeIntroTour(replay = true)
        }
        link(getString(R.string.settings_bundle), getString(R.string.settings_bundle_body)) { showSettingsBundleMenu() }

        section(getString(R.string.settings_section_search))
        link(getString(R.string.search_engine), AddressInput.activeEngineLabel(this@MainActivity)) { showSearchEnginePicker() }
        link(
            getString(R.string.search_bangs),
            getString(R.string.search_bangs_value, AddressInput.BUILT_IN_BANGS.size, AddressInput.customBangs.size),
        ) { showSearchBangsManager() }
        toggle(R.string.search_suggestions, R.string.search_suggestions_body, searchSuggest.isEnabled(this@MainActivity)) { on ->
            searchSuggest.setEnabled(this@MainActivity, on)
        }

        section(getString(R.string.settings_section_ai))
        toggle(R.string.ai_server_enable, R.string.ai_server_enable_body, OpenAiClient.isEnabled(this@MainActivity)) { on ->
            if (on && !OpenAiClient.isConfigured(this@MainActivity)) {
                showAiServerConfigDialog()
            } else {
                OpenAiClient.saveConfig(
                    this@MainActivity,
                    enabled = on,
                    baseUrlRaw = OpenAiClient.baseUrl(this@MainActivity),
                    modelRaw = OpenAiClient.model(this@MainActivity),
                )
                render()
            }
        }
        val aiSummaryValue = if (OpenAiClient.isConfigured(this@MainActivity)) {
            "${OpenAiClient.model(this@MainActivity)} · ${OpenAiClient.baseUrl(this@MainActivity)}"
        } else {
            getString(R.string.ai_server_default)
        }
        link(getString(R.string.ai_server_title), aiSummaryValue) { showAiServerConfigDialog() }
        val aiProfiles = OpenAiClient.listProfiles(this@MainActivity)
        if (aiProfiles.isNotEmpty()) {
            link(
                getString(R.string.ai_server_profiles),
                getString(R.string.ai_server_profiles_count, aiProfiles.size),
            ) { showAiProfilesPicker() }
        }

        section(getString(R.string.privacy_security))
        toggle(R.string.blocker_title, R.string.blocker_body, blocker.enabled) { on ->
            blocker.enabled = on
            active?.takeIf { !it.start }?.webView?.reload()
        }
        toggle(R.string.https_first, R.string.https_first_body, rules.httpsFirst) { on -> rules.httpsFirst = on }
        toggle(R.string.strip_tracking, R.string.strip_tracking_body, rules.stripTracking) { on -> rules.stripTracking = on }
        toggle(R.string.hide_cookie_banners, R.string.hide_cookie_banners_body, rules.hideCookieBanners) { on -> rules.hideCookieBanners = on }
        toggle(R.string.third_party_cookies, R.string.third_party_cookies_body, rules.thirdPartyCookies) { on ->
            rules.thirdPartyCookies = on
            val cookies = CookieManager.getInstance()
            tabs.forEach { cookies.setAcceptThirdPartyCookies(it.webView, on) }
        }
        note(getString(R.string.safe_browsing_note))

        section(getString(R.string.settings_section_data))
        link(getString(R.string.clear_history_title)) {
            confirmClear(R.string.clear_history_confirm, R.string.history_cleared) { history.clear() }
        }
        link(getString(R.string.clear_all_site_data), getString(R.string.clear_all_site_data_body)) {
            confirmClear(R.string.clear_all_site_data_confirm, R.string.all_site_data_cleared, ::clearAllSiteData)
        }
        if (sitePermissions.hasRememberedGrants()) {
            link(getString(R.string.clear_site_permissions)) {
                sitePermissions.clearAll()
                render()
                notify(getString(R.string.site_permissions_cleared))
            }
        }

        section(getString(R.string.settings_section_about))
        val update = updateChecker.latest?.takeIf { it.available }
        if (update != null) {
            link(
                getString(R.string.update_available_title, update.latestVersion),
                update.notesFor(AppLanguage.activeLanguageCode())
                    .ifBlank { getString(R.string.update_available_body) },
            ) { open(update.url) }
        }
        link(getString(R.string.check_updates), getString(R.string.version_line, BuildConfig.VERSION_NAME)) {
            updateChecker.check(force = true) { info ->
                if (isFinishing || isDestroyed) return@check
                if (showing) render()
                notify(
                    when {
                        info == null -> getString(R.string.update_check_failed)
                        info.available -> getString(R.string.update_available_title, info.latestVersion)
                        else -> getString(R.string.up_to_date)
                    },
                )
            }
        }
        link(getString(R.string.website), "nitorel.surf") { open(SITE_URL) }
        link(getString(R.string.source_code), getString(R.string.source_code_body)) { open(REPO_URL) }
    }

    private fun confirmClear(question: Int, done: Int, clear: () -> Unit) {
        MaterialAlertDialogBuilder(this)
            .setMessage(question)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.clear) { _, _ ->
                clear()
                notify(getString(done))
            }
            .show()
    }

    /** Cookies, stored data and the cache of normal tabs; private tabs have their own profile. */
    private fun clearAllSiteData() {
        CookieManager.getInstance().run {
            removeAllCookies(null)
            flush()
        }
        WebStorage.getInstance().deleteAllData()
        tabs.firstOrNull { !it.isPrivate }?.webView?.clearCache(true)
    }

    private fun showTextSize() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.text_size))
        val current = BrowserTools.textZoom(this)
        BrowserTools.TEXT_ZOOMS.forEach { zoom ->
            sheet.action(
                if (zoom == current) R.drawable.ic_check_circle else R.drawable.ic_zoom_in,
                getString(R.string.text_size_value, zoom),
            ) {
                BrowserTools.setTextZoom(this, zoom)
                tabs.forEach { it.webView.settings.textZoom = zoom }
            }
        }
        sheet.show()
    }

    private fun showDownloads() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.downloads))
        sheet.headerView(
            com.google.android.material.button.MaterialButton(sheet.context, null, com.google.android.material.R.attr.materialButtonTonalStyle).apply {
                setText(R.string.downloads_open_folder)
                setOnClickListener {
                    sheet.dismiss()
                    downloads.openSystemList()
                }
            },
        )
        val items = downloads.recent()
        if (items.isEmpty()) sheet.message(getString(R.string.downloads_empty))
        items.forEach { item ->
            var row: ItemTabBinding? = null
            row = sheet.row(item.title, downloads.describe(item), onRemove = {
                downloads.remove(item)
                row?.root?.isVisible = false
                notify(getString(R.string.download_removed))
            }) {
                if (!downloads.open(item)) notify(getString(R.string.download_cant_open))
            }
        }
        sheet.show()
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

    private fun showLanguagePicker() {
        languageSheet?.dismiss()
        val sheet = Sheet(this)
        sheet.title(getString(R.string.language))
        val chosen = AppLanguage.current(this)
        AppLanguage.Mode.entries.forEach { mode ->
            sheet.action(
                if (mode == chosen) R.drawable.ic_check_circle else R.drawable.ic_translate,
                getString(mode.label),
                if (mode == AppLanguage.Mode.SYSTEM) getString(R.string.language_system_body) else null,
            ) {
                if (mode != chosen || !AppLanguage.hasBeenSelected(this)) {
                    AppLanguage.set(this, mode)
                }
            }
        }
        sheet.dialog.setOnDismissListener { if (languageSheet === sheet.dialog) languageSheet = null }
        languageSheet = sheet.dialog
        sheet.show()
    }

    /** First-run bilingual language prompt shown once on fresh install. */
    private fun showFirstRunLanguagePrompt() {
        if (isFinishing || isDestroyed || AppLanguage.hasBeenSelected(this)) return
        languageSheet?.dismiss()
        val sheet = Sheet(this)
        sheet.title(getString(R.string.language_setup_title))
        sheet.message(getString(R.string.language_setup_body))
        val highlight = AppLanguage.defaultHighlightFor()
        val order = if (highlight == AppLanguage.Mode.TR) {
            listOf(AppLanguage.Mode.TR, AppLanguage.Mode.EN)
        } else {
            listOf(AppLanguage.Mode.EN, AppLanguage.Mode.TR)
        }
        order.forEach { mode ->
            val subtitle = when (mode) {
                AppLanguage.Mode.TR -> getString(R.string.language_setup_turkish_subtitle)
                AppLanguage.Mode.EN -> getString(R.string.language_setup_english_subtitle)
                AppLanguage.Mode.SYSTEM -> getString(R.string.language_setup_system_body)
            }
            sheet.action(
                if (mode == highlight) R.drawable.ic_check_circle else R.drawable.ic_translate,
                getString(mode.label),
                subtitle,
            ) {
                val previous = AppLanguage.current(this)
                AppLanguage.set(this, mode)
                if (mode == previous && !Appearance.isIntroCompleted(this)) {
                    binding.root.postDelayed({ showWelcomeIntroTour(replay = false) }, 350)
                }
            }
        }
        sheet.divider()
        sheet.action(
            R.drawable.ic_globe,
            getString(R.string.language_setup_system),
            getString(R.string.language_setup_system_body),
        ) {
            val previous = AppLanguage.current(this)
            AppLanguage.set(this, AppLanguage.Mode.SYSTEM)
            if (previous == AppLanguage.Mode.SYSTEM && !Appearance.isIntroCompleted(this)) {
                binding.root.postDelayed({ showWelcomeIntroTour(replay = false) }, 350)
            }
        }
        sheet.dialog.setOnCancelListener {
            AppLanguage.markPrompted(this)
            if (!Appearance.isIntroCompleted(this)) {
                binding.root.postDelayed({ showWelcomeIntroTour(replay = false) }, 350)
            }
        }
        sheet.dialog.setOnDismissListener { if (languageSheet === sheet.dialog) languageSheet = null }
        languageSheet = sheet.dialog
        sheet.show()
    }

    private fun applyThemePaletteColors() {
        val colors = Appearance.resolvedColors(this)
        val dark = Appearance.isDarkActive(this)
        val shadowColor = if (dark) 0xFF090806.toInt() else colors.ink
        val strokeColor = if (dark) colors.dot else colors.ink
        binding.root.setBackgroundColor(colors.bg)
        binding.statusStrip.setBackgroundColor(colors.bg)
        binding.progress.setIndicatorColor(colors.accent)
        binding.tabCount.setTextColor(Appearance.contrastInk(colors.accent))
        binding.tabCount.background = android.graphics.drawable.GradientDrawable().apply {
            setColor(colors.accent)
            setStroke(dp(1) + dp(1) / 2, strokeColor)
            cornerRadius = dp(7).toFloat()
        }
        val dockBg = android.graphics.drawable.LayerDrawable(
            arrayOf(
                android.graphics.drawable.GradientDrawable().apply {
                    setColor(shadowColor)
                    cornerRadius = dp(26).toFloat()
                },
                android.graphics.drawable.GradientDrawable().apply {
                    setColor(colors.surface)
                    setStroke(dp(1) + dp(1) / 2, strokeColor)
                    cornerRadius = dp(26).toFloat()
                },
            ),
        ).apply {
            setLayerInset(0, dp(3), dp(3), 0, 0)
            setLayerInset(1, 0, 0, dp(3), dp(3))
        }
        binding.dock.background = dockBg
        binding.address.setTextColor(colors.ink)
        binding.address.setHintTextColor(colors.muted)
        binding.address.background = android.graphics.drawable.GradientDrawable().apply {
            setColor(colors.bg)
            setStroke(dp(1), strokeColor)
            cornerRadius = dp(18).toFloat()
        }
        binding.miniHost.setTextColor(colors.ink)
        binding.miniHost.background = android.graphics.drawable.LayerDrawable(
            arrayOf(
                android.graphics.drawable.GradientDrawable().apply {
                    setColor(shadowColor)
                    cornerRadius = dp(999).toFloat()
                },
                android.graphics.drawable.GradientDrawable().apply {
                    setColor(colors.surface)
                    setStroke(dp(1) + dp(1) / 2, strokeColor)
                    cornerRadius = dp(999).toFloat()
                },
            ),
        ).apply {
            setLayerInset(0, dp(3), dp(3), 0, 0)
            setLayerInset(1, 0, 0, dp(3), dp(3))
        }
        if (::startPage.isInitialized) startPage.render()
        settings?.takeIf { it.showing }?.render()
    }

    private fun showThemePalettePicker() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.theme_palette))
        val current = Appearance.currentPalette(this)
        Appearance.ThemePalette.entries.forEach { palette ->
            val preview = Appearance.previewColorsFor(this, palette)
            sheet.swatchAction(
                swatchColor = preview.bg,
                strokeColor = preview.ink,
                title = getString(palette.label),
                selected = palette == current,
                previewDots = listOf(preview.bg, preview.surface, preview.accent),
            ) {
                Appearance.setPalette(this, palette)
                applyThemePaletteColors()
            }
        }
        sheet.show()
    }

    private fun showAccentColorPicker() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.accent_color))
        val current = Appearance.currentAccentHex(this)
        val paletteDefault = Appearance.previewColorsFor(this, Appearance.currentPalette(this))
        sheet.swatchAction(
            swatchColor = paletteDefault.accent,
            strokeColor = paletteDefault.ink,
            title = getString(R.string.accent_color_reset),
            subtitle = getString(R.string.accent_color_default),
            selected = current.isEmpty(),
        ) {
            Appearance.setAccentHex(this, "")
            applyThemePaletteColors()
            notify(getString(R.string.accent_color_saved))
        }
        sheet.divider()
        Appearance.ACCENT_OPTIONS.forEach { swatch ->
            sheet.swatchAction(
                swatchColor = swatch.color,
                strokeColor = paletteDefault.ink,
                title = getString(swatch.label),
                subtitle = swatch.hex.uppercase(),
                selected = current.equals(swatch.hex, ignoreCase = true),
            ) {
                Appearance.setAccentHex(this, swatch.hex)
                applyThemePaletteColors()
                notify(getString(R.string.accent_color_saved))
            }
        }
        sheet.divider()
        sheet.action(R.drawable.ic_add, getString(R.string.accent_color_hint)) {
            val input = EditText(this).apply {
                hint = "#2563eb"
                setText(current)
                inputType = InputType.TYPE_CLASS_TEXT
            }
            val box = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(20), dp(12), dp(20), dp(4))
                addView(input)
            }
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.accent_color)
                .setView(box)
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton(R.string.action_save_short) { _, _ ->
                    val hex = Appearance.sanitizeAccentHex(input.text?.toString())
                    if (hex.isNotEmpty()) {
                        Appearance.setAccentHex(this, hex)
                        applyThemePaletteColors()
                        notify(getString(R.string.accent_color_saved))
                    }
                }
                .show()
        }
        sheet.show()
    }

    private fun showWelcomeIntroTour(replay: Boolean, step: Int = 0) {
        if (isFinishing || isDestroyed) return
        val titles = listOf(R.string.intro_step1_title, R.string.intro_step2_title, R.string.intro_step3_title)
        val bodies = listOf(R.string.intro_step1_body, R.string.intro_step2_body, R.string.intro_step3_body)
        val idx = step.coerceIn(0, titles.lastIndex)
        val isLast = idx == titles.lastIndex
        val builder = MaterialAlertDialogBuilder(this)
            .setTitle("${idx + 1}/3 · ${getString(titles[idx])}")
            .setMessage(bodies[idx])
            .setNegativeButton(R.string.action_cancel) { _, _ ->
                if (!replay) Appearance.setIntroCompleted(this, true)
            }
            .setPositiveButton(if (isLast) R.string.intro_done else R.string.intro_next) { _, _ ->
                if (isLast) {
                    Appearance.setIntroCompleted(this, true)
                    if (!replay) binding.root.postDelayed({ maybeAskDefault() }, 1_000)
                } else {
                    showWelcomeIntroTour(replay, idx + 1)
                }
            }
        builder.setOnCancelListener {
            if (!replay) Appearance.setIntroCompleted(this, true)
        }
        builder.show()
    }

    private fun showSearchBangsManager() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.search_bangs))
        sheet.action(R.drawable.ic_add, getString(R.string.search_bangs_add)) { showAddCustomBangDialog() }
        sheet.divider()
        AddressInput.CUSTOM_BANG_PRESETS.forEach { preset ->
            val exists = AddressInput.customBangs.any { it.shortcut == preset.shortcut }
            sheet.action(
                if (exists) R.drawable.ic_check_circle else R.drawable.ic_flash,
                "@${preset.shortcut} · ${preset.name}",
                preset.template,
            ) {
                if (exists) {
                    AddressInput.removeCustomBang(this, preset.shortcut)
                    notify(getString(R.string.search_bangs_removed, preset.shortcut))
                } else if (AddressInput.addCustomBang(this, preset.shortcut, preset.name, preset.template)) {
                    notify(getString(R.string.search_bangs_added, preset.shortcut))
                }
                settings?.takeIf { it.showing }?.render()
            }
        }
        val extra = AddressInput.customBangs.filter { b -> AddressInput.CUSTOM_BANG_PRESETS.none { it.shortcut == b.shortcut } }
        if (extra.isNotEmpty()) {
            sheet.divider()
            extra.forEach { bang ->
                sheet.action(R.drawable.ic_remove, "@${bang.shortcut} · ${bang.name}", bang.template) {
                    AddressInput.removeCustomBang(this, bang.shortcut)
                    notify(getString(R.string.search_bangs_removed, bang.shortcut))
                    settings?.takeIf { it.showing }?.render()
                }
            }
        }
        sheet.divider()
        AddressInput.BUILT_IN_BANGS.take(8).forEach { b ->
            sheet.action(R.drawable.ic_search, "@${b.shortcut} · ${b.name}", b.template) {
                binding.address.setText("@${b.shortcut} ")
                binding.address.setSelection(binding.address.text.length)
                focusAddress()
            }
        }
        sheet.show()
    }

    private fun showAddCustomBangDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
        }
        val shortcutInput = EditText(this).apply {
            hint = getString(R.string.search_bangs_shortcut_hint)
            inputType = InputType.TYPE_CLASS_TEXT
        }
        val nameInput = EditText(this).apply {
            hint = getString(R.string.search_bangs_name_hint)
            inputType = InputType.TYPE_CLASS_TEXT
        }
        val templateInput = EditText(this).apply {
            hint = getString(R.string.search_bangs_template_hint)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        box.addView(shortcutInput)
        box.addView(nameInput)
        box.addView(templateInput)
        val scroll = androidx.core.widget.NestedScrollView(this).apply { addView(box) }
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.search_bangs_add)
            .setView(scroll)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_save_short) { _, _ ->
                val sc = shortcutInput.text?.toString().orEmpty().trim().lowercase().trimStart('@', '!')
                val nm = nameInput.text?.toString().orEmpty()
                val tpl = templateInput.text?.toString().orEmpty()
                if (AddressInput.addCustomBang(this, sc, nm, tpl)) {
                    notify(getString(R.string.search_bangs_added, sc))
                    settings?.takeIf { it.showing }?.render()
                } else {
                    notify(getString(R.string.search_bangs_invalid))
                }
            }
            .show()
    }

    private fun showAiServerConfigDialog(preset: OpenAiClient.Preset? = null) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
        }
        val presetsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, 0, 0, dp(8))
        }
        val urlInput = EditText(this).apply {
            hint = getString(R.string.ai_server_url_hint)
            setText(preset?.baseUrl ?: OpenAiClient.baseUrl(this@MainActivity))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        val modelInput = EditText(this).apply {
            hint = getString(R.string.ai_server_model_hint)
            setText(preset?.sampleModel ?: OpenAiClient.model(this@MainActivity))
            inputType = InputType.TYPE_CLASS_TEXT
        }
        val keyInput = EditText(this).apply {
            hint = getString(R.string.ai_server_key_hint)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val profileNameInput = EditText(this).apply {
            hint = getString(R.string.ai_server_profile_name_hint)
            inputType = InputType.TYPE_CLASS_TEXT
        }
        OpenAiClient.PRESETS.forEach { p ->
            presetsRow.addView(
                MaterialButton(this, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
                    text = p.id.replaceFirstChar { it.uppercase() }
                    textSize = 11f
                    setPadding(dp(8), 0, dp(8), 0)
                    setOnClickListener {
                        urlInput.setText(p.baseUrl)
                        modelInput.setText(p.sampleModel)
                        if (profileNameInput.text.isNullOrBlank()) profileNameInput.setText(p.label)
                    }
                },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = dp(4)
                },
            )
        }
        box.addView(presetsRow)
        box.addView(urlInput)
        box.addView(modelInput)
        box.addView(keyInput)
        box.addView(profileNameInput)
        val scroll = androidx.core.widget.NestedScrollView(this).apply { addView(box) }

        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.ai_server_title)
            .setView(scroll)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_save_short) { _, _ ->
                val url = urlInput.text?.toString().orEmpty().trim()
                val model = modelInput.text?.toString().orEmpty().trim()
                val key = keyInput.text?.toString()?.trim().takeIf { !it.isNullOrEmpty() }
                val profileName = profileNameInput.text?.toString().orEmpty().trim()
                val ok = if (profileName.isNotEmpty()) {
                    OpenAiClient.upsertProfile(this, profileName, url, model, key)
                } else {
                    OpenAiClient.sanitizeBaseUrl(url) != null &&
                        model.isNotEmpty() &&
                        OpenAiClient.saveConfig(this, enabled = true, baseUrlRaw = url, modelRaw = model, apiKeyRaw = key)
                }
                if (ok) {
                    notify(getString(R.string.ai_server_saved))
                    settings?.takeIf { it.showing }?.render()
                } else {
                    notify(getString(R.string.ai_server_invalid))
                }
            }
            .show()
    }

    private fun showAiProfilesPicker() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.ai_server_profiles))
        val activeId = OpenAiClient.activeProfileId(this)
        OpenAiClient.listProfiles(this).forEach { profile ->
            sheet.action(
                if (profile.id == activeId) R.drawable.ic_check_circle else R.drawable.ic_sparkle,
                profile.name,
                "${profile.model} · ${profile.baseUrl}",
            ) {
                OpenAiClient.activateProfile(this, profile.id)
                notify(getString(R.string.ai_server_profile_switched, profile.name))
                settings?.takeIf { it.showing }?.render()
            }
        }
        sheet.divider()
        sheet.action(R.drawable.ic_add, getString(R.string.ai_server_title)) { showAiServerConfigDialog() }
        sheet.show()
    }

    private fun askSurfPageOrCustomAi(tab: Tab) {
        if (!OpenAiClient.isConfigured(this)) {
            askSurfPage(tab)
            return
        }
        PageTools.mainText(tab.webView) { text ->
            if (text.isBlank()) {
                notify(getString(R.string.no_page_text))
            } else {
                showCustomAiSummarySheet(tab, "page", text)
            }
        }
    }

    private fun askSurfOrCustomAi(tab: Tab, kind: String, text: String) {
        if (OpenAiClient.isConfigured(this)) {
            showCustomAiSummarySheet(tab, kind, text)
        } else {
            askSurf(kind, text)
        }
    }

    private fun showCustomAiSummarySheet(tab: Tab, kind: String, contentText: String) {
        val modelName = OpenAiClient.model(this).ifBlank { "AI" }
        val cancelled = java.util.concurrent.atomic.AtomicBoolean(false)
        val outputView = TextView(this).apply {
            text = getString(R.string.ai_summary_generating)
            textSize = 14f
            setTextIsSelectable(true)
            setPadding(dp(20), dp(12), dp(20), dp(12))
        }
        val scroll = androidx.core.widget.NestedScrollView(this).apply {
            addView(outputView)
        }
        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle(getString(R.string.ai_summary_title, modelName))
            .setView(scroll)
            .setNeutralButton(R.string.ai_summary_use_surf) { _, _ ->
                cancelled.set(true)
                askSurf(kind, contentText)
            }
            .setNegativeButton(R.string.action_cancel) { _, _ -> cancelled.set(true) }
            .setPositiveButton(R.string.ai_summary_copy) { _, _ ->
                copyText(outputView.text.toString(), R.string.ai_summary_copied)
            }
            .create()
        dialog.setOnDismissListener { cancelled.set(true) }
        dialog.show()

        val prompt = getString(R.string.ai_summary_prompt_brief)
        val sb = StringBuilder()
        Thread {
            val result = OpenAiClient.streamSummarize(
                context = applicationContext,
                kind = kind,
                title = tab.title,
                contentText = contentText,
                prompt = prompt,
                cancelled = cancelled,
            ) { chunk ->
                sb.append(chunk)
                val snapshot = sb.toString()
                runOnUiThread {
                    if (dialog.isShowing && !isDestroyed) {
                        outputView.text = snapshot
                    }
                }
            }
            runOnUiThread {
                if (!dialog.isShowing || isDestroyed) return@runOnUiThread
                when (result) {
                    is OpenAiClient.StreamResult.Ok -> outputView.text = result.text
                    is OpenAiClient.StreamResult.Error -> {
                        if (sb.isEmpty()) outputView.text = result.message
                    }
                }
            }
        }.start()
    }

    private fun showCitationPicker(tab: Tab) {
        readSelection(tab) { selection ->
            val input = CitationFormatter.Input(
                title = tab.title,
                url = tab.displayUrl,
                quote = selection,
                lang = AppLanguage.activeLanguageCode(),
            )
            val sheet = Sheet(this)
            sheet.title(getString(R.string.copy_citation))
            sheet.subtitle(shortUrl(tab.displayUrl))
            sheet.action(R.drawable.ic_article, getString(R.string.copy_citation_apa)) {
                val cited = CitationFormatter.format(CitationFormatter.Style.APA, input)
                copyText(cited, R.string.citation_copied)
            }
            sheet.action(R.drawable.ic_copy, getString(R.string.copy_citation_bibtex)) {
                val cited = CitationFormatter.format(CitationFormatter.Style.BIBTEX, input)
                copyText(cited, R.string.citation_copied)
            }
            sheet.action(R.drawable.ic_book, getString(R.string.copy_citation_footnote)) {
                val cited = CitationFormatter.format(CitationFormatter.Style.FOOTNOTE, input)
                copyText(cited, R.string.citation_copied)
            }
            sheet.show()
        }
    }

    private fun showSettingsBundleMenu() {
        val sheet = Sheet(this)
        sheet.title(getString(R.string.settings_bundle))
        sheet.action(R.drawable.ic_copy, getString(R.string.settings_bundle_export)) {
            val json = SettingsBundle.exportJson(this, blocker, rules)
            copyText(json, R.string.settings_bundle_exported)
        }
        sheet.action(R.drawable.ic_download, getString(R.string.settings_bundle_import)) {
            val input = EditText(this).apply {
                hint = getString(R.string.settings_bundle_import_hint)
                minLines = 5
                maxLines = 10
                gravity = Gravity.TOP or Gravity.START
            }
            val box = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(20), dp(12), dp(20), dp(4))
                addView(input)
            }
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.settings_bundle_import)
                .setView(box)
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton(R.string.action_save_short) { _, _ ->
                    val res = SettingsBundle.importJson(this, input.text?.toString().orEmpty(), blocker, rules)
                    if (res.ok) {
                        applyThemePaletteColors()
                        settings?.takeIf { it.showing }?.render()
                        notify(getString(R.string.settings_bundle_imported, res.appliedCount))
                    } else {
                        notify(getString(R.string.settings_bundle_invalid))
                    }
                }
                .show()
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
        if (!account.signedIn) {
            sheet.message(getString(R.string.account_explainer))
            sheet.row(getString(R.string.connect_account), getString(R.string.connect_account_hint)) {
                sheet.dismiss()
                account.signIn(this) { error -> onSignedIn(error) }
            }
            sheet.show()
            return
        }

        val head = ViewAccountHeadBinding.inflate(LayoutInflater.from(sheet.context), sheet.body, false)
        val email = account.email.orEmpty()
        head.accountAvatar.text = email.take(1).uppercase()
        head.accountEmail.text = email
        head.accountLastSync.text = if (sync.lastRun > 0) {
            val format = java.text.DateFormat.getDateTimeInstance(
                java.text.DateFormat.MEDIUM,
                java.text.DateFormat.SHORT,
                AppLanguage.activeLocale(),
            )
            getString(R.string.last_sync, format.format(java.util.Date(sync.lastRun)))
        } else {
            getString(R.string.never_synced)
        }
        head.accountSync.setOnClickListener {
            sheet.dismiss()
            notify(getString(R.string.syncing))
            sync.run(force = true) { reportSync(it, quiet = false) }
        }
        sheet.body.addView(head.root)

        sheet.section(getString(R.string.sync_section))
        val card = LinearLayout(sheet.context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.tab_row)
        }
        sheet.body.addView(card, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            topMargin = sheet.dp(6)
        })
        fun toggle(title: Int, subtitle: Int, checked: Boolean, onChange: (Boolean) -> Unit) {
            val row = ItemSwitchBinding.inflate(LayoutInflater.from(sheet.context), card, false)
            row.switchTitle.setText(title)
            row.switchSubtitle.setText(subtitle)
            row.switchControl.isChecked = checked
            row.switchControl.contentDescription = getString(title)
            row.switchControl.setOnCheckedChangeListener { _, on -> onChange(on) }
            row.root.setOnClickListener { row.switchControl.toggle() }
            card.addView(row.root)
        }
        toggle(R.string.collections, R.string.sync_collections_short, sync.collectionsEnabled) { on ->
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
        card.addView(
            View(sheet.context).apply { setBackgroundColor(ContextCompat.getColor(context, R.color.surf_line)) },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, sheet.dp(1)).apply {
                marginStart = sheet.dp(16)
                marginEnd = sheet.dp(16)
            },
        )
        toggle(R.string.notebooks, R.string.sync_vault_short, sync.vaultEnabled) { on ->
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
        sheet.row(getString(R.string.sync_passphrase), getString(R.string.sync_passphrase_hint)) {
            sheet.dismiss()
            askSyncPassphrase()
        }
        val disconnect = MaterialButton(sheet.context, null, android.R.attr.borderlessButtonStyle).apply {
            setText(R.string.disconnect_account)
            isAllCaps = false
            setTextColor(ContextCompat.getColor(context, R.color.surf_error))
            setOnClickListener {
                sheet.dismiss()
                account.signOut()
                sync.reset()
                notify(getString(R.string.disconnected))
            }
        }
        sheet.body.addView(disconnect, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            topMargin = sheet.dp(12)
        })
        sheet.show()
    }

    /** Stays open until the passphrase works, so a typo is fixed in place. */
    private fun askSyncPassphrase() {
        val view = DialogPassphraseBinding.inflate(layoutInflater)
        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle(R.string.sync_passphrase)
            .setView(view.root)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.sync_unlock, null)
            .create()
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE)
        dialog.show()
        val unlock = dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE)
        unlock.isEnabled = false
        view.passphraseInput.requestFocus()
        view.passphraseInput.doAfterTextChanged {
            view.passphraseLayout.error = null
            unlock.isEnabled = !it.isNullOrEmpty()
        }
        unlock.setOnClickListener {
            unlock.isEnabled = false
            unlock.setText(R.string.sync_unlocking)
            view.passphraseInput.isEnabled = false
            sync.unlock(view.passphraseInput.text.toString()) { result ->
                if (!dialog.isShowing) {
                    if (result == SyncEngine.Unlock.OK) sync.run(force = true) { reportSync(it, quiet = false) }
                    return@unlock
                }
                unlock.setText(R.string.sync_unlock)
                view.passphraseInput.isEnabled = true
                unlock.isEnabled = true
                when (result) {
                    SyncEngine.Unlock.OK -> {
                        dialog.dismiss()
                        sync.run(force = true) { reportSync(it, quiet = false) }
                    }
                    SyncEngine.Unlock.NOT_ENCRYPTED -> {
                        dialog.dismiss()
                        notify(getString(R.string.sync_not_encrypted))
                    }
                    SyncEngine.Unlock.WRONG_PASSPHRASE -> view.passphraseLayout.error = getString(R.string.sync_wrong_passphrase)
                    SyncEngine.Unlock.FAILED -> view.passphraseLayout.error = getString(R.string.sync_failed)
                }
            }
        }
        view.passphraseInput.setOnEditorActionListener { _, id, _ ->
            (id == EditorInfo.IME_ACTION_DONE).also { if (it && unlock.isEnabled) unlock.performClick() }
        }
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
            SyncEngine.Outcome.LOCKED -> R.string.sync_locked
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
        sitePermissions.clearPrivate()
        if (privateProfileSupported()) {
            runCatching { ProfileStore.getInstance().deleteProfile(PRIVATE_PROFILE) }
        }
    }

    // endregion

    // region Nitorel (feedback)

    private fun notify(message: String, action: Int? = null, onAction: (() -> Unit)? = null) {
        val panel = settings?.takeIf { it.showing }
        val bar = Snackbar.make(panel?.content ?: binding.root, message, Snackbar.LENGTH_LONG)
        if (panel == null) bar.setAnchorView(if (chromeHidden) binding.miniHost else binding.dock)
        if (action != null && onAction != null) bar.setAction(action) { onAction() }
        bar.show()
    }

    // endregion

    companion object {
        const val ACTION_NEW_TAB = "com.nitorel.surf.action.NEW_TAB"
        const val ACTION_PRIVATE_TAB = "com.nitorel.surf.action.PRIVATE_TAB"
        const val ACTION_COLLECTIONS = "com.nitorel.surf.action.COLLECTIONS"
        const val ACTION_DUMP_NOTE = "com.nitorel.surf.action.DUMP_NOTE"
        const val ACTION_SCAN_QR = "com.nitorel.surf.action.SCAN_QR"

        private val BLOCKED_SCHEMES = setOf("javascript", "file", "content", "data", "about", "chrome")
        /** How long after a tap a page's async OAuth/3DS fetch callback may still open a popup tab. */
        private const val POPUP_GESTURE_WINDOW_MS = 3_000L
        /** The dock's width past 600dp: a large phone's, so the buttons stay within a thumb. */
        private const val DOCK_MAX_WIDTH_DP = 520
        private const val MENU_DUMP_SELECTION = 0x5f01
        private const val MENU_QUOTE_SELECTION = 0x5f02
        private const val MENU_DAY_SELECTION = 0x5f03
        private const val MENU_ASK_SELECTION = 0x5f04
        private const val STATE_SETTINGS_OPEN = "settings_open"
        private const val SITE_URL = "https://nitorel.surf"
        private const val REPO_URL = "https://github.com/ahmetcanal/nitorel-surf"
        private const val PRIVATE_PROFILE = "surf-private"
        private const val LOG_TAG = "NitorelSurf"
        /** Scroll distance over which the bars fold, finger-tracked. */
        const val FOLD_DISTANCE_DP = 96
        /** A scroll back up shorter than this leaves the bars folded. */
        const val REVEAL_DISTANCE_DP = 220
        /** A flick down (page scrolling up) faster than this, in dp per second, unfolds the bars. */
        const val REVEAL_VELOCITY_DP = 900f
        const val SETTLE_DELAY_MS = 140L
        /** Time constants of the chase: close behind the finger, softer when settling. */
        const val CHASE_SCROLL_MS = 45f
        const val CHASE_SETTLE_MS = 75f
        const val ASIDE_AFTER_TAP_MS = 350L
        const val KEY_REST_ALPHA = 0.55f
        const val KEY_REST_DELAY_MS = 2_500L
        const val KEY_START = "start_side"
        const val KEY_Y = "height"
        const val ASIDE_POLL_MS = 2_000L
        val ASIDE_AFTER_LOAD_MS = listOf(300L, 1_500L, 4_000L)

        /**
         * True when an element of the page's own sits where the dock floats (sampled up to 90px
         * above the bottom edge, so panels that stop a little short count too) and stays there
         * while the page scrolls: fixed or stuck itself, or placed inside something fixed (a game or map
         * whose panels sit in a full-screen shell). Full-screen backdrops and shells alone do not
         * count, so app-like pages keep the dock.
         * A framed window inset over the page (a payment or 3D Secure step) counts too.
         */
        const val ASIDE_PROBE = "(function(){var w=innerWidth,h=innerHeight,xs=[.08,.5,.92],ys=[4,40,90];" +
            "var m=document.elementFromPoint(w/2,h/2);if(m&&m.tagName==='IFRAME'){var b=m.getBoundingClientRect();" +
            "if(b.width>=w*.6&&b.width<w-2&&b.height>=h*.35)for(;m&&m!==document.documentElement;m=m.parentElement)" +
            "if(getComputedStyle(m).position==='fixed')return true}" +
            "for(var i=0;i<ys.length;i++)for(var j=0;j<xs.length;j++){" +
            "var c=null,n=document.elementFromPoint(w*xs[j],h-ys[i]);" +
            "for(var d=0;n&&d<40&&n!==document.documentElement;n=n.parentElement,d++){" +
            "var s=getComputedStyle(n),p=s.position;if(p==='static'||p==='relative')continue;" +
            "if(parseFloat(s.opacity)<=0.05)break;var r=n.getBoundingClientRect();" +
            "var full=r.width>=w-2&&r.height>=h-2,low=!full&&r.height>=24;" +
            "if(low&&(p==='fixed'||p==='sticky'))return true;" +
            "if(low&&!c)c=n;if(p==='fixed'){if(c)return true;break}}}" +
            "return false})()"
        const val TOOLBAR_GAP_DP = 12

    }
}
