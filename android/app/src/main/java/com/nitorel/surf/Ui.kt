package com.nitorel.surf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Typeface
import android.view.LayoutInflater
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.view.isVisible
import androidx.core.widget.NestedScrollView
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.nitorel.surf.databinding.ItemTabBinding

/** Small builders for the bottom sheets Surf shows (Marks, notebooks, history…), in the tab list's look. */
class Sheet(context: Context) {
    val dialog = BottomSheetDialog(context)
    val context: Context = dialog.context
    private val column = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        val pad = dp(16)
        setPadding(pad, dp(8), pad, pad)
    }
    val header = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = android.view.Gravity.CENTER_VERTICAL
    }
    val body = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }

    init {
        column.addView(header)
        column.addView(NestedScrollView(context).apply { addView(body) })
        dialog.setContentView(column)
    }

    fun title(text: CharSequence): TextView = TextView(context).apply {
        this.text = text
        textSize = 18f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(ContextCompat.getColor(context, R.color.surf_ink))
        header.addView(this, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    }

    fun headerView(view: View) = header.addView(view)

    fun clear() = body.removeAllViews()

    fun section(text: CharSequence) {
        body.addView(
            TextView(context).apply {
                this.text = text
                textSize = 13f
                alpha = 0.7f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(ContextCompat.getColor(context, R.color.surf_ink))
                setPadding(dp(4), dp(16), 0, 0)
            },
        )
    }

    fun message(text: CharSequence) {
        body.addView(
            TextView(context).apply {
                this.text = text
                textSize = 14f
                alpha = 0.8f
                setTextColor(ContextCompat.getColor(context, R.color.surf_ink))
                setPadding(dp(4), dp(16), dp(4), dp(8))
            },
        )
    }

    /** A row like a tab: title, a second line, optional icon, and an optional close/remove button. */
    fun row(
        title: CharSequence,
        subtitle: CharSequence?,
        icon: Bitmap? = null,
        onRemove: (() -> Unit)? = null,
        removeLabel: Int = R.string.remove_link,
        onLongClick: (() -> Unit)? = null,
        onClick: () -> Unit,
    ): ItemTabBinding {
        val row = ItemTabBinding.inflate(LayoutInflater.from(context), body, false)
        row.tabTitle.text = title
        row.tabUrl.text = subtitle
        row.tabUrl.isVisible = !subtitle.isNullOrBlank()
        row.tabIcon.isVisible = icon != null
        icon?.let(row.tabIcon::setImageBitmap)
        row.tabClose.isVisible = onRemove != null
        row.tabClose.contentDescription = context.getString(removeLabel)
        row.tabClose.setOnClickListener { onRemove?.invoke() }
        row.root.setOnClickListener { onClick() }
        onLongClick?.let { long -> row.root.setOnLongClickListener { long(); true } }
        body.addView(row.root)
        return row
    }

    fun show() = dialog.show()

    fun dismiss() = dialog.dismiss()

    fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).toInt()
}
