package com.nitorel.surf

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.net.toUri
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.UUID

/*
 * Sends what the user picks in Surf to their Nitorel account, the way the desktop app does.
 *
 * Nitorel's capture APIs (Dump, Marks) are origin-locked to https://nitorel.com and use the
 * shared .nitorel.com session cookie. Every WebView in the app shares one cookie store, so
 * signing in at nitorel.com/profil in a normal tab is enough. Requests run in a hidden WebView
 * on a static nitorel.com page: real origin, real cookies, no token stored by Surf.
 */
class NitorelBridge(context: Context) {

    sealed interface Result {
        data object Saved : Result
        data object Duplicate : Result
        data object SignedOut : Result
        data class Failed(val detail: String) : Result
    }

    private data class Answer(val status: Int, val body: String)

    private sealed interface State {
        data object Loading : State
        data object Ready : State
        data class Broken(val reason: String) : State
    }

    private val main = Handler(Looper.getMainLooper())
    private val appContext = context.applicationContext
    private var web: WebView? = null
    private var state: State = State.Broken("not_started")
    private val waiting = mutableListOf<() -> Unit>()
    private val pending = mutableMapOf<String, (Answer) -> Unit>()

    fun saveToMarks(url: String, note: String, done: (Result) -> Unit) {
        if (!AddressInput.isWebUrl(url)) return done(Result.Failed("not_a_web_page"))
        withAccount(done) { account ->
            val body = JSONObject()
                .put("url", url.trim().take(TEXT_MAX))
                .put("note", note.trim().take(TEXT_MAX))
            fetch(withAccount(MARKS_CAPTURE, account), "POST", body.toString()) { answer ->
                val status = answer.json()?.optString("status")
                done(
                    when {
                        answer.status == 401 -> Result.SignedOut
                        answer.isOk && status == "saved" -> Result.Saved
                        answer.isOk && status == "duplicate" -> Result.Duplicate
                        else -> Result.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    fun sendToDump(text: String, done: (Result) -> Unit) {
        val clean = text.trim().take(TEXT_MAX)
        if (clean.isEmpty()) return done(Result.Failed("empty"))
        withAccount(done) { account ->
            val body = JSONObject()
                .put("text", clean)
                .put("operation_id", "surf-android-${UUID.randomUUID()}")
            fetch(withAccount(DUMP_CAPTURE, account), "POST", body.toString()) { answer ->
                done(
                    when {
                        answer.status == 401 -> Result.SignedOut
                        answer.isOk -> Result.Saved
                        else -> Result.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    fun destroy() {
        failAll("closed")
        web?.destroy()
        web = null
        state = State.Broken("closed")
    }

    /** Looks up the signed-in Nitorel user, then runs [then] with its id. */
    private fun withAccount(done: (Result) -> Unit, then: (String) -> Unit) {
        fetch(AUTH_SESSION, "GET", null) { answer ->
            // Only an explicit auth answer means signed out; anything else is a failure.
            if (answer.status == 401 || answer.status == 403) return@fetch done(Result.SignedOut)
            if (answer.status != 200) return@fetch done(Result.Failed("session_http_${answer.status}"))
            val id = answer.json()?.optJSONObject("user")?.optString("id").orEmpty()
            if (id.isEmpty()) done(Result.SignedOut) else then(id)
        }
    }

    private fun withAccount(endpoint: String, account: String) =
        endpoint.toUri().buildUpon().appendQueryParameter("account", account).build().toString()

    /** Runs one credentialed fetch from the nitorel.com origin. Always answers on the main thread. */
    private fun fetch(url: String, method: String, jsonBody: String?, done: (Answer) -> Unit) {
        whenReady { problem ->
            if (problem != null) return@whenReady done(Answer(0, problem))
            val view = web ?: return@whenReady done(Answer(0, "closed"))
            val id = UUID.randomUUID().toString()
            pending[id] = done
            main.postDelayed({ pending.remove(id)?.invoke(Answer(0, "timeout")) }, TIMEOUT_MS + 2_000)

            val headers = if (jsonBody != null) "{ 'content-type': 'application/json' }" else "{}"
            val body = if (jsonBody != null) "body: ${JSONObject.quote(jsonBody)}," else ""
            val script = """
                (async () => {
                  const id = ${JSONObject.quote(id)};
                  const controller = new AbortController();
                  const timer = setTimeout(() => controller.abort(), $TIMEOUT_MS);
                  try {
                    const response = await fetch(${JSONObject.quote(url)}, {
                      method: ${JSONObject.quote(method)},
                      credentials: 'include',
                      cache: 'no-store',
                      headers: $headers,
                      $body
                      signal: controller.signal
                    });
                    const text = await response.text();
                    $LISTENER.postMessage(JSON.stringify({ id, status: response.status, body: text.slice(0, 200000) }));
                  } catch (error) {
                    $LISTENER.postMessage(JSON.stringify({ id, status: 0, body: String(error) }));
                  } finally {
                    clearTimeout(timer);
                  }
                })();
                void 0;
            """.trimIndent()
            view.evaluateJavascript(script, null)
        }
    }

    /** Calls [then] once the bridge page is loaded, with null, or with why it can't be. */
    private fun whenReady(then: (String?) -> Unit) {
        when (val current = state) {
            State.Ready -> then(null)
            State.Loading -> waiting += { then((state as? State.Broken)?.reason) }
            is State.Broken -> {
                waiting += { then((state as? State.Broken)?.reason) }
                start()
            }
        }
    }

    // RequiresFeature: WEB_MESSAGE_LISTENER is checked at the top of this function.
    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private fun start() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            state = State.Broken("webview_too_old")
            drainWaiting()
            return
        }
        web?.destroy()
        state = State.Loading

        val view = WebView(appContext)
        view.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
        }
        // Only the nitorel.com top frame may answer; any other page sees no listener at all.
        WebViewCompat.addWebMessageListener(view, LISTENER, setOf(NITOREL_ORIGIN)) {
                _: WebView, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
            if (!isMainFrame || sourceOrigin.toString().trimEnd('/') != NITOREL_ORIGIN) return@addWebMessageListener
            val reply = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
            val callback = pending.remove(reply.optString("id")) ?: return@addWebMessageListener
            callback(Answer(reply.optInt("status", 0), reply.optString("body", "")))
        }
        view.webViewClient = object : WebViewClient() {
            // A credentialed transport, not a tab: nothing but the load below may navigate it.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                if (url != BRIDGE_PAGE) fail("unexpected_page")
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (state != State.Loading) return
                if (url == BRIDGE_PAGE) {
                    state = State.Ready
                    drainWaiting()
                } else {
                    fail("unexpected_page")
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) fail("bridge_load_${error.errorCode}")
            }
        }
        web = view
        view.loadUrl(BRIDGE_PAGE)
    }

    private fun fail(reason: String) {
        state = State.Broken(reason)
        web?.stopLoading()
        drainWaiting()
        failAll(reason)
    }

    private fun drainWaiting() {
        val ready = waiting.toList()
        waiting.clear()
        ready.forEach { it() }
    }

    private fun failAll(reason: String) {
        val callbacks = pending.values.toList()
        pending.clear()
        callbacks.forEach { it(Answer(0, reason)) }
    }

    private val Answer.isOk get() = status in 200..299
    private fun Answer.json(): JSONObject? = runCatching { JSONObject(body) }.getOrNull()

    companion object {
        const val NITOREL_ORIGIN = "https://nitorel.com"
        const val NITOREL_PROFILE = "https://nitorel.com/profil"
        private const val BRIDGE_PAGE = "https://nitorel.com/robots.txt"
        private const val AUTH_SESSION = "https://auth.nitorel.com/api/auth/get-session"
        private const val DUMP_CAPTURE = "https://dump.nitorel.com/api/dump/capture"
        private const val MARKS_CAPTURE = "https://marks.nitorel.com/api/marks/capture"
        private const val LISTENER = "surfNitorelBridge"
        private const val TEXT_MAX = 2000
        private const val TIMEOUT_MS = 10_000L

        /** A Dump note from a selection: the quote, then where it came from (same as desktop). */
        fun selectionNote(selection: String, title: String?, url: String?): String {
            val source = listOfNotNull(
                title?.trim()?.takeIf { it.isNotEmpty() },
                url?.takeIf(AddressInput::isWebUrl),
            ).joinToString(" · ")
            val tail = if (source.isNotEmpty()) "\n\nKaynak: $source" else ""
            val room = maxOf(0, TEXT_MAX - tail.length - 2)
            val quote = selection.trim().take(room)
            return "> ${quote.replace("\n", "\n> ")}$tail".take(TEXT_MAX)
        }

        /** A Dump note the user wrote about a page, with the page as its source. */
        fun pageNote(text: String, title: String?, url: String?): String {
            val source = listOfNotNull(
                title?.trim()?.takeIf { it.isNotEmpty() },
                url?.takeIf(AddressInput::isWebUrl),
            ).joinToString(" · ")
            val tail = if (source.isNotEmpty()) "\n\nKaynak: $source" else ""
            return (text.trim().take(maxOf(0, TEXT_MAX - tail.length)) + tail).take(TEXT_MAX)
        }
    }
}
