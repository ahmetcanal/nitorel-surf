package com.nitorel.surf

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean

/**
 * OpenAI-compatible AI server client for Android (Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI).
 * Mirrors desktop's `openaiCompatiblePolicy.ts` & `openaiCompatibleClient.ts`:
 *  - Accepts `https://` for any host and `http://` ONLY for loopback/LAN hosts.
 *  - Supports multiple saved profiles and SSE streaming (`stream: true`) with JSON fallback.
 */
object OpenAiClient {
    data class Preset(val id: String, val label: String, val baseUrl: String, val sampleModel: String)

    data class Profile(
        val id: String,
        val name: String,
        val baseUrl: String,
        val model: String,
    )

    val PRESETS: List<Preset> = listOf(
        Preset("ollama", "Ollama (LAN)", "http://192.168.1.10:11434/v1", "llama3.2"),
        Preset("lmstudio", "LM Studio (LAN)", "http://192.168.1.10:1234/v1", "local-model"),
        Preset("openrouter", "OpenRouter", "https://openrouter.ai/api/v1", "openai/gpt-4o-mini"),
        Preset("openai", "OpenAI", "https://api.openai.com/v1", "gpt-4o-mini"),
    )

    private const val PREFS = "nitorel_openai_compat"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_BASE_URL = "base_url"
    private const val KEY_MODEL = "model"
    private const val KEY_API_KEY = "api_key"
    private const val KEY_PROFILES = "profiles"
    private const val KEY_ACTIVE_PROFILE = "active_profile"
    private const val MAX_CONTEXT_CHARS = 12_000

    fun sanitizeBaseUrl(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > 500) return null
        val lower = trimmed.lowercase()
        val isHttps = lower.startsWith("https://")
        val isHttp = lower.startsWith("http://")
        if (!isHttps && !isHttp) return null
        if (trimmed.contains('?') || trimmed.contains('#')) return null
        val after = trimmed.substringAfter("://")
        val authority = after.substringBefore('/')
        if (authority.isEmpty() || authority.contains('@')) return null
        val host = if (authority.startsWith('[')) {
            authority.substringAfter('[').substringBefore(']', "")
        } else {
            authority.substringBefore(':')
        }
        if (host.isEmpty()) return null
        if (isHttp && !NavigationRules.isLocalHost(host)) return null

        val scheme = if (isHttps) "https" else "http"
        var path = if (after.contains('/')) "/" + after.substringAfter('/') else ""
        path = path.trimEnd('/')
        path = path.replace(Regex("/chat/completions$", RegexOption.IGNORE_CASE), "")
        path = path.replace(Regex("/models$", RegexOption.IGNORE_CASE), "")
        path = path.trimEnd('/')
        return "$scheme://$authority$path"
    }

    fun buildChatCompletionsUrl(baseUrl: String): String? {
        val clean = sanitizeBaseUrl(baseUrl) ?: return null
        val after = clean.substringAfter("://")
        val hasPath = after.contains('/')
        return if (hasPath) "$clean/chat/completions" else "$clean/v1/chat/completions"
    }

    fun isEnabled(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, false)

    fun baseUrl(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_BASE_URL, "").orEmpty()

    fun model(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_MODEL, "").orEmpty()

    fun hasApiKey(context: Context): Boolean =
        !context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_API_KEY, "").isNullOrBlank()

    fun isConfigured(context: Context): Boolean =
        isEnabled(context) && sanitizeBaseUrl(baseUrl(context)) != null && model(context).isNotBlank()

    fun saveConfig(
        context: Context,
        enabled: Boolean,
        baseUrlRaw: String,
        modelRaw: String,
        apiKeyRaw: String? = null,
        clearKey: Boolean = false,
    ): Boolean {
        val cleanBase = if (baseUrlRaw.isBlank()) "" else sanitizeBaseUrl(baseUrlRaw) ?: return false
        val cleanModel = modelRaw.trim().take(160)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putBoolean(KEY_ENABLED, enabled)
            putString(KEY_BASE_URL, cleanBase)
            putString(KEY_MODEL, cleanModel)
            if (clearKey) {
                remove(KEY_API_KEY)
            } else if (!apiKeyRaw.isNullOrBlank()) {
                putString(KEY_API_KEY, apiKeyRaw.trim().take(320))
            }
        }
        return true
    }

    fun listProfiles(context: Context): List<Profile> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PROFILES, null)
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val id = o.optString("id").trim()
                    val name = o.optString("name").trim()
                    val base = sanitizeBaseUrl(o.optString("baseUrl")) ?: continue
                    val model = o.optString("model").trim()
                    if (id.isNotEmpty() && model.isNotEmpty()) {
                        add(Profile(id, name.ifEmpty { model }, base, model))
                    }
                }
            }
        }.getOrDefault(emptyList())
    }

    fun activeProfileId(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ACTIVE_PROFILE, "").orEmpty()

    fun saveProfiles(context: Context, profiles: List<Profile>, activeId: String? = null) {
        val arr = JSONArray()
        profiles.take(12).forEach { p ->
            arr.put(
                JSONObject()
                    .put("id", p.id)
                    .put("name", p.name)
                    .put("baseUrl", p.baseUrl)
                    .put("model", p.model),
            )
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putString(KEY_PROFILES, arr.toString())
            if (activeId != null) putString(KEY_ACTIVE_PROFILE, activeId)
        }
    }

    fun upsertProfile(context: Context, nameRaw: String, baseUrlRaw: String, modelRaw: String, apiKeyRaw: String? = null): Boolean {
        val cleanBase = sanitizeBaseUrl(baseUrlRaw) ?: return false
        val cleanModel = modelRaw.trim().take(160)
        if (cleanModel.isEmpty()) return false
        val cleanName = nameRaw.trim().take(64).ifEmpty { cleanModel }
        val id = "p-${System.currentTimeMillis().toString(36)}"
        val next = listProfiles(context).filterNot { it.name.equals(cleanName, ignoreCase = true) } +
            Profile(id, cleanName, cleanBase, cleanModel)
        saveProfiles(context, next, id)
        saveConfig(context, enabled = true, baseUrlRaw = cleanBase, modelRaw = cleanModel, apiKeyRaw = apiKeyRaw)
        return true
    }

    fun activateProfile(context: Context, id: String): Boolean {
        val found = listProfiles(context).firstOrNull { it.id == id } ?: return false
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putString(KEY_ACTIVE_PROFILE, found.id)
            putBoolean(KEY_ENABLED, true)
            putString(KEY_BASE_URL, found.baseUrl)
            putString(KEY_MODEL, found.model)
        }
        return true
    }

    fun parseSseLine(line: String): Pair<Boolean, String> {
        val trimmed = line.trim()
        if (!trimmed.startsWith("data:")) return false to ""
        val payload = trimmed.removePrefix("data:").trim()
        if (payload.isEmpty()) return false to ""
        if (payload == "[DONE]") return true to ""
        return runCatching {
            val obj = JSONObject(payload)
            val choices = obj.optJSONArray("choices") ?: return false to ""
            if (choices.length() == 0) return false to ""
            val first = choices.optJSONObject(0) ?: return false to ""
            val delta = first.optJSONObject("delta")?.optString("content")
                ?.takeIf { it.isNotEmpty() }
                ?: first.optString("text").takeIf { it.isNotEmpty() }
                ?: first.optJSONObject("message")?.optString("content").orEmpty()
            false to delta
        }.getOrDefault(false to "")
    }

    sealed class StreamResult {
        data class Ok(val text: String, val model: String) : StreamResult()
        data class Error(val message: String) : StreamResult()
    }

    /** Runs a streaming OpenAI-compatible completion on the caller's background thread. */
    fun streamSummarize(
        context: Context,
        kind: String,
        title: String,
        contentText: String,
        prompt: String,
        cancelled: AtomicBoolean,
        onChunk: (String) -> Unit,
    ): StreamResult {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val endpoint = buildChatCompletionsUrl(prefs.getString(KEY_BASE_URL, "").orEmpty())
            ?: return StreamResult.Error(context.getString(R.string.ai_server_invalid))
        val modelName = prefs.getString(KEY_MODEL, "").orEmpty().trim()
        if (modelName.isEmpty()) return StreamResult.Error(context.getString(R.string.ai_server_invalid))
        val apiKey = prefs.getString(KEY_API_KEY, "").orEmpty().trim()

        val systemText = if (AppLanguage.activeLanguageCode() == "en") {
            "You are the concise, accurate reading assistant inside Nitorel Surf browser."
        } else {
            "Sen Nitorel Surf tarayıcısının özlü ve doğru okuma asistanısın. Türkçe yanıt ver."
        }
        val clippedContext = contentText.trim().take(MAX_CONTEXT_CHARS)
        val userBody = buildString {
            if (title.isNotBlank()) append(title.trim().take(200)).append("\n\n")
            append(clippedContext)
            append("\n\n---\n")
            append(prompt)
        }

        val payload = JSONObject()
            .put("model", modelName)
            .put("temperature", 0.35)
            .put("max_tokens", 1024)
            .put("stream", true)
            .put(
                "messages",
                JSONArray()
                    .put(JSONObject().put("role", "system").put("content", systemText))
                    .put(JSONObject().put("role", "user").put("content", "$kind:\n$userBody")),
            )

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15_000
                readTimeout = 45_000
                instanceFollowRedirects = false
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "text/event-stream, application/json")
                if (apiKey.isNotEmpty()) setRequestProperty("Authorization", "Bearer $apiKey")
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(StandardCharsets.UTF_8)) }

            val code = conn.responseCode
            if (code !in 200..299) {
                return StreamResult.Error(context.getString(R.string.ai_server_http_error, code))
            }

            val ct = conn.contentType.orEmpty().lowercase()
            if (ct.contains("application/json")) {
                val raw = conn.inputStream.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
                val json = JSONObject(raw)
                val answer = json.optJSONArray("choices")
                    ?.optJSONObject(0)
                    ?.optJSONObject("message")
                    ?.optString("content")
                    .orEmpty()
                    .trim()
                if (answer.isEmpty()) return StreamResult.Error(context.getString(R.string.ai_server_empty))
                onChunk(answer)
                return StreamResult.Ok(answer, modelName)
            }

            val full = StringBuilder()
            BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8)).use { reader ->
                while (!cancelled.get()) {
                    val line = reader.readLine() ?: break
                    val (done, delta) = parseSseLine(line)
                    if (delta.isNotEmpty()) {
                        full.append(delta)
                        onChunk(delta)
                    }
                    if (done) break
                }
            }
            val answer = full.toString().trim()
            if (answer.isEmpty()) {
                StreamResult.Error(context.getString(R.string.ai_server_empty))
            } else {
                StreamResult.Ok(answer, modelName)
            }
        } catch (_: Exception) {
            StreamResult.Error(context.getString(R.string.ai_server_connect_error))
        } finally {
            conn?.disconnect()
        }
    }
}
