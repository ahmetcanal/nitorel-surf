package com.nitorel.surf

import android.content.Context
import android.content.res.Configuration
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.edit

/** Light, dark, or whatever the phone uses; kept across launches. */
object Appearance {
    enum class Mode(val night: Int, val label: Int) {
        SYSTEM(AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM, R.string.appearance_system),
        LIGHT(AppCompatDelegate.MODE_NIGHT_NO, R.string.appearance_light),
        DARK(AppCompatDelegate.MODE_NIGHT_YES, R.string.appearance_dark),
    }

    private const val PREFS = "appearance"
    private const val KEY = "mode"

    fun current(context: Context): Mode {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
        return Mode.entries.firstOrNull { it.name == saved } ?: Mode.SYSTEM
    }

    /** Applies the saved choice; call before the activity is created. */
    fun apply(context: Context) {
        val night = current(context).night
        if (AppCompatDelegate.getDefaultNightMode() != night) AppCompatDelegate.setDefaultNightMode(night)
    }

    /**
     * Creating a WebView resets the resources it touches to the phone's light/dark setting (a
     * WebView quirk), so with Light or Dark chosen, colours looked up afterwards came from the
     * other theme: a dark address field on a light bar, pale text in sheets. Call this after
     * creating a WebView to put the chosen setting back.
     */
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
