package com.nitorel.surf

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.view.KeyEvent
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
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isVisible
import com.nitorel.surf.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var webView: WebView

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var fullscreenView: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null

    private val fileChooser =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            fileChooserCallback?.onReceiveValue(
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data),
            )
            fileChooserCallback = null
        }

    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            when {
                fullscreenView != null -> exitFullscreen()
                webView.canGoBack() -> webView.goBack()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        applyInsets()

        webView = createWebView()
        binding.pageContainer.addView(
            webView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )

        bindControls()
        onBackPressedDispatcher.addCallback(this, backCallback)

        val restored = savedInstanceState?.let { webView.restoreState(it) } != null
        if (!handleIntent(intent) && !restored) webView.loadUrl(AddressInput.HOME_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        binding.pageContainer.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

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

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView = WebView(this).apply {
        settings.apply {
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
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
        }
        val page = this
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(page, false)
        }

        webViewClient = PageClient()
        webChromeClient = ChromeClient()
        setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            startDownload(url, userAgent, contentDisposition, mimeType)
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
            if (webView.progress < 100) webView.stopLoading() else webView.reload()
        }
        binding.back.setOnClickListener { if (webView.canGoBack()) webView.goBack() }
        binding.forward.setOnClickListener { if (webView.canGoForward()) webView.goForward() }
        binding.home.setOnClickListener { load(AddressInput.HOME_URL) }
        binding.share.setOnClickListener { shareCurrentPage() }
        updateNavigation()
    }

    /** Opens the link, search or shared text an intent carries. Returns false if it carried none. */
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
        load(url)
        return true
    }

    private fun load(url: String) {
        hideKeyboard()
        binding.address.clearFocus()
        webView.loadUrl(url)
        webView.requestFocus()
    }

    private fun shareCurrentPage() {
        val url = webView.url?.takeIf(AddressInput::isWebUrl) ?: return
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, url)
            webView.title?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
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
    private fun openExternally(uri: Uri): Boolean {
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
            if (AddressInput.isWebUrl(fallback)) {
                webView.loadUrl(fallback!!)
            } else {
                Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
            }
        }
        return true
    }

    private fun updateNavigation() {
        val canGoBack = ::webView.isInitialized && webView.canGoBack()
        val canGoForward = ::webView.isInitialized && webView.canGoForward()
        binding.back.isEnabled = canGoBack
        binding.back.alpha = if (canGoBack) 1f else 0.35f
        binding.forward.isEnabled = canGoForward
        binding.forward.alpha = if (canGoForward) 1f else 0.35f
        backCallback.isEnabled = canGoBack || fullscreenView != null
    }

    private fun showAddress(url: String?) {
        if (!binding.address.hasFocus()) binding.address.setText(url.orEmpty())
    }

    private fun setLoading(loading: Boolean) {
        binding.reload.setImageResource(if (loading) R.drawable.ic_close else R.drawable.ic_refresh)
        binding.reload.contentDescription =
            getString(if (loading) R.string.action_stop else R.string.action_reload)
        binding.progress.isVisible = loading
    }

    private fun hideKeyboard() {
        getSystemService(InputMethodManager::class.java)
            .hideSoftInputFromWindow(binding.address.windowToken, 0)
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

    private inner class PageClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            return if (AddressInput.isWebUrl(uri.toString())) false else openExternally(uri)
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            showAddress(url)
            setLoading(true)
            updateNavigation()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            showAddress(url)
            setLoading(false)
            updateNavigation()
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            showAddress(url)
            updateNavigation()
        }
    }

    private inner class ChromeClient : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            binding.progress.setProgressCompat(newProgress, true)
            setLoading(newProgress < 100)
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

    private companion object {
        val BLOCKED_SCHEMES = setOf("javascript", "file", "content", "data", "about", "chrome")
    }
}
