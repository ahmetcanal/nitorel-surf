package com.nitorel.surf

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.core.content.edit
import androidx.core.net.toUri
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/*
 * The Nitorel account for Surf's own features that need a token: collection sync and the vault
 * (Nitorel Pro). Same OAuth server, scopes and flow as Surf desktop: dynamic client registration,
 * PKCE, consent screen always shown. The authorize page opens in a Surf panel that shares the
 * browser's cookies, so a user already signed in at nitorel.com only approves the consent screen.
 * The loopback redirect is caught inside that panel before any request leaves it; no port opens.
 * Tokens are encrypted with an Android Keystore key and never reach a web page.
 */
class NitorelAccount(context: Context) {
    data class Http(val status: Int, val etag: String?, val body: String)

    private data class Creds(
        val clientId: String,
        val userId: String,
        val email: String,
        val accessToken: String,
        val refreshToken: String?,
        val expiresAt: Long,
    )

    private val prefs = context.getSharedPreferences("nitorel_account", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    val io = Executors.newSingleThreadExecutor()

    @Volatile private var creds: Creds? = load()

    init {
        // Tokens from before the audience binding are refused by sync.nitorel.com: such an account
        // shows as signed out, so connecting again gets a bound token.
        if (creds != null && !prefs.getBoolean("resource_bound", false)) {
            creds = null
            prefs.edit { remove("creds") }
        }
    }

    val signedIn: Boolean get() = creds != null
    val email: String? get() = creds?.email
    val userId: String? get() = creds?.userId

    /** Opens the consent panel; [done] gets null on success or a short reason. */
    fun signIn(context: Context, done: (String?) -> Unit) {
        io.execute {
            val clientId = runCatching { prefs.getString("client_id", null) ?: register() }.getOrElse { error ->
                android.util.Log.w("NitorelSurf", "OAuth client registration failed", error)
                main.post { done(error.message ?: "register_failed") }
                return@execute
            }
            val verifier = random(48)
            val challenge = Base64.encodeToString(sha256(verifier.toByteArray()), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
            val state = random(24)
            val authorize = "$AUTH/api/auth/oauth2/authorize".toUri().buildUpon()
                .appendQueryParameter("response_type", "code")
                .appendQueryParameter("client_id", clientId)
                .appendQueryParameter("redirect_uri", REDIRECT)
                .appendQueryParameter("scope", SCOPE)
                .appendQueryParameter("state", state)
                .appendQueryParameter("code_challenge", challenge)
                .appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("resource", RESOURCE)
                .appendQueryParameter("prompt", "consent")
                .build().toString()
            main.post {
                AuthPanel(context, authorize) { callback ->
                    if (callback == null) return@AuthPanel done("cancelled")
                    val uri = callback.toUri()
                    val code = uri.getQueryParameter("code")
                    if (uri.getQueryParameter("state") != state || code.isNullOrEmpty()) {
                        return@AuthPanel done(uri.getQueryParameter("error") ?: "bad_callback")
                    }
                    io.execute {
                        val error = runCatching { exchange(clientId, code, verifier); null }.getOrElse { it.message ?: "token_failed" }
                        main.post { done(error) }
                    }
                }.show()
            }
        }
    }

    fun signOut() {
        val old = creds ?: return
        creds = null
        prefs.edit { remove("creds") }
        io.execute {
            val tokens = listOfNotNull(old.refreshToken?.let { it to "refresh_token" }, old.accessToken to "access_token")
            tokens.forEach { (token, hint) ->
                runCatching { post("$AUTH/api/auth/oauth2/revoke", form("token" to token, "token_type_hint" to hint, "client_id" to old.clientId), null) }
            }
        }
    }

    /**
     * A sync.nitorel.com request with the account's token, retried once with a fresh token on 401.
     * Blocking: call it on [io]. Answers 401 when signed out.
     */
    fun sync(method: String, pathAndQuery: String, body: String? = null, headers: Map<String, String> = emptyMap()): Http {
        for (force in listOf(false, true)) {
            val token = accessToken(force) ?: return Http(401, null, "")
            // Uncompressed, so Cloudflare keeps the strong ETag that If-Match must echo: a compressed
            // answer carries a weak W/"…" tag, which sync.nitorel.com refuses with 428.
            val sent = headers + ("authorization" to "Bearer $token") + ("accept-encoding" to "identity")
            val answer = call(method, "$SYNC$pathAndQuery", body, sent)
            if (answer.status == 401 && !force) continue
            return answer.copy(etag = answer.etag?.removePrefix("W/"))
        }
        return Http(401, null, "")
    }

    private fun accessToken(force: Boolean): String? {
        val c = creds ?: return null
        if (!force && c.expiresAt > now() + 60) return c.accessToken
        val refresh = c.refreshToken ?: return null
        val answer = runCatching {
            post("$AUTH/api/auth/oauth2/token", form("grant_type" to "refresh_token", "refresh_token" to refresh, "client_id" to c.clientId, "resource" to RESOURCE), null)
        }.getOrNull() ?: return null
        if (answer.status == 400 || answer.status == 401) {
            // The refresh token was refused: the account is signed out here.
            creds = null
            prefs.edit { remove("creds") }
            return null
        }
        val json = runCatching { JSONObject(answer.body) }.getOrNull() ?: return null
        val access = json.optString("access_token").ifEmpty { return null }
        val next = c.copy(
            accessToken = access,
            refreshToken = json.optString("refresh_token").ifEmpty { refresh },
            expiresAt = now() + json.optLong("expires_in", 3600),
        )
        save(next)
        return access
    }

    private fun register(): String {
        val payload = JSONObject()
            .put("client_name", "Nitorel Surf Android")
            .put("redirect_uris", org.json.JSONArray(listOf(REDIRECT)))
            .put("token_endpoint_auth_method", "none")
            .put("grant_types", org.json.JSONArray(listOf("authorization_code", "refresh_token")))
            .put("response_types", org.json.JSONArray(listOf("code")))
            .put("scope", SCOPE)
        val answer = call("POST", "$AUTH/api/auth/oauth2/register", payload.toString(), mapOf("content-type" to "application/json"))
        if (answer.status !in 200..299) error("register_${answer.status}")
        val id = JSONObject(answer.body).optString("client_id").ifEmpty { error("register_no_client") }
        prefs.edit { putString("client_id", id) }
        return id
    }

    private fun exchange(clientId: String, code: String, verifier: String) {
        val answer = post(
            "$AUTH/api/auth/oauth2/token",
            form("grant_type" to "authorization_code", "code" to code, "redirect_uri" to REDIRECT, "client_id" to clientId, "code_verifier" to verifier, "resource" to RESOURCE),
            null,
        )
        if (answer.status == 401 || answer.status == 400) prefs.edit { remove("client_id") }
        if (answer.status !in 200..299) error("token_${answer.status}")
        val json = JSONObject(answer.body)
        val access = json.optString("access_token").ifEmpty { error("token_empty") }
        val profile = call("GET", "$AUTH/api/auth/oauth2/userinfo", null, mapOf("authorization" to "Bearer $access"))
        if (profile.status != 200) error("userinfo_${profile.status}")
        val user = JSONObject(profile.body)
        val sub = user.optString("sub").ifEmpty { error("userinfo_no_sub") }
        save(Creds(clientId, sub, user.optString("email"), access, json.optString("refresh_token").ifEmpty { null }, now() + json.optLong("expires_in", 3600)))
        prefs.edit { putBoolean("resource_bound", true) }
    }

    private fun post(url: String, form: String, extra: Map<String, String>?): Http =
        call("POST", url, form, mapOf("content-type" to "application/x-www-form-urlencoded") + (extra ?: emptyMap()))

    private fun form(vararg pairs: Pair<String, String>) =
        pairs.joinToString("&") { (k, v) -> "${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(v, "UTF-8")}" }

    private fun call(method: String, url: String, body: String?, headers: Map<String, String>): Http {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 20_000
            connection.readTimeout = 20_000
            connection.useCaches = false
            headers.forEach { (k, v) -> connection.setRequestProperty(k, v) }
            if (body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val text = stream?.use { input ->
                val bytes = input.readNBytesCompat(MAX_BYTES + 1)
                if (bytes.size > MAX_BYTES) error("response_too_large")
                String(bytes, Charsets.UTF_8)
            }.orEmpty()
            return Http(status, connection.getHeaderField("etag"), text)
        } finally {
            connection.disconnect()
        }
    }

    private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(16 * 1024)
        while (out.size() < limit) {
            val n = read(buffer, 0, minOf(buffer.size, limit - out.size()))
            if (n < 0) break
            out.write(buffer, 0, n)
        }
        return out.toByteArray()
    }

    // region Encrypted storage

    private fun save(next: Creds) {
        creds = next
        val json = JSONObject()
            .put("client_id", next.clientId).put("user_id", next.userId).put("email", next.email)
            .put("access_token", next.accessToken).put("refresh_token", next.refreshToken ?: JSONObject.NULL)
            .put("expires_at", next.expiresAt)
        prefs.edit { putString("creds", encrypt(json.toString())) }
    }

    private fun load(): Creds? = runCatching {
        val json = JSONObject(decrypt(prefs.getString("creds", null) ?: return null))
        Creds(
            json.getString("client_id"),
            json.getString("user_id"),
            json.optString("email"),
            json.getString("access_token"),
            json.optString("refresh_token").takeIf { it.isNotEmpty() && !json.isNull("refresh_token") },
            json.optLong("expires_at"),
        )
    }.getOrNull()

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(text: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val sealed = cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    private fun decrypt(stored: String): String {
        val sealed = Base64.decode(stored, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, 12))
        return String(cipher.doFinal(sealed, 12, sealed.size - 12), Charsets.UTF_8)
    }

    // endregion

    private fun now() = System.currentTimeMillis() / 1000

    private fun random(bytes: Int): String {
        val b = ByteArray(bytes).also { SecureRandom().nextBytes(it) }
        return Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }

    private fun sha256(data: ByteArray) = MessageDigest.getInstance("SHA-256").digest(data)

    /** The consent page in a panel. Only Nitorel's own sign-in pages may load; the redirect is caught. */
    private class AuthPanel(context: Context, private val url: String, private val done: (String?) -> Unit) :
        FullScreenPanel(context, context.getString(R.string.nitorel_account)) {
        private var answered = false

        @SuppressLint("SetJavaScriptEnabled")
        private val web = WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.setSupportMultipleWindows(false)
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    val target = request.url.toString()
                    if (!target.startsWith(REDIRECT)) return null
                    Handler(Looper.getMainLooper()).post { finish(target) }
                    return WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(ByteArray(0)))
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val target = request.url.toString()
                    if (target.startsWith(REDIRECT)) {
                        finish(target)
                        return true
                    }
                    val host = request.url.host.orEmpty()
                    if (request.url.scheme == "https" && host in ALLOWED_HOSTS) return false
                    Toast.makeText(
                        context,
                        if (host.endsWith("google.com")) R.string.google_sign_in_blocked else R.string.page_error,
                        Toast.LENGTH_LONG,
                    ).show()
                    return true
                }

                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    if (url?.startsWith(REDIRECT) == true) finish(url)
                }
            }
        }

        init {
            content.addView(web)
            dialog.setOnDismissListener {
                web.destroy()
                if (!answered) {
                    answered = true
                    done(null)
                }
            }
            web.loadUrl(url)
        }

        private fun finish(callback: String) {
            if (answered) return
            answered = true
            web.stopLoading()
            dialog.dismiss()
            done(callback)
        }
    }

    private companion object {
        const val AUTH = "https://auth.nitorel.com"
        const val SYNC = "https://sync.nitorel.com"
        const val REDIRECT = "http://127.0.0.1:47824/surf-callback"
        const val SCOPE = "openid profile email offline_access sync:vault"

        /**
         * The audience auth.nitorel.com binds tokens to. sync.nitorel.com accepts only tokens for it,
         * so it goes on the authorize, code and refresh requests.
         */
        const val RESOURCE = "https://mcp.nitorel.com/mcp"
        const val KEY_ALIAS = "nitorel_account"
        const val MAX_BYTES = 2 * 1024 * 1024
        val ALLOWED_HOSTS = setOf("auth.nitorel.com", "nitorel.com", "www.nitorel.com")
    }
}
