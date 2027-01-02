package com.nitorel.surf

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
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
    private val palette = Appearance.resolvedColors(this.context)
    private val column = LinearLayout(this.context).apply {
        orientation = LinearLayout.VERTICAL
        val pad = dp(16)
        setPadding(pad, 0, pad, pad)
        background = GradientDrawable().apply {
            setColor(palette.bg)
            val r = dp(24).toFloat()
            cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
        }
    }
    val header = LinearLayout(this.context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
    }
    val body = LinearLayout(this.context).apply { orientation = LinearLayout.VERTICAL }

    init {
        column.addView(com.google.android.material.bottomsheet.BottomSheetDragHandleView(this.context))
        column.addView(header)
        column.addView(NestedScrollView(this.context).apply { addView(body) })
        dialog.setContentView(column)
    }

    fun title(text: CharSequence): TextView = TextView(context).apply {
        this.text = text
        textSize = 20f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(palette.ink)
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
                setTextColor(palette.muted)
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
        row.actionIcon.imageTintList = ColorStateList.valueOf(palette.ink)
        row.actionTitle.text = title
        row.actionTitle.setTextColor(palette.ink)
        row.actionSubtitle.text = subtitle
        row.actionSubtitle.setTextColor(palette.muted)
        row.actionSubtitle.isVisible = !subtitle.isNullOrBlank()
        row.root.setOnClickListener {
            dismiss()
            onClick()
        }
        body.addView(row.root)
    }

    /** A visual color-swatch row for theme palettes and custom accent colors. */
    fun swatchAction(
        swatchColor: Int,
        strokeColor: Int,
        title: CharSequence,
        subtitle: CharSequence? = null,
        selected: Boolean = false,
        previewDots: List<Int> = emptyList(),
        onClick: () -> Unit,
    ) {
        val outValue = android.util.TypedValue()
        context.theme.resolveAttribute(android.R.attr.selectableItemBackground, outValue, true)
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(54)
            setPadding(dp(8), dp(6), dp(8), dp(6))
            setBackgroundResource(outValue.resourceId)
            isClickable = true
            isFocusable = true
            setOnClickListener {
                dismiss()
                onClick()
            }
        }
        val swatchBox = FrameLayout(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(swatchColor)
                setStroke(dp(2), if (selected) palette.ink else strokeColor)
            }
        }
        if (selected) {
            swatchBox.addView(
                TextView(context).apply {
                    text = "✓"
                    textSize = 14f
                    typeface = Typeface.DEFAULT_BOLD
                    gravity = Gravity.CENTER
                    setTextColor(Appearance.contrastInk(swatchColor))
                },
                FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT),
            )
        }
        row.addView(
            swatchBox,
            LinearLayout.LayoutParams(dp(28), dp(28)).apply { marginEnd = dp(16) },
        )

        val textCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }
        textCol.addView(
            TextView(context).apply {
                text = title
                textSize = 15f
                typeface = if (selected) Typeface.create("sans-serif-medium", Typeface.BOLD) else Typeface.DEFAULT
                setTextColor(palette.ink)
            },
        )
        if (!subtitle.isNullOrBlank()) {
            textCol.addView(
                TextView(context).apply {
                    text = subtitle
                    textSize = 12f
                    setTextColor(palette.muted)
                },
            )
        }
        row.addView(textCol, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        if (previewDots.isNotEmpty()) {
            val dotsRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            previewDots.forEachIndexed { idx, dotColor ->
                val dot = View(context).apply {
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(dotColor)
                        setStroke(dp(1), strokeColor)
                    }
                }
                dotsRow.addView(
                    dot,
                    LinearLayout.LayoutParams(dp(16), dp(16)).apply {
                        if (idx > 0) marginStart = dp(4)
                    },
                )
            }
            row.addView(dotsRow, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                marginStart = dp(10)
            })
        }
        body.addView(row)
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
