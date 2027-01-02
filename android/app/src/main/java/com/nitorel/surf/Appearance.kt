package com.nitorel.surf

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.edit

/** Light, dark, or whatever the phone uses — plus desktop-synced 7 theme palettes & accent color. */
object Appearance {
    enum class Mode(val night: Int, val label: Int) {
        SYSTEM(AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM, R.string.appearance_system),
        LIGHT(AppCompatDelegate.MODE_NIGHT_NO, R.string.appearance_light),
        DARK(AppCompatDelegate.MODE_NIGHT_YES, R.string.appearance_dark),
    }

    data class PaletteColors(
        val bg: Int,
        val surface: Int,
        val dot: Int,
        val accent: Int,
        val ink: Int,
        val muted: Int,
    )

    enum class ThemePalette(
        val id: String,
        val label: Int,
        val light: PaletteColors,
        val dark: PaletteColors,
    ) {
        PAPER(
            "paper",
            R.string.theme_paper,
            PaletteColors(0xFFFBF6EC.toInt(), 0xFFEFE4CF.toInt(), 0xFFD9CFBD.toInt(), 0xFFC9853E.toInt(), 0xFF1B1712.toInt(), 0xFF5B544A.toInt()),
            PaletteColors(0xFF1C1915.toInt(), 0xFF24201A.toInt(), 0xFF3A342B.toInt(), 0xFFF2C48D.toInt(), 0xFFEFE4CF.toInt(), 0xFFB9AE9C.toInt()),
        ),
        SNOW(
            "snow",
            R.string.theme_snow,
            PaletteColors(0xFFFAFAFA.toInt(), 0xFFF0F2F5.toInt(), 0xFFD5DAE3.toInt(), 0xFF2563EB.toInt(), 0xFF14161A.toInt(), 0xFF525866.toInt()),
            PaletteColors(0xFF111214.toInt(), 0xFF181A1E.toInt(), 0xFF2C3038.toInt(), 0xFF60A5FA.toInt(), 0xFFECEFF4.toInt(), 0xFF9EA6B5.toInt()),
        ),
        SEPIA(
            "sepia",
            R.string.theme_sepia,
            PaletteColors(0xFFF4ECD8.toInt(), 0xFFE8DCC2.toInt(), 0xFFD2C1A0.toInt(), 0xFFA16207.toInt(), 0xFF2C2218.toInt(), 0xFF6B5A45.toInt()),
            PaletteColors(0xFF201B16.toInt(), 0xFF29221B.toInt(), 0xFF40362A.toInt(), 0xFFEAB308.toInt(), 0xFFF0E6D2.toInt(), 0xFFBFA98B.toInt()),
        ),
        FOREST(
            "forest",
            R.string.theme_forest,
            PaletteColors(0xFFF1F5F0.toInt(), 0xFFE2ECE1.toInt(), 0xFFC5D7C6.toInt(), 0xFF2F7D57.toInt(), 0xFF16231B.toInt(), 0xFF4A6354.toInt()),
            PaletteColors(0xFF121A15.toInt(), 0xFF19241D.toInt(), 0xFF2C3E32.toInt(), 0xFF6EE7B7.toInt(), 0xFFE3EFE6.toInt(), 0xFF9DB7A6.toInt()),
        ),
        OCEAN(
            "ocean",
            R.string.theme_ocean,
            PaletteColors(0xFFF0F5F9.toInt(), 0xFFE1EBF3.toInt(), 0xFFC3D5E5.toInt(), 0xFF0284C7.toInt(), 0xFF12202D.toInt(), 0xFF4B647A.toInt()),
            PaletteColors(0xFF101822.toInt(), 0xFF172331.toInt(), 0xFF293C50.toInt(), 0xFF38BDF8.toInt(), 0xFFE4EEF7.toInt(), 0xFF97B2C9.toInt()),
        ),
        NORD(
            "nord",
            R.string.theme_nord,
            PaletteColors(0xFFECEFF4.toInt(), 0xFFE5E9F0.toInt(), 0xFFCDD5E0.toInt(), 0xFF5E81AC.toInt(), 0xFF2E3440.toInt(), 0xFF4C566A.toInt()),
            PaletteColors(0xFF2E3440.toInt(), 0xFF3B4252.toInt(), 0xFF4C566A.toInt(), 0xFF88C0D0.toInt(), 0xFFECEFF4.toInt(), 0xFFD8DEE9.toInt()),
        ),
        MIDNIGHT(
            "midnight",
            R.string.theme_midnight,
            PaletteColors(0xFFF4F2FB.toInt(), 0xFFE8E4F5.toInt(), 0xFFCFC8E6.toInt(), 0xFF7C3AED.toInt(), 0xFF1D1830.toInt(), 0xFF5B5378.toInt()),
            PaletteColors(0xFF12111D.toInt(), 0xFF1B192B.toInt(), 0xFF312D4D.toInt(), 0xFFA78BFA.toInt(), 0xFFECE9F8.toInt(), 0xFFA9A2C8.toInt()),
        );

        companion object {
            fun fromId(raw: String?): ThemePalette =
                entries.firstOrNull { it.id.equals(raw?.trim(), ignoreCase = true) } ?: PAPER
        }
    }

    data class AccentSwatch(val hex: String, val color: Int, val label: Int)

    val ACCENT_OPTIONS = listOf(
        AccentSwatch("#c9853e", 0xFFC9853E.toInt(), R.string.accent_amber),
        AccentSwatch("#2563eb", 0xFF2563EB.toInt(), R.string.accent_cobalt),
        AccentSwatch("#2f7d57", 0xFF2F7D57.toInt(), R.string.accent_emerald),
        AccentSwatch("#0284c7", 0xFF0284C7.toInt(), R.string.accent_ocean),
        AccentSwatch("#7c3aed", 0xFF7C3AED.toInt(), R.string.accent_violet),
        AccentSwatch("#be123c", 0xFFBE123C.toInt(), R.string.accent_crimson),
        AccentSwatch("#d97706", 0xFFD97706.toInt(), R.string.accent_honey),
        AccentSwatch("#0d9488", 0xFF0D9488.toInt(), R.string.accent_teal),
    )

    val ACCENT_SWATCHES = ACCENT_OPTIONS.map { it.hex }

    private const val PREFS = "appearance"
    private const val KEY = "mode"
    private const val KEY_PALETTE = "theme_palette"
    private const val KEY_ACCENT = "custom_accent"
    private const val KEY_INTRO_DONE = "intro_completed"
    private val HEX_RE = Regex("^#[0-9a-fA-F]{6}$")

    fun current(context: Context): Mode {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
        return Mode.entries.firstOrNull { it.name == saved } ?: Mode.SYSTEM
    }

    fun currentPalette(context: Context): ThemePalette {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PALETTE, null)
        return ThemePalette.fromId(saved)
    }

    fun setPalette(context: Context, palette: ThemePalette) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putString(KEY_PALETTE, palette.id)
        }
    }

    fun sanitizeAccentHex(raw: String?): String {
        val trimmed = raw?.trim()?.lowercase().orEmpty()
        return if (HEX_RE.matches(trimmed)) trimmed else ""
    }

    fun currentAccentHex(context: Context): String {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ACCENT, "")
        return sanitizeAccentHex(saved)
    }

    fun setAccentHex(context: Context, raw: String?) {
        val clean = sanitizeAccentHex(raw)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putString(KEY_ACCENT, clean)
        }
    }

    fun isDarkActive(context: Context): Boolean = when (current(context)) {
        Mode.DARK -> true
        Mode.LIGHT -> false
        Mode.SYSTEM ->
            (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }

    fun previewColorsFor(context: Context, palette: ThemePalette): PaletteColors =
        if (isDarkActive(context)) palette.dark else palette.light

    fun accentLabel(context: Context): String {
        val hex = currentAccentHex(context)
        if (hex.isEmpty()) return context.getString(R.string.accent_color_default)
        val named = ACCENT_OPTIONS.firstOrNull { it.hex.equals(hex, ignoreCase = true) }
        return if (named != null) {
            "${context.getString(named.label)} (${hex.uppercase()})"
        } else {
            hex.uppercase()
        }
    }

    fun contrastInk(color: Int): Int {
        val r = ((color shr 16) and 0xFF) / 255.0
        val g = ((color shr 8) and 0xFF) / 255.0
        val b = (color and 0xFF) / 255.0
        val luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
        return if (luminance > 0.56) 0xFF1B1712.toInt() else 0xFFFFFFFF.toInt()
    }

    fun resolvedColors(context: Context): PaletteColors {
        val palette = currentPalette(context)
        val base = if (isDarkActive(context)) palette.dark else palette.light
        val accentHex = currentAccentHex(context)
        if (accentHex.isEmpty()) return base
        val parsed = runCatching { Color.parseColor(accentHex) }.getOrNull() ?: return base
        return base.copy(accent = parsed)
    }

    fun isIntroCompleted(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_INTRO_DONE, false)

    fun setIntroCompleted(context: Context, done: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
            putBoolean(KEY_INTRO_DONE, done)
        }
    }

    /** Applies the saved choice; call before the activity is created. */
    fun apply(context: Context) {
        val night = current(context).night
        if (AppCompatDelegate.getDefaultNightMode() != night) AppCompatDelegate.setDefaultNightMode(night)
    }

    @Suppress("DEPRECATION")
    fun restore(context: Context) {
        val mode = current(context)
        if (mode == Mode.SYSTEM) return
        val wanted = if (mode == Mode.DARK) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
        listOf(context.resources, context.applicationContext.resources).distinct().forEach { res ->
            val config = res.configuration
            if (config.uiMode and Configuration.UI_MODE_NIGHT_MASK == wanted) return@forEach
            val fixed = Configuration(config).apply { uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or wanted }
            res.updateConfiguration(fixed, res.displayMetrics)
        }
    }

    /** Saves and applies [mode]; AppCompat recreates open activities with the new colours. */
    fun set(context: Context, mode: Mode) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putString(KEY, mode.name) }
        AppCompatDelegate.setDefaultNightMode(mode.night)
    }
}
