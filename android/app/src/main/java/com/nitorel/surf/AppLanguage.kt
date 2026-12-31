package com.nitorel.surf

import android.content.Context
import android.content.res.Configuration
import android.os.LocaleList
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.edit
import androidx.core.os.LocaleListCompat
import java.util.Locale

/** App display language: system default, Turkish, or English; kept across launches. */
object AppLanguage {
    enum class Mode(val key: String, val tag: String?, val label: Int) {
        SYSTEM("system", null, R.string.language_system),
        TR("tr", "tr", R.string.language_turkish),
        EN("en", "en", R.string.language_english),
    }

    private const val PREFS = "language"
    private const val KEY_MODE = "mode"
    private const val KEY_PROMPTED = "prompted"

    /** Normalizes a stored preference or BCP-47/underscore language tag into a supported [Mode]. */
    fun normalizeMode(raw: String?): Mode {
        val clean = raw?.trim()?.lowercase(Locale.ROOT)?.replace('_', '-') ?: return Mode.SYSTEM
        if (clean.isEmpty() || clean == Mode.SYSTEM.key) return Mode.SYSTEM
        return when (clean.substringBefore('-')) {
            "tr" -> Mode.TR
            "en" -> Mode.EN
            else -> Mode.SYSTEM
        }
    }

    /** BCP-47 tag string for [AppCompatDelegate.setApplicationLocales]; empty means system default. */
    fun languageTagFor(mode: Mode): String = mode.tag.orEmpty()

    /** Whether the first-run language picker should be shown. */
    fun shouldPromptOnFirstRun(prompted: Boolean, savedMode: String?): Boolean =
        !prompted && savedMode.isNullOrBlank()

    /** The language option to highlight first based on the device's current locale. */
    fun defaultHighlightFor(systemLocale: Locale = Locale.getDefault()): Mode =
        if (systemLocale.language.equals("tr", ignoreCase = true)) Mode.TR else Mode.EN

    /**
     * Resolves the effective language code (e.g. `"tr"` or `"en"`) from an optional per-app locale
     * tag, falling back to [systemLocale] and finally `"en"`.
     */
    fun resolveLanguageCode(appLocaleTag: String?, systemLocale: Locale = Locale.getDefault()): String {
        val appPrimary = appLocaleTag?.trim()?.lowercase(Locale.ROOT)?.replace('_', '-')
            ?.substringBefore('-')
            ?.takeIf { it.isNotEmpty() }
        if (appPrimary != null) return appPrimary
        val sysPrimary = systemLocale.language.trim().lowercase(Locale.ROOT)
        return sysPrimary.ifEmpty { "en" }
    }

    /** Active [Locale] respecting AppCompat per-app locales, falling back to the system default. */
    fun activeLocale(fallback: Locale = Locale.getDefault()): Locale =
        runCatching { AppCompatDelegate.getApplicationLocales()[0] }.getOrNull() ?: fallback

    /** Active 2-letter language code for features like Google Translate and search suggestions. */
    fun activeLanguageCode(fallback: Locale = Locale.getDefault()): String {
        val appTag = runCatching { AppCompatDelegate.getApplicationLocales()[0]?.toLanguageTag() }.getOrNull()
        return resolveLanguageCode(appTag, fallback)
    }

    fun current(context: Context): Mode {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val saved = prefs.getString(KEY_MODE, null)
        if (!saved.isNullOrBlank()) return normalizeMode(saved)
        val appTag = runCatching { AppCompatDelegate.getApplicationLocales()[0]?.toLanguageTag() }.getOrNull()
        return normalizeMode(appTag)
    }

    fun hasBeenSelected(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return !shouldPromptOnFirstRun(
            prompted = prefs.getBoolean(KEY_PROMPTED, false),
            savedMode = prefs.getString(KEY_MODE, null),
        )
    }

    fun markPrompted(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putBoolean(KEY_PROMPTED, true)
        }
    }

    /** Applies the saved choice on startup; call before super.onCreate(). */
    fun apply(context: Context) {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_MODE, null)
            ?: return
        val wanted = localeListFor(normalizeMode(saved))
        if (AppCompatDelegate.getApplicationLocales().toLanguageTags() != wanted.toLanguageTags()) {
            AppCompatDelegate.setApplicationLocales(wanted)
        }
    }

    /**
     * Creating a WebView can reset resource locales to the phone's default on Android 10–12
     * (the same WebView quirk handled by [Appearance.restore]). Re-applies an explicit choice.
     */
    @Suppress("DEPRECATION")
    fun restore(context: Context) {
        val tag = current(context).tag ?: return
        val wanted = Locale.forLanguageTag(tag)
        listOf(context.resources, context.applicationContext.resources).distinct().forEach { res ->
            val config = res.configuration
            if (config.locales[0]?.language.equals(wanted.language, ignoreCase = true)) return@forEach
            val fixed = Configuration(config).apply {
                setLocales(LocaleList(wanted))
            }
            res.updateConfiguration(fixed, res.displayMetrics)
        }
    }

    /** Saves [mode], marks first-run selection done, and applies immediately via AppCompat. */
    fun set(context: Context, mode: Mode) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putString(KEY_MODE, mode.key)
            putBoolean(KEY_PROMPTED, true)
        }
        AppCompatDelegate.setApplicationLocales(localeListFor(mode))
    }

    private fun localeListFor(mode: Mode): LocaleListCompat =
        if (mode.tag == null) LocaleListCompat.getEmptyLocaleList() else LocaleListCompat.forLanguageTags(mode.tag)
}
