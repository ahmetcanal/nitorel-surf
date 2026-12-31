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
import android.webkit.RenderProcessGoneDetail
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

        /** Nitorel could not be reached; the capture waits in [CaptureQueue] and is sent later. */
        data object Queued : Result
        data class Failed(val detail: String) : Result
    }

    data class Answer(val status: Int, val body: String) {
        val isOk get() = status in 200..299
        fun json(): JSONObject? = runCatching { JSONObject(body) }.getOrNull()
    }

    data class MarksCollection(val id: String, val name: String, val parentId: String?, val color: String?)
    data class MarksItem(
        val id: String,
        val url: String,
        val title: String,
        val note: String,
        val collectionId: String?,
    )
    data class Library(val revision: Int, val collections: List<MarksCollection>, val items: List<MarksItem>)

    data class AgendaProject(val id: String, val title: String)
    data class AgendaTask(
        val id: String,
        val projectId: String,
        val project: String,
        val title: String,
        val dueDate: String?,
        val done: Boolean,
    )
    data class Agenda(
        val version: Int,
        val tasks: List<AgendaTask>,
        val projects: List<AgendaProject> = emptyList(),
    )

    /** What a read call answers: data, or why there is none. */
    sealed interface Read<out T> {
        data class Ok<T>(val value: T) : Read<T>
        data object SignedOut : Read<Nothing>
        data object Disabled : Read<Nothing>
        data class Failed(val detail: String) : Read<Nothing>
    }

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

    /** [operationId] lets the server drop a repeat of the same note (a retried queue item). */
    fun sendToDump(text: String, operationId: String, done: (Result) -> Unit) {
        val clean = text.trim().take(TEXT_MAX)
        if (clean.isEmpty()) return done(Result.Failed("empty"))
        withAccount(done) { account ->
            val body = JSONObject().put("text", clean).put("operation_id", operationId)
            fetch(withAccount(DUMP_CAPTURE, account), "POST", body.toString()) { answer ->
                done(plainResult(answer))
            }
        }
    }

    /** Adds an entry to a day of the Day log ([date] is YYYY-MM-DD, the user's local day). */
    fun sendToDay(text: String, date: String, entryId: String, done: (Result) -> Unit) {
        val clean = text.trim().take(DAY_TEXT_MAX)
        if (clean.isEmpty()) return done(Result.Failed("empty"))
        withAccount(done) { account ->
            val url = DAY_ENTRIES.toUri().buildUpon()
                .appendQueryParameter("account", account)
                .appendQueryParameter("date", date)
                .build().toString()
            val body = JSONObject()
                .put("id", entryId)
                .put("action", "create")
                .put("text", clean)
                .put("mood", JSONObject.NULL)
            fetch(url, "POST", body.toString()) { answer -> done(plainResult(answer)) }
        }
    }

    /**
     * Saves selected text as a quote on the page's Marks bookmark, like the desktop app: a new
     * bookmark gets the quote as its note; on a bookmark that exists, the quote goes on top of its note.
     */
    fun saveQuoteToMarks(url: String, title: String, quote: String, done: (Result) -> Unit) {
        if (!AddressInput.isWebUrl(url)) return done(Result.Failed("not_a_web_page"))
        val note = quoteNote(quote)
        if (note.isEmpty()) return done(Result.Failed("empty_quote"))
        withAccount(done) { account ->
            val body = JSONObject()
                .put("url", url.trim().take(TEXT_MAX))
                .put("title", title.trim().ifEmpty { url }.take(MARKS_TITLE_MAX))
                .put("note", note)
            fetch(withAccount(MARKS_CAPTURE, account), "POST", body.toString()) { answer ->
                val json = answer.json()
                val status = json?.optString("status")
                val id = json?.optString("id").orEmpty()
                when {
                    answer.status == 401 -> done(Result.SignedOut)
                    !answer.isOk || id.isEmpty() || (status != "saved" && status != "duplicate") ->
                        done(Result.Failed("http_${answer.status}"))
                    status == "saved" -> done(Result.Saved)
                    else -> appendQuote(account, id, url, note, attempt = 0, done)
                }
            }
        }
    }

    private fun appendQuote(account: String, id: String, url: String, note: String, attempt: Int, done: (Result) -> Unit) {
        readLibrary(account, query = url, done = reply@{ read: Read<Library> ->
            val library = (read as? Read.Ok<Library>)?.value ?: return@reply done(Result.Failed("quote_append_failed"))
            val existing = library.items.firstOrNull { it.id == id }
                ?: return@reply done(Result.Failed("quote_append_failed"))
            val body = JSONObject()
                .put("action", "edit_bookmark")
                .put("revision", library.revision)
                .put("id", id)
                .put("title", existing.title.take(MARKS_TITLE_MAX))
                .put("note", mergeQuote(existing.note, note))
                .put("collectionId", existing.collectionId ?: JSONObject.NULL)
            fetch(withAccount(MARKS_LIBRARY, account), "POST", body.toString()) { answer ->
                when {
                    answer.status == 409 && attempt == 0 -> appendQuote(account, id, url, note, 1, done)
                    answer.status == 401 -> done(Result.SignedOut)
                    answer.isOk && answer.json()?.optBoolean("ok") == true -> done(Result.Saved)
                    else -> done(Result.Failed("http_${answer.status}"))
                }
            }
        })
    }

    /** The user's Marks library: collections and bookmarks, optionally searched. */
    fun library(query: String?, collection: String?, done: (Read<Library>) -> Unit) {
        readAccount(done) { account -> readLibrary(account, query, done, collection) }
    }

    private fun readLibrary(account: String, query: String?, done: (Read<Library>) -> Unit, collection: String? = null) {
        val url = MARKS_LIBRARY.toUri().buildUpon()
            .appendQueryParameter("account", account)
            .appendQueryParameter("collection", collection ?: "*")
            .appendQueryParameter("view", "active")
            .appendQueryParameter("offset", "0")
            .apply { query?.trim()?.takeIf { it.isNotEmpty() }?.let { appendQueryParameter("q", it.take(200)) } }
            .build().toString()
        fetch(url, "GET", null) { answer ->
            done(
                when (answer.status) {
                    401, 409 -> Read.SignedOut
                    404, 503 -> Read.Disabled
                    200 -> parseLibrary(answer.json())?.let { Read.Ok(it) } ?: Read.Failed("invalid_shape")
                    else -> Read.Failed("http_${answer.status}")
                },
            )
        }
    }

    /** Marks project tasks, for the agenda. */
    fun agenda(done: (Read<Agenda>) -> Unit) {
        readAccount(done) { account ->
            fetch(withAccount(MARKS_PROJECTS, account), "GET", null) { answer ->
                done(
                    when (answer.status) {
                        401, 409 -> Read.SignedOut
                        404 -> Read.Disabled
                        200 -> parseAgenda(answer.json())?.let { Read.Ok(it) } ?: Read.Failed("invalid_shape")
                        else -> Read.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    /** Fetches the user's Dump list names (no note bodies) for quick-add suggestions. */
    fun dumpOptions(done: (Read<List<String>>) -> Unit) {
        readAccount(done) { account ->
            fetch(withAccount(DUMP_CAPTURE, account), "GET", null) { answer ->
                done(
                    when (answer.status) {
                        401, 409 -> Read.SignedOut
                        200 -> {
                            val arr = answer.json()?.optJSONArray("lists")
                            if (arr == null) {
                                Read.Failed("invalid_shape")
                            } else {
                                val lists = (0 until arr.length()).mapNotNull { i ->
                                    arr.optString(i).trim().takeIf { it.isNotEmpty() && it.length <= 80 }
                                }.distinct()
                                Read.Ok(lists)
                            }
                        }
                        else -> Read.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    /** Creates an active Marks project. A stale [version] answers Failed("conflict"). */
    fun createProject(version: Int, title: String, dueDate: String?, done: (Result) -> Unit) {
        val cleanTitle = title.trim().take(MARKS_TITLE_MAX)
        if (cleanTitle.isEmpty()) return done(Result.Failed("empty"))
        withAccount(done) { account ->
            val body = JSONObject()
                .put("action", "create_project")
                .put("title", cleanTitle)
                .put("due_date", dueDate?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                .put("version", version)
            fetch(withAccount(MARKS_PROJECTS, account), "POST", body.toString()) { answer ->
                done(
                    when {
                        answer.status == 409 -> Result.Failed("conflict")
                        answer.status == 403 && answer.json()?.optString("error") == "plan_limit" -> Result.Failed("plan_limit")
                        answer.status == 401 -> Result.SignedOut
                        answer.isOk && answer.json()?.optBoolean("ok") == true -> Result.Saved
                        else -> Result.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    /** Adds a task to a Marks project. A stale [version] answers Failed("conflict"). */
    fun createTask(version: Int, projectId: String, title: String, dueDate: String?, done: (Result) -> Unit) {
        val cleanTitle = title.trim().take(MARKS_TITLE_MAX)
        if (projectId.isBlank() || cleanTitle.isEmpty()) return done(Result.Failed("empty"))
        withAccount(done) { account ->
            val body = JSONObject()
                .put("action", "create_task")
                .put("project_id", projectId)
                .put("title", cleanTitle)
                .put("due_date", dueDate?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                .put("version", version)
            fetch(withAccount(MARKS_PROJECTS, account), "POST", body.toString()) { answer ->
                done(
                    when {
                        answer.status == 409 -> Result.Failed("conflict")
                        answer.status == 401 -> Result.SignedOut
                        answer.isOk && answer.json()?.optBoolean("ok") == true -> Result.Saved
                        else -> Result.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    /** Marks a task done or not done. A stale [version] answers Failed("conflict"). */
    fun setTaskDone(version: Int, task: AgendaTask, isDone: Boolean, done: (Result) -> Unit) {
        withAccount(done) { account ->
            val body = JSONObject()
                .put("action", "set_task_done")
                .put("project_id", task.projectId)
                .put("id", task.id)
                .put("done", isDone)
                .put("version", version)
            fetch(withAccount(MARKS_PROJECTS, account), "POST", body.toString()) { answer ->
                done(
                    when {
                        answer.status == 409 -> Result.Failed("conflict")
                        answer.status == 401 -> Result.SignedOut
                        answer.isOk && answer.json()?.optBoolean("ok") == true -> Result.Saved
                        else -> Result.Failed("http_${answer.status}")
                    },
                )
            }
        }
    }

    private fun plainResult(answer: Answer): Result = when {
        answer.status == 401 -> Result.SignedOut
        answer.isOk -> Result.Saved
        else -> Result.Failed("http_${answer.status}")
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

    private fun <T> readAccount(done: (Read<T>) -> Unit, then: (String) -> Unit) {
        withAccount(
            done = { result ->
                done(if (result == Result.SignedOut) Read.SignedOut else Read.Failed((result as? Result.Failed)?.detail ?: "failed"))
            },
            then = then,
        )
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
        Appearance.restore(appContext)
        AppLanguage.restore(appContext)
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

            // The page process went away: drop the dead view; the next request starts a new one.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (web === view) {
                    web = null
                    fail("renderer_gone")
                }
                view.destroy()
                return true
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

    companion object {
        const val NITOREL_ORIGIN = "https://nitorel.com"
        const val NITOREL_PROFILE = "https://nitorel.com/profil"
        private const val BRIDGE_PAGE = "https://nitorel.com/robots.txt"
        private const val AUTH_SESSION = "https://auth.nitorel.com/api/auth/get-session"
        private const val DUMP_CAPTURE = "https://dump.nitorel.com/api/dump/capture"
        private const val MARKS_CAPTURE = "https://marks.nitorel.com/api/marks/capture"
        private const val MARKS_LIBRARY = "https://marks.nitorel.com/api/marks/one/library"
        private const val MARKS_PROJECTS = "https://marks.nitorel.com/api/marks/one/projects"
        private const val DAY_ENTRIES = "https://day.nitorel.com/api/one/entries"
        private const val DAY_TEXT_MAX = 20_000
        private const val MARKS_TITLE_MAX = 300
        private const val LISTENER = "surfNitorelBridge"
        private const val TEXT_MAX = 2000
        private const val TIMEOUT_MS = 10_000L

        private val TRANSIENT = Regex(
            "\\b(session_)?http_(0|429|502|503|504)\\b|timeout|bridge_load_|unexpected_page|not_started|Failed to fetch|AbortError|network",
            RegexOption.IGNORE_CASE,
        )

        /** True when trying again later may work (offline, timeout, server busy). */
        fun isTransient(result: Result): Boolean = result is Result.Failed && TRANSIENT.containsMatchIn(result.detail)

        /** A selection as a Markdown quote, the note format desktop uses for quotes in Marks. */
        fun quoteNote(quote: String): String = quote.replace("\r\n", "\n").trim()
            .takeIf { it.isNotEmpty() }
            ?.lines()?.joinToString("\n") { "> ${it.trim()}" }
            ?.take(TEXT_MAX)
            .orEmpty()

        /** Puts a new quote on top of a bookmark's note, unless the note already has it. */
        fun mergeQuote(existing: String, next: String): String {
            val prev = existing.trim()
            if (prev.isEmpty()) return next.take(TEXT_MAX)
            val squash = { s: String -> s.replace(Regex("\\s+"), " ").trim() }
            if (squash(prev).contains(squash(next))) return prev.take(TEXT_MAX)
            val separator = "\n\n---\n\n"
            val combined = next + separator + prev
            if (combined.length <= TEXT_MAX) return combined
            val room = TEXT_MAX - next.length - separator.length
            return if (room <= 24) next.take(TEXT_MAX) else next + separator + prev.take(room).trimEnd()
        }

        /** Quotes ("> " lines) saved in a Marks note, newest first. */
        fun quotesIn(note: String, max: Int = 3): List<String> = note.replace("\r\n", "\n")
            .split(Regex("\n\\s*---\\s*\n"))
            .mapNotNull { block ->
                block.lines().map { it.trim() }.filter { it.startsWith(">") }
                    .joinToString(" ") { it.removePrefix(">").trim() }
                    .replace(Regex("\\s+"), " ").trim()
                    .takeIf { it.length >= 3 }
            }
            .distinct()
            .take(max)

        fun parseLibrary(json: JSONObject?): Library? {
            json ?: return null
            if (!json.has("revision")) return null
            val collections = json.optJSONArray("collections") ?: return null
            val items = json.optJSONArray("items") ?: return null
            val seen = mutableSetOf<String>()
            val cs = (0 until collections.length()).mapNotNull { i ->
                val c = collections.optJSONObject(i) ?: return@mapNotNull null
                val id = c.optString("id").trim()
                val name = c.optString("name").trim()
                if (id.isEmpty() || name.isEmpty() || !seen.add(id)) return@mapNotNull null
                MarksCollection(id, name, c.optNullableString("parentId"), c.optNullableString("color"))
            }
            val bs = (0 until items.length()).mapNotNull { i ->
                val b = items.optJSONObject(i) ?: return@mapNotNull null
                val id = b.optString("id").trim()
                val url = b.optString("url").trim()
                if (id.isEmpty() || !AddressInput.isWebUrl(url)) return@mapNotNull null
                MarksItem(id, url, b.optString("title").trim().ifEmpty { url }, b.optString("note"), b.optNullableString("collectionId"))
            }
            return Library(json.optInt("revision"), cs, bs)
        }

        fun parseAgenda(json: JSONObject?): Agenda? {
            json ?: return null
            val projects = json.optJSONArray("projects") ?: return null
            val tasks = json.optJSONArray("tasks") ?: return null
            if (!json.has("version")) return null
            val names = mutableMapOf<String, String>()
            val openProjects = mutableListOf<AgendaProject>()
            for (i in 0 until projects.length()) {
                val p = projects.optJSONObject(i) ?: continue
                val id = p.optString("id")
                val title = p.optString("title")
                if (id.isEmpty() || title.isEmpty()) continue
                names[id] = title
                val status = p.optString("status")
                if (status != "archived" && status != "done") {
                    openProjects += AgendaProject(id, title)
                }
            }
            val day = Regex("^\\d{4}-\\d{2}-\\d{2}$")
            val list = (0 until tasks.length()).mapNotNull { i ->
                val t = tasks.optJSONObject(i) ?: return@mapNotNull null
                val due = t.optNullableString("due_date")
                if (t.optString("id").isEmpty() || t.optString("title").isEmpty() || (due != null && !day.matches(due))) {
                    return@mapNotNull null
                }
                AgendaTask(
                    t.optString("id"),
                    t.optString("project_id"),
                    names[t.optString("project_id")].orEmpty(),
                    t.optString("title"),
                    due,
                    t.optBoolean("done"),
                )
            }
            return Agenda(json.optInt("version"), list, openProjects)
        }

        private fun JSONObject.optNullableString(key: String): String? =
            if (isNull(key)) null else optString(key).trim().takeIf { it.isNotEmpty() }

        /** Attaches a Dump [[list]] link to quick-capture text (the /api/dump/capture contract). */
        fun withDumpList(text: String, listName: String?): String {
            val body = text.trim()
            val cleanList = listName?.trim()
                ?.takeIf {
                    it.isNotEmpty() &&
                        it.length <= 80 &&
                        it != "*" &&
                        !it.equals("çöp", ignoreCase = true) &&
                        !it.any { ch -> ch == '[' || ch == ']' || ch == '\r' || ch == '\n' }
                }
            if (cleanList == null) return body.take(TEXT_MAX)
            val existing = Regex("\\[\\[([^\\[\\]]+?)]]").findAll(body)
                .map { it.groupValues[1].trim().lowercase() }
            if (existing.any { it == cleanList.lowercase() }) return body.take(TEXT_MAX)
            val suffix = "\n[[$cleanList]]"
            val room = maxOf(0, TEXT_MAX - suffix.length)
            return body.take(room).trimEnd() + suffix
        }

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
