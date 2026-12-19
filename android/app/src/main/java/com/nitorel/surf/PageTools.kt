package com.nitorel.surf

import android.content.Context
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

/** A page's article, read with Defuddle (MIT, kepano/defuddle, vendored in assets like on desktop). */
data class Clip(
    val url: String,
    val title: String,
    val author: String,
    val published: String,
    val description: String,
    val site: String,
    val image: String,
    val wordCount: Int,
    /** Markdown or HTML, depending on how it was read. */
    val content: String,
)

object PageTools {
    @Volatile private var defuddle: String? = null

    private fun defuddleSource(context: Context): String =
        defuddle ?: context.assets.open("defuddle.full.js").bufferedReader().use { it.readText() }.also { defuddle = it }

    /**
     * Runs Defuddle in the page and answers its article. Defuddle is defined inside a function
     * scope (its UMD wrapper sees `self` as a private object), so the page's globals are untouched.
     */
    fun extract(context: Context, web: WebView, markdown: Boolean, done: (Clip?) -> Unit) {
        val script = """
            (function () {
              try {
                var holder = {};
                (function (self, exports, module, define) {
                  ${defuddleSource(context)}
                }).call(holder, holder, undefined, undefined, undefined);
                var d = new holder.Defuddle(document, { markdown: $markdown, url: location.href }).parse();
                var s = function (v) { return typeof v === 'string' ? v : ''; };
                return JSON.stringify({
                  url: location.href, title: s(d.title) || document.title, author: s(d.author),
                  published: s(d.published), description: s(d.description), site: s(d.site),
                  image: s(d.image), wordCount: Number(d.wordCount) || 0, content: s(d.content)
                });
              } catch (e) {
                return '';
              }
            })();
        """.trimIndent()
        web.evaluateJavascript(script) { raw -> done(parse(raw)) }
    }

    /** The page's visible main text when Defuddle finds no article (app-like pages). */
    fun mainText(web: WebView, done: (String) -> Unit) {
        web.evaluateJavascript(
            "(function(){try{var r=[].slice.call(document.querySelectorAll('article, main, [role=main]')).find(function(e){return e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&e.innerText&&e.innerText.trim()});return ((r||document.body).innerText||'').trim().slice(0,12000)}catch(e){return ''}})()",
        ) { raw -> done(unquote(raw)) }
    }

    fun selection(web: WebView, done: (String) -> Unit) {
        web.evaluateJavascript(
            "(function(){try{return String(window.getSelection()).slice(0,4000)}catch(e){return ''}})()",
        ) { raw -> done(unquote(raw)) }
    }

    /** evaluateJavascript answers a JSON value; a string comes back quoted. */
    fun unquote(raw: String?): String =
        runCatching { JSONArray("[$raw]").optString(0, "") }.getOrDefault("").takeUnless { it == "null" }.orEmpty()

    private fun parse(raw: String?): Clip? {
        val json = runCatching { JSONObject(unquote(raw)) }.getOrNull() ?: return null
        return Clip(
            json.optString("url"),
            json.optString("title"),
            json.optString("author"),
            json.optString("published"),
            json.optString("description"),
            json.optString("site"),
            json.optString("image"),
            json.optInt("wordCount"),
            json.optString("content"),
        )
    }

    /** The .md file desktop's clipper writes: YAML frontmatter, title, then the article. */
    fun clipMarkdown(clip: Clip, tags: List<String> = listOf("clippings"), created: String = LocalDate.now().toString()): String {
        val title = clip.title.trim().ifEmpty { clip.url }
        val yaml = { v: String -> JSONObject.quote(v).replace("\\/", "/") }
        val lines = mutableListOf("---", "title: ${yaml(title)}", "source: ${yaml(clip.url)}")
        if (clip.author.isNotBlank()) lines += "author: ${yaml(clip.author.trim())}"
        isoDay(clip.published).takeIf { it.isNotEmpty() }?.let { lines += "published: ${yaml(it)}" }
        lines += "created: ${yaml(created)}"
        if (clip.description.isNotBlank()) lines += "description: ${yaml(clip.description.trim())}"
        if (clip.site.isNotBlank()) lines += "site: ${yaml(clip.site.trim())}"
        if (clip.image.isNotBlank()) lines += "image: ${yaml(clip.image.trim())}"
        if (tags.isNotEmpty()) {
            lines += "tags:"
            tags.forEach { lines += "  - ${yaml(it)}" }
        }
        lines += listOf("---", "")
        val body = clip.content.trim().ifEmpty { "[${clip.url}](${clip.url})" }
        return lines.joinToString("\n") + "\n# ${title.replace(Regex("\\s+"), " ")}\n\n$body\n"
    }

    private fun isoDay(value: String): String {
        val v = value.trim()
        return when {
            v.isEmpty() -> ""
            Regex("^\\d{4}-\\d{2}-\\d{2}").containsMatchIn(v) -> v.take(10)
            else -> v
        }
    }

    /** A file name that works on every OS and in the vault (same rules as desktop). */
    fun fileName(title: String, fallback: String = "Web kırpıntısı"): String {
        val clean = title.map { if (it.code < 32 || it.code == 127) '-' else it }.joinToString("")
            .replace(Regex("[\\\\/:*?\"<>|#^\\[\\]]"), "-")
            .replace(Regex("\\s+"), " ")
            .replace(Regex("^[.\\s-]+|[.\\s-]+$"), "")
            .take(100)
            .replace(Regex("[.\\s-]+$"), "")
            .trim()
        if (clean.isEmpty()) return fallback
        return if (Regex("^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\..*)?$", RegexOption.IGNORE_CASE).matches(clean)) "$clean-not" else clean
    }

    /** Short Marks note for a clipped page. */
    fun marksNote(clip: Clip): String {
        val summary = clip.description.ifBlank { clip.content.replace(Regex("[#>*_`\\[\\]()!-]+"), " ") }
            .replace(Regex("\\s+"), " ").trim().take(400)
        return listOf(clip.title.trim().ifEmpty { clip.url }, summary).filter { it.isNotEmpty() }.joinToString("\n\n").take(2000)
    }

    const val ASK_URL = "https://nitorel.surf/sor"

    /** Hands page or selection text to the Surf assistant page, the way desktop does (a DOM event). */
    fun askScript(kind: String, text: String): String {
        val payload = JSONObject.quote(JSONObject().put("kind", kind).put("text", text.trim().take(12_000)).toString())
        return """
            (function () {
              if (location.href !== ${JSONObject.quote(ASK_URL)}) return false;
              if (!document.getElementById('attachment')) return false;
              var consent = document.getElementById('consent-dialog');
              if (consent && consent.open) return false;
              var stop = document.getElementById('stop');
              if (stop && !stop.hidden) return false;
              document.dispatchEvent(new CustomEvent('surf-assistant-context', { detail: $payload }));
              return true;
            })();
        """.trimIndent()
    }
}
