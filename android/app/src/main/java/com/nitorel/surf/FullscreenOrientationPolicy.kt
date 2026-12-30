package com.nitorel.surf

import android.content.pm.ActivityInfo

/**
 * Pure orientation policy for HTML5 fullscreen video playback.
 *
 * Enters sensor-driven landscape during fullscreen video so the user can rotate naturally
 * between both landscape orientations, releases the lock if the window transitions into
 * Picture-in-Picture, and restores the prior orientation when leaving fullscreen.
 */
object FullscreenOrientationPolicy {
    fun enterOrientation(inPictureInPicture: Boolean): Int? =
        if (inPictureInPicture) null else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE

    fun exitOrientation(savedOrientation: Int?): Int =
        savedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

    fun onPictureInPictureChanged(
        enteringPip: Boolean,
        hasFullscreenView: Boolean,
        savedOrientation: Int?,
    ): Int? {
        if (!hasFullscreenView) return null
        return if (enteringPip) {
            exitOrientation(savedOrientation)
        } else {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }
    }
}
