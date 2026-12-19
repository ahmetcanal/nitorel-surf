package com.nitorel.surf

import android.content.Context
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

    /** Saves and applies [mode]; AppCompat recreates open activities with the new colours. */
    fun set(context: Context, mode: Mode) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putString(KEY, mode.name) }
        AppCompatDelegate.setDefaultNightMode(mode.night)
    }
}
