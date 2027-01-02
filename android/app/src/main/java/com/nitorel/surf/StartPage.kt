package com.nitorel.surf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Typeface
import android.view.Gravity
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import androidx.core.widget.NestedScrollView
import com.google.android.material.chip.Chip
import java.text.DateFormat
import java.util.Date

/**
 * Surf's own new tab page, the phone version of desktop's research desk: search, where you left off,
 * your collections, the latest quotes in Marks, recent notes, and what still waits to be sent.
 */
class StartPage(
    private val context: Context,
    private val history: HistoryStore,
    private val collections: CollectionStore,
    private val notebooks: NotebookStore,
    private val favicon: (String) -> Bitmap?,
    private val actions: Actions,
) {
    interface Actions {
        fun focusAddress()
        fun open(url: String)
        fun openCollection(id: String)
        fun openMarks(library: Boolean)
        fun openNote(id: String, notebookId: String?)
        fun newNote()
        fun openNotebooks()
        fun openCollections()
        fun writeNote(toDay: Boolean)
        fun scanQr()
        fun loadQuotes(done: (List<Pair<String, NitorelBridge.MarksItem>>) -> Unit)
        fun queuedCount(): Int
        fun private(): Boolean
    }

    private val column = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(24), dp(20), dp(48))
    }
    val view = NestedScrollView(context).apply {
        background = DotGrid(context)
        isFillViewport = true
        addView(column)
    }
    private val paletteColors get() = Appearance.resolvedColors(context)
    private val ink get() = paletteColors.ink
    private val muted get() = paletteColors.muted
    private val onPeach = ContextCompat.getColor(context, R.color.surf_on_peach)

    fun render() {
        val colors = paletteColors
        view.background = DotGrid(context)
        column.removeAllViews()
        // Date as a small accent tag, then the serif title: desktop Surf's library header.
        column.addView(
            TextView(context).apply {
                text = DateFormat.getDateInstance(DateFormat.FULL, AppLanguage.activeLocale()).format(Date())
                textSize = 12f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setTextColor(Appearance.contrastInk(colors.accent))
                background = android.graphics.drawable.GradientDrawable().apply {
                    setColor(colors.accent)
                    setStroke(dp(1) + dp(1) / 2, colors.ink)
                    cornerRadius = dp(999).toFloat()
                }
                setPadding(dp(10), dp(4), dp(10), dp(4))
            },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT),
        )
        column.addView(
            TextView(context).apply {
                setText(if (actions.private()) R.string.private_tab_title else R.string.research_desk)
                textSize = 34f
                typeface = Typeface.create(Typeface.SERIF, Typeface.BOLD)
                letterSpacing = -0.02f
                setTextColor(ink)
                setPadding(dp(2), dp(12), 0, dp(4))
            },
        )
        if (actions.private()) text(context.getString(R.string.private_tab_body), 14f, muted = true)
        column.addView(
            TextView(context).apply {
                setText(R.string.address_hint)
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                textSize = 16f
                setTextColor(muted)
                val icon = ContextCompat.getDrawable(context, R.drawable.ic_search)?.mutate()?.apply { setTint(ink) }
                setCompoundDrawablesRelativeWithIntrinsicBounds(icon, null, null, null)
                compoundDrawablePadding = dp(12)
                // The right and bottom 3dp hold the card's hard shadow.
                setPaddingRelative(dp(20), 0, dp(23), dp(3))
                if (actions.private()) {
                    setBackgroundResource(R.drawable.search_card_private)
                } else {
                    val dark = Appearance.isDarkActive(context)
                    val shadowColor = if (dark) 0xFF090806.toInt() else colors.ink
                    val strokeColor = if (dark) colors.dot else colors.ink
                    background = android.graphics.drawable.LayerDrawable(
                        arrayOf(
                            android.graphics.drawable.GradientDrawable().apply {
                                setColor(shadowColor)
                                cornerRadius = dp(999).toFloat()
                            },
                            android.graphics.drawable.GradientDrawable().apply {
                                setColor(colors.surface)
                                setStroke(dp(1) + dp(1) / 2, strokeColor)
                                cornerRadius = dp(999).toFloat()
                            },
                        ),
                    ).apply {
                        setLayerInset(0, dp(3), dp(3), 0, 0)
                        setLayerInset(1, 0, 0, dp(3), dp(3))
                    }
                }
                isClickable = true
                isFocusable = true
                setOnClickListener { actions.focusAddress() }
            },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(60)).apply { topMargin = dp(20) },
        )
        if (actions.private()) return

        actions.queuedCount().takeIf { it > 0 }?.let { n ->
            text(context.resources.getQuantityString(R.plurals.queued_captures, n, n), 13f, muted = true, top = 12)
        }

        val recent = history.recent(5)
        if (recent.isNotEmpty()) {
            section(R.string.where_you_left_off)
            recent.forEach { v -> link(v.title.ifBlank { v.url }, host(v.url), v.url) }
        }

        // Quick capture into Nitorel, which the dock no longer carries.
        section(R.string.capture)
        val captureRow = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        captureRow.addView(tonal(R.string.write_to_dump, R.drawable.ic_inbox) { actions.writeNote(toDay = false) })
        captureRow.addView(tonal(R.string.write_to_day, R.drawable.ic_today) { actions.writeNote(toDay = true) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
        captureRow.addView(tonal(R.string.scan_qr_short, R.drawable.ic_qr_code) { actions.scanQr() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
        column.addView(HorizontalScrollView(context).apply { isHorizontalScrollBarEnabled = false; addView(captureRow) })

        val cs = collections.all()
        section(R.string.collections)
        if (cs.isEmpty()) {
            text(context.getString(R.string.collections_empty), 14f, muted = true)
        } else {
            val row = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
            cs.forEach { c ->
                row.addView(
                    Chip(context).apply {
                        text = context.getString(R.string.collection_chip, c.name, collections.count(c.id))
                        chipStrokeWidth = 1.5f * context.resources.displayMetrics.density
                        chipStrokeColor = android.content.res.ColorStateList.valueOf(ContextCompat.getColor(context, R.color.surf_stroke))
                        chipBackgroundColor = android.content.res.ColorStateList.valueOf(ContextCompat.getColor(context, R.color.surf_raised))
                        setTextColor(ink)
                        chipIconTint = android.content.res.ColorStateList.valueOf(c.color.argb)
                        setChipIconResource(R.drawable.ic_folder)
                        setOnClickListener { actions.openCollection(c.id) }
                    },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(8) },
                )
            }
            column.addView(HorizontalScrollView(context).apply { isHorizontalScrollBarEnabled = false; addView(row) })
        }
        column.addView(
            tonal(R.string.all_collections, R.drawable.ic_folder) { actions.openCollections() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) },
        )

        section(R.string.marks)
        val marksRow = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        marksRow.addView(tonal(R.string.agenda, R.drawable.ic_check_circle) { actions.openMarks(false) })
        marksRow.addView(tonal(R.string.library, R.drawable.ic_bookmark) { actions.openMarks(true) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
        column.addView(marksRow)
        val quotes = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        column.addView(quotes)
        actions.loadQuotes { list ->
            quotes.removeAllViews()
            list.take(3).forEach { (quote, item) ->
                quotes.addView(
                    TextView(context).apply {
                        text = context.getString(R.string.quote_line, quote, item.title)
                        textSize = 14f
                        setTextColor(ink)
                        setLineSpacing(0f, 1.15f)
                        setPadding(dp(16), dp(12), dp(15), dp(15))
                        setBackgroundResource(R.drawable.card_ink)
                        setOnClickListener { actions.open(item.url) }
                    },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) },
                )
            }
        }

        section(R.string.notebooks)
        val notes = notebooks.allEntries().sortedByDescending { it.updatedAt }.take(3)
        notes.forEach { e ->
            val nb = notebooks.notebook(e.notebookId)?.name ?: context.getString(R.string.drafts)
            row(e.title, nb, null) {
                if (e.kind == NotebookEntry.Kind.PAGE) actions.open(e.url) else actions.openNote(e.id, e.notebookId)
            }
        }
        val noteRow = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        noteRow.addView(tonal(R.string.new_note, R.drawable.ic_add) { actions.newNote() })
        noteRow.addView(tonal(R.string.notebooks, R.drawable.ic_book) { actions.openNotebooks() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
        column.addView(noteRow, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    }

    private fun link(title: String, subtitle: String, url: String) = row(title, subtitle, favicon(url)) { actions.open(url) }

    private fun row(title: String, subtitle: String, icon: Bitmap?, onClick: () -> Unit) {
        val row = com.nitorel.surf.databinding.ItemTabBinding.inflate(android.view.LayoutInflater.from(context), column, false)
        row.tabTitle.text = title
        row.tabUrl.text = subtitle
        row.tabIcon.visibility = if (icon != null) android.view.View.VISIBLE else android.view.View.GONE
        icon?.let(row.tabIcon::setImageBitmap)
        row.tabClose.visibility = android.view.View.GONE
        row.root.setOnClickListener { onClick() }
        column.addView(row.root)
    }

    private fun section(label: Int) {
        column.addView(
            TextView(context).apply {
                text = context.getString(label).uppercase(AppLanguage.activeLocale())
                textSize = 11.5f
                letterSpacing = 0.12f
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                setTextColor(muted)
                setPadding(dp(2), dp(30), 0, dp(8))
            },
        )
    }

    private fun text(value: String, size: Float, bold: Boolean = false, muted: Boolean = false, top: Int = 0) {
        column.addView(
            TextView(context).apply {
                text = value
                textSize = size
                setTextColor(if (muted) this@StartPage.muted else ink)
                if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setPadding(dp(2), dp(top), 0, dp(6))
            },
        )
    }

    /** Desktop Surf's peach button: ink outline, hard 2dp shadow. */
    private fun tonal(label: Int, icon: Int, onClick: () -> Unit) =
        TextView(context).apply {
            setText(label)
            textSize = 14f
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setTextColor(onPeach)
            gravity = Gravity.CENTER_VERTICAL
            val d = ContextCompat.getDrawable(context, icon)?.mutate()?.apply {
                setTint(onPeach)
                setBounds(0, 0, dp(18), dp(18))
            }
            setCompoundDrawablesRelative(d, null, null, null)
            compoundDrawablePadding = dp(8)
            minHeight = dp(44)
            setPaddingRelative(dp(14), 0, dp(16), dp(2))
            setBackgroundResource(R.drawable.peach_button)
            isClickable = true
            isFocusable = true
            setOnClickListener { onClick() }
        }

    private fun host(url: String) = url.toUri().host?.removePrefix("www.").orEmpty()

    private fun dp(value: Int) = (value * context.resources.displayMetrics.density).toInt()
}
