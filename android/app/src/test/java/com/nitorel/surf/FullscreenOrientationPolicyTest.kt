package com.nitorel.surf

import android.content.pm.ActivityInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FullscreenOrientationPolicyTest {
    @Test
    fun entersSensorLandscapeWhenNotInPip() {
        assertEquals(
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
            FullscreenOrientationPolicy.enterOrientation(inPictureInPicture = false),
        )
    }

    @Test
    fun skipsOrientationLockWhileAlreadyInPip() {
        assertNull(FullscreenOrientationPolicy.enterOrientation(inPictureInPicture = true))
    }

    @Test
    fun restoresSavedOrientationOrFallsBackToUnspecified() {
        assertEquals(
            ActivityInfo.SCREEN_ORIENTATION_USER,
            FullscreenOrientationPolicy.exitOrientation(ActivityInfo.SCREEN_ORIENTATION_USER),
        )
        assertEquals(
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
            FullscreenOrientationPolicy.exitOrientation(null),
        )
    }

    @Test
    fun releasesAndReappliesOrientationAcrossPipTransitions() {
        assertEquals(
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
            FullscreenOrientationPolicy.onPictureInPictureChanged(
                enteringPip = true,
                hasFullscreenView = true,
                savedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
            ),
        )
        assertEquals(
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
            FullscreenOrientationPolicy.onPictureInPictureChanged(
                enteringPip = false,
                hasFullscreenView = true,
                savedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
            ),
        )
        assertNull(
            FullscreenOrientationPolicy.onPictureInPictureChanged(
                enteringPip = true,
                hasFullscreenView = false,
                savedOrientation = null,
            ),
        )
    }
}
