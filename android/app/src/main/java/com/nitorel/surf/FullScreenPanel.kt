package com.nitorel.surf

import android.app.Dialog
import android.content.Context
import android.graphics.Typeface
import android.view.Gravity
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/** A full-screen panel with a top bar (close, title, actions) over the browser: reader, notes, sign-in. */
open class FullScreenPanel(context: Context, title: CharSequence) {
    val dialog = Dialog(context, R.style.SurfFullScreenDialog)
    val context: Context = dialog.context
    val bar = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(4), dp(4), dp(8), dp(4))
    }
    val titleView = TextView(context).apply {
        text = title
        textSize = 16f
        maxLines = 1
        ellipsize = android.text.TextUtils.TruncateAt.END
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(Appearance.resolvedColors(context).ink)
    }
    val content = android.widget.FrameLayout(context)
    private val closeButton = ImageButton(context).apply {
        setImageResource(R.drawable.ic_close)
        contentDescription = context.getString(R.string.action_close)
        setBackgroundResource(android.R.color.transparent)
        setOnClickListener { dialog.dismiss() }
    }
    protected val root = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }

    init {
        bar.addView(closeButton, LinearLayout.LayoutParams(dp(48), dp(48)))
        bar.addView(titleView, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)
        root.addView(content, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        applyPaletteTheme()
        dialog.setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    fun applyPaletteTheme() {
        val colors = Appearance.resolvedColors(context)
        root.setBackgroundColor(colors.bg)
        titleView.setTextColor(colors.ink)
        closeButton.imageTintList = android.content.res.ColorStateList.valueOf(colors.ink)
    }

    fun action(icon: Int, label: Int, onClick: () -> Unit): ImageButton = ImageButton(context).apply {
        setImageResource(icon)
        contentDescription = context.getString(label)
        setBackgroundResource(android.R.color.transparent)
        setOnClickListener { onClick() }
        bar.addView(this, LinearLayout.LayoutParams(dp(48), dp(48)))
    }

    fun show() {
        dialog.show()
        dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    }

    fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).toInt()
}
