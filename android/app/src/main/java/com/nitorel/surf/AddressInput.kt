package com.nitorel.surf

import android.net.Uri
import androidx.core.net.toUri
import android.util.Patterns

/** Turns what the user typed into the address bar into a URL to load. */
object AddressInput {
    const val HOME_URL = "https://www.google.com/"
    private const val SEARCH_URL = "https://www.google.com/search?q="

    fun toUrl(raw: String): String {
        val text = raw.trim()
        if (text.isEmpty()) return HOME_URL

        val lower = text.lowercase()
        if (lower.startsWith("http://") || lower.startsWith("https://")) return text

        val looksLikeHost = !text.contains(' ') &&
            (lower.startsWith("localhost") || Patterns.WEB_URL.matcher(text).matches())
        if (looksLikeHost && !lower.contains("://")) return "https://$text"

        return searchUrl(text)
    }

    fun searchUrl(query: String): String = SEARCH_URL + Uri.encode(query.trim())

    /** The first web link inside shared text, if there is one. */
    fun firstWebUrl(text: String): String? {
        val matcher = Patterns.WEB_URL.matcher(text)
        while (matcher.find()) {
            val found = matcher.group()
            val lower = found.lowercase()
            if (lower.startsWith("http://") || lower.startsWith("https://")) return found
        }
        return null
    }

    fun isWebUrl(url: String?): Boolean {
        val scheme = url?.let { it.toUri().scheme?.lowercase() } ?: return false
        return scheme == "http" || scheme == "https"
    }

    /**
     * Schemes a frame inside a page may load itself. Payment (3D Secure) and sign-in frames use
     * them, so they must not be cancelled like a top-level navigation to the same address.
     */
    fun loadsInFrame(scheme: String?): Boolean = scheme?.lowercase() in FRAME_SCHEMES

    private val FRAME_SCHEMES = setOf("about", "data", "blob")
}
