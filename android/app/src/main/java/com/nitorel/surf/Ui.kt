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
import com.nitorel.surf.databinding.ItemActionBinding
import com.nitorel.surf.databinding.ItemActionTileBinding
import com.nitorel.surf.databinding.ItemTabBinding

/** Small builders for the bottom sheets Surf shows (Marks, notebooks, history…), in the tab list's look. */
class Sheet(context: Context) {
    val dialog = BottomSheetDialog(context)
    val context: Context = dialog.context
    private val column = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        val pad = dp(16)
        setPadding(pad, 0, pad, pad)
    }
    val header = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = android.view.Gravity.CENTER_VERTICAL
    }
    val body = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }

    init {
        column.addView(com.google.android.material.bottomsheet.BottomSheetDragHandleView(context))
        column.addView(header)
        column.addView(NestedScrollView(context).apply { addView(body) })
        dialog.setContentView(column)
    }

    fun title(text: CharSequence): TextView = TextView(context).apply {
        this.text = text
        textSize = 20f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(ContextCompat.getColor(context, R.color.surf_ink))
        header.addView(this, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    }

    fun headerView(view: View) = header.addView(view)

    /** A muted line under the title, such as the page a menu acts on. */
    fun subtitle(text: CharSequence) {
        body.addView(
            TextView(context).apply {
                this.text = text
                textSize = 13f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.MIDDLE
                setTextColor(ContextCompat.getColor(context, R.color.surf_muted))
                setPadding(0, dp(2), 0, dp(4))
            },
        )
    }

    data class Tile(val icon: Int, val title: CharSequence, val onClick: () -> Unit)

    /** A row of up to four large buttons for the most used actions. */
    fun tiles(vararg tiles: Tile) {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(12), 0, dp(8))
        }
        tiles.forEach { tile ->
            val view = ItemActionTileBinding.inflate(LayoutInflater.from(context), row, false)
            view.tileIcon.setImageResource(tile.icon)
            view.tileTitle.text = tile.title
            view.root.setOnClickListener {
                dismiss()
                tile.onClick()
            }
            row.addView(view.root)
        }
        body.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            marginStart = -dp(4)
            marginEnd = -dp(4)
        })
    }

    /** A menu row with an icon; the sheet closes before [onClick] runs. */
    fun action(icon: Int, title: CharSequence, subtitle: CharSequence? = null, onClick: () -> Unit) {
        val row = ItemActionBinding.inflate(LayoutInflater.from(context), body, false)
        row.actionIcon.setImageResource(icon)
        row.actionTitle.text = title
        row.actionSubtitle.text = subtitle
        row.actionSubtitle.isVisible = !subtitle.isNullOrBlank()
        row.root.setOnClickListener {
            dismiss()
            onClick()
        }
        body.addView(row.root)
    }

    /** A thin line between groups of actions. */
    fun divider() {
        body.addView(
            View(context).apply { setBackgroundColor(ContextCompat.getColor(context, R.color.surf_line)) },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)).apply {
                topMargin = dp(6)
                bottomMargin = dp(6)
            },
        )
    }

    fun clear() = body.removeAllViews()

    fun section(text: CharSequence) {
        body.addView(
            TextView(context).apply {
                this.text = text
                textSize = 13f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setTextColor(ContextCompat.getColor(context, R.color.surf_muted))
                setPadding(dp(4), dp(18), 0, dp(2))
            },
        )
    }

    fun message(text: CharSequence) {
        body.addView(
            TextView(context).apply {
                this.text = text
                textSize = 14f
                setTextColor(ContextCompat.getColor(context, R.color.surf_muted))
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
