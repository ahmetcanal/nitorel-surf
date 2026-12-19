package com.nitorel.surf

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Receives the browser's redirect after the Nitorel consent page and hands it to [MainActivity].
 * Clearing the task down to Surf also closes the Custom Tab the sign-in ran in.
 */
class OAuthCallbackActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent?.data?.let { callback ->
            startActivity(
                Intent(this, MainActivity::class.java)
                    .setAction(ACTION)
                    .setData(callback)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            )
        }
        finish()
    }

    companion object {
        const val ACTION = "com.nitorel.surf.action.OAUTH_CALLBACK"
    }
}
