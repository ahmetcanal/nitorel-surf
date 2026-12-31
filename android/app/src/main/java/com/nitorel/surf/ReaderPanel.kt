package com.nitorel.surf

import android.annotation.SuppressLint
import android.content.Context
import androidx.core.text.htmlEncode
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebViewClient

/**
 * Reading mode: the article Defuddle found, in a plain page with no scripts. Links open as tabs.
 * The page's HTML is shown with JavaScript off and a CSP that allows only images, media and styles.
 */
class ReaderPanel(
    context: Context,
    private val clip: Clip,
    private val openUrl: (String) -> Unit,
    private val onSaveMarkdown: () -> Unit,
) : FullScreenPanel(context, clip.title.ifBlank { clip.url }) {

    private var textZoom = 100

    @SuppressLint("SetJavaScriptEnabled")
    private val web = WebView(context).apply {
        Appearance.restore(context)
        AppLanguage.restore(context)
        settings.apply {
            javaScriptEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
        }
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (AddressInput.isWebUrl(url)) {
                    dialog.dismiss()
                    openUrl(url)
                }
                return true
            }

            // The page process went away: close the reader (its dismiss destroys the dead view).
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                dialog.dismiss()
                return true
            }
        }
    }

    init {
        action(R.drawable.ic_remove, R.string.text_smaller) { zoom(-10) }
        action(R.drawable.ic_add, R.string.text_larger) { zoom(10) }
        action(R.drawable.ic_download, R.string.save_markdown) { onSaveMarkdown() }
        content.addView(web)
        dialog.setOnDismissListener { web.destroy() }
        web.loadDataWithBaseURL(clip.url.takeIf(AddressInput::isWebUrl), page(), "text/html", "utf-8", null)
    }

    private fun zoom(step: Int) {
        textZoom = (textZoom + step).coerceIn(70, 200)
        web.settings.textZoom = textZoom
    }

    private fun page(): String {
        val esc = { s: String -> s.htmlEncode() }
        val meta = listOf(clip.site, clip.author, clip.published.take(10)).filter { it.isNotBlank() }.joinToString(" · ")
        return """
            <!doctype html><html><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'">
            <style>
              body { background:#fbf6ec; color:#2b2620; font: 18px/1.65 Georgia, 'Noto Serif', serif; margin:0; padding: 8px 22px 64px; }
              h1 { font-size: 1.6em; line-height:1.25; margin: .4em 0 .2em; }
              .meta { color:#7a7064; font: 14px/1.4 sans-serif; margin-bottom: 1.5em; }
              img, video, figure { max-width:100%; height:auto; }
              pre, code { white-space: pre-wrap; word-break: break-word; font-size: .85em; background:#efe4cf; border-radius:6px; }
              pre { padding: 10px; } a { color:#3a8fc4; }
              blockquote { border-left: 3px solid #c68a3f; margin-left:0; padding-left: 14px; color:#4c463e; }
              table { border-collapse: collapse; display:block; overflow-x:auto; }
              td, th { border:1px solid #e0d4bd; padding:4px 8px; }
              iframe, form, input, button { display:none !important; }
            </style></head><body>
            <h1>${esc(clip.title.ifBlank { clip.url })}</h1>
            <div class="meta">${esc(meta)}</div>
            ${clip.content}
            </body></html>
        """.trimIndent()
    }
}
