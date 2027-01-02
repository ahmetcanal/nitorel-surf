package com.nitorel.surf

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Portable Dotfiles settings bundle (`nitorel-surf-settings-v1`) compatible with desktop Nitorel Surf.
 * Strictly excludes passwords, cookies, OAuth tokens, sync passphrases, and API keys.
 */
object SettingsBundle {
    const val SCHEMA = "nitorel-surf-settings-v1"

    fun exportJson(context: Context, blocker: ContentBlocker, rules: NavigationRules): String {
        val settings = JSONObject()
        val langMode = AppLanguage.current(context)
        if (langMode == AppLanguage.Mode.TR) settings.put("app_language", "tr")
        else if (langMode == AppLanguage.Mode.EN) settings.put("app_language", "en")

        val mode = Appearance.current(context)
        if (mode == Appearance.Mode.DARK) settings.put("app_style", "dark")
        else if (mode == Appearance.Mode.LIGHT) settings.put("app_style", "light")

        settings.put("app_theme", Appearance.currentPalette(context).id)
        settings.put("app_accent_color", Appearance.currentAccentHex(context))

        if (AddressInput.isUsingCustomEngine()) {
            settings.put("search_engine", "custom")
            settings.put("custom_search_name", AddressInput.customEngineName.orEmpty())
            settings.put("custom_search_url", AddressInput.customEngineTemplate.orEmpty())
        } else {
            settings.put("search_engine", AddressInput.activeEngine.id)
        }

        val bangsArr = JSONArray()
        AddressInput.customBangs.forEach { b ->
            bangsArr.put(
                JSONObject()
                    .put("shortcut", b.shortcut)
                    .put("name", b.name)
                    .put("template", b.template),
            )
        }
        settings.put("custom_search_bangs", bangsArr)

        settings.put("ai_provider", if (OpenAiClient.isEnabled(context)) "openai-compatible" else "default")
        settings.put("ai_openai_base_url", OpenAiClient.baseUrl(context))
        settings.put("ai_openai_model", OpenAiClient.model(context))
        val profilesArr = JSONArray()
        OpenAiClient.listProfiles(context).forEach { p ->
            profilesArr.put(
                JSONObject()
                    .put("id", p.id)
                    .put("name", p.name)
                    .put("baseUrl", p.baseUrl)
                    .put("model", p.model),
            )
        }
        settings.put("ai_profiles", profilesArr)
        settings.put("ai_active_profile_id", OpenAiClient.activeProfileId(context))

        settings.put("adblockerEnabled", blocker.enabled)
        settings.put("https_upgrade", rules.httpsFirst)
        settings.put("strip_tracking_params", rules.stripTracking)

        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.format(Date())

        return JSONObject()
            .put("schema", SCHEMA)
            .put("exportedAt", iso)
            .put("settings", settings)
            .toString(2)
    }

    data class ImportResult(val ok: Boolean, val appliedCount: Int)

    fun importJson(context: Context, rawJson: String, blocker: ContentBlocker, rules: NavigationRules): ImportResult {
        return runCatching {
            val root = JSONObject(rawJson)
            if (root.optString("schema") != SCHEMA) return ImportResult(false, 0)
            val s = root.optJSONObject("settings") ?: return ImportResult(false, 0)
            var count = 0

            if (s.has("app_theme")) {
                Appearance.setPalette(context, Appearance.ThemePalette.fromId(s.optString("app_theme")))
                count++
            }
            if (s.has("app_accent_color")) {
                Appearance.setAccentHex(context, s.optString("app_accent_color"))
                count++
            }
            if (s.has("app_style")) {
                when (s.optString("app_style")) {
                    "dark" -> { Appearance.set(context, Appearance.Mode.DARK); count++ }
                    "light" -> { Appearance.set(context, Appearance.Mode.LIGHT); count++ }
                }
            }
            val customUrl = s.optString("custom_search_url").trim()
            if (s.optString("search_engine") == "custom" && AddressInput.isValidCustomTemplate(customUrl)) {
                AddressInput.setCustomSearchEngine(context, s.optString("custom_search_name"), customUrl)
                count++
            } else if (s.has("search_engine")) {
                val eng = AddressInput.SearchEngine.fromId(s.optString("search_engine"))
                AddressInput.setSearchEngine(context, eng)
                count++
            }
            s.optJSONArray("custom_search_bangs")?.let { arr ->
                val bangs = buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val sc = o.optString("shortcut").trim().lowercase().trimStart('@', '!')
                        val tpl = o.optString("template").trim()
                        val name = o.optString("name").trim().ifEmpty { sc.uppercase() }
                        if (sc.isNotEmpty() && AddressInput.isValidCustomTemplate(tpl)) {
                            add(AddressInput.SearchBang(sc, name, tpl))
                        }
                    }
                }
                AddressInput.saveCustomBangs(context, bangs)
                count++
            }
            if (s.has("ai_openai_base_url") || s.has("ai_provider")) {
                val enabled = s.optString("ai_provider") == "openai-compatible"
                val base = s.optString("ai_openai_base_url")
                val model = s.optString("ai_openai_model")
                if (OpenAiClient.saveConfig(context, enabled, base, model)) count++
            }
            s.optJSONArray("ai_profiles")?.let { arr ->
                val profiles = buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val id = o.optString("id").trim()
                        val name = o.optString("name").trim()
                        val base = OpenAiClient.sanitizeBaseUrl(o.optString("baseUrl")) ?: continue
                        val model = o.optString("model").trim()
                        if (id.isNotEmpty() && model.isNotEmpty()) {
                            add(OpenAiClient.Profile(id, name.ifEmpty { model }, base, model))
                        }
                    }
                }
                OpenAiClient.saveProfiles(context, profiles, s.optString("ai_active_profile_id"))
                count++
            }
            if (s.has("adblockerEnabled")) {
                blocker.enabled = s.optBoolean("adblockerEnabled", true)
                count++
            }
            if (s.has("https_upgrade")) {
                rules.httpsFirst = s.optBoolean("https_upgrade", true)
                count++
            }
            if (s.has("strip_tracking_params")) {
                rules.stripTracking = s.optBoolean("strip_tracking_params", true)
                count++
            }
            ImportResult(count > 0, count)
        }.getOrDefault(ImportResult(false, 0))
    }
}
