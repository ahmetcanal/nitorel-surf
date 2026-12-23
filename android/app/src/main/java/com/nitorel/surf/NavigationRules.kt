package com.nitorel.surf

import android.content.Context
import android.net.Uri
import androidx.core.content.edit
import androidx.core.net.toUri

/**
 * Rules applied to a top-level navigation before it loads, like desktop
 * (app/src/main/trackingParams.ts, httpsUpgrade.ts):
 *  - tracking parameters (utm_*, fbclid, gclid…) are removed from the address;
 *  - http:// pages are tried over HTTPS first, with a fallback to HTTP when HTTPS can't load.
 */
class NavigationRules(context: Context) {
    private val prefs = context.getSharedPreferences("navigation_rules", Context.MODE_PRIVATE)
    private val fallbackHosts = HashSet<String>()
    /** https URL we produced → the http URL it came from. */
    private val pendingUpgrades = HashMap<String, String>()

    var stripTracking: Boolean
        get() = prefs.getBoolean("strip_tracking", true)
        set(value) = prefs.edit { putBoolean("strip_tracking", value) }

    var hideCookieBanners: Boolean
        get() = prefs.getBoolean("hide_cookie_banners", true)
        set(value) = prefs.edit { putBoolean("hide_cookie_banners", value) }

    var httpsFirst: Boolean
        get() = prefs.getBoolean("https_first", true)
        set(value) = prefs.edit { putBoolean("https_first", value) }

    var thirdPartyCookies: Boolean
        get() = prefs.getBoolean("third_party_cookies", true)
        set(value) = prefs.edit { putBoolean("third_party_cookies", value) }

    /** The address to load instead of [url], or null when it loads as it is. */
    fun rewrite(url: String): String? {
        var next = url
        if (httpsFirst) upgrade(next)?.let { next = it }
        if (stripTracking) strip(next)?.let { next = it }
        return next.takeIf { it != url }
    }

    private fun upgrade(url: String): String? {
        val uri = url.toUri()
        if (uri.scheme != "http") return null
        val host = uri.host?.lowercase() ?: return null
        if (uri.userInfo != null || (uri.port != -1 && uri.port != 80)) return null
        if (isLocalHost(host) || host in fallbackHosts) return null
        val https = uri.buildUpon().scheme("https").encodedAuthority(host).build().toString()
        synchronized(pendingUpgrades) {
            if (pendingUpgrades.size > 64) pendingUpgrades.clear()
            pendingUpgrades[https] = url
        }
        return https
    }

    /** The page loaded over HTTPS. */
    fun upgradeSucceeded(url: String?) {
        if (url != null) synchronized(pendingUpgrades) { pendingUpgrades.remove(url) }
    }

    /** A main-frame load of [failedUrl] failed: the http:// URL to load instead, if it was our upgrade. */
    fun fallback(failedUrl: String): String? {
        val http = synchronized(pendingUpgrades) { pendingUpgrades.remove(failedUrl) } ?: return null
        http.toUri().host?.lowercase()?.let(fallbackHosts::add)
        return http
    }

    companion object {
        /** Kept in sync with app/src/main/trackingParams.ts. */
        val TRACKING_PARAMS = setOf(
            "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id", "utm_name",
            "utm_reader", "utm_brand", "utm_social", "utm_social-type", "fbclid", "gclid", "gclsrc", "dclid",
            "gbraid", "wbraid", "msclkid", "yclid", "twclid", "ttclid", "igshid", "mc_cid", "mc_eid", "_hsenc",
            "_hsmi", "mkt_tok", "vero_id", "vero_conv", "oly_anon_id", "oly_enc_id", "__s", "rb_clickid",
            "s_cid", "ml_subscriber", "ml_subscriber_hash", "srsltid",
        )

        /** [url] without tracking parameters, or null when it had none. */
        fun strip(url: String): String? {
            val uri = url.toUri()
            if (uri.scheme != "http" && uri.scheme != "https") return null
            val query = uri.encodedQuery ?: return null
            val parts = query.split('&')
            val kept = parts.filter { part ->
                val key = Uri.decode(part.substringBefore('=')).lowercase()
                key !in TRACKING_PARAMS
            }
            if (kept.size == parts.size) return null
            val builder = uri.buildUpon().encodedQuery(kept.joinToString("&").ifEmpty { null })
            return builder.build().toString()
        }

        fun isLocalHost(host: String): Boolean {
            val h = host.lowercase().trim('[', ']')
            if (h.contains(':')) return h == "::1" || h.startsWith("fe80") || h.startsWith("fc") || h.startsWith("fd")
            if (!h.contains('.') || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".internal") ||
                h.endsWith(".home.arpa")
            ) {
                return true
            }
            val ip = Regex("^(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$").find(h) ?: return false
            val a = ip.groupValues[1].toInt()
            val b = ip.groupValues[2].toInt()
            return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) ||
                (a == 169 && b == 254) || (a == 100 && b in 64..127)
        }

        fun waybackUrl(url: String) = "https://web.archive.org/web/$url"

        /**
         * Hides the consent windows of common cookie-banner providers (OneTrust, Cookiebot, Didomi,
         * Usercentrics, Quantcast, Sourcepoint, Google Funding Choices…) and, only when one was found,
         * lets the page scroll again. Nothing is accepted or refused on the user's behalf.
         */
        const val COOKIE_BANNER_JS = "(function(){if(document.getElementById('nitorel-surf-cmp'))return;" +
            "var sel=['#onetrust-consent-sdk','#onetrust-banner-sdk','.onetrust-pc-dark-filter','#CybotCookiebotDialog'," +
            "'#CybotCookiebotDialogBodyUnderlay','#usercentrics-root','#usercentrics-cmp-ui','#didomi-host','#qc-cmp2-container'," +
            "'.qc-cmp2-container','[id^=\"sp_message_container\"]','.fc-consent-root','#truste-consent-track','.truste_box_overlay'," +
            "'#cmpbox','#cmpbox2','.cmpboxBG','#cookie-law-info-bar','.cky-consent-container','.cky-overlay','#cookiescript_injected'," +
            "'.cc-window.cc-banner','#CookieConsent','#iubenda-cs-banner','#klaro','#axeptio_overlay','#tarteaucitronRoot'," +
            "'.osano-cm-window','#consent_blackbar','#moove_gdpr_cookie_info_bar','.cmplz-cookiebanner','#BorlabsCookieBox'," +
            "'#_evidon_banner','.evidon-banner','#ez-cookie-dialog-wrapper','#gdpr-cookie-message','#termly-code-snippet-support'];" +
            "var css=sel.join(',')+'{display:none!important;visibility:hidden!important}';" +
            "var s=document.createElement('style');s.id='nitorel-surf-cmp';s.textContent=css;" +
            "(document.head||document.documentElement).appendChild(s);" +
            "function unlock(){if(!document.querySelector(sel.join(',')))return;" +
            "['didomi-popup-open','sp-message-open','qc-cmp-ui-showing','cmp-open','cookiebot-open','tarteaucitron-modal-open']" +
            ".forEach(function(c){document.documentElement.classList.remove(c);document.body&&document.body.classList.remove(c)});" +
            "var u=document.createElement('style');u.textContent='html,body{overflow:auto!important}';" +
            "(document.head||document.documentElement).appendChild(u)}" +
            "unlock();setTimeout(unlock,1500);setTimeout(unlock,4000)})()"
    }
}
