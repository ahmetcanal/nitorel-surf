package com.nitorel.surf

import android.content.Context
import android.graphics.Typeface
import android.view.LayoutInflater
import android.view.View
import android.view.ViewTreeObserver
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.isVisible
import androidx.core.widget.NestedScrollView
import com.nitorel.surf.databinding.ItemSettingBinding
import com.nitorel.surf.databinding.ItemSwitchBinding

/**
 * Surf's settings on one screen, grouped like desktop's (app/src/renderer/Settings). [build] adds
 * the sections and runs again whenever the screen comes back to the front, so a choice made in a
 * sheet, a dialog or Android's own settings shows at once.
 */
class SettingsPanel(context: Context, private val build: SettingsPanel.() -> Unit) :
    FullScreenPanel(context, context.getString(R.string.settings)) {

    private val column = LinearLayout(this.context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), 0, dp(16), dp(32))
    }
    private var card: LinearLayout? = null

    init {
        content.addView(NestedScrollView(this.context).apply { addView(column) })
        dialog.window?.decorView?.viewTreeObserver?.addOnWindowFocusChangeListener(
            ViewTreeObserver.OnWindowFocusChangeListener { focused -> if (focused) render() },
        )
    }

    val showing: Boolean get() = dialog.isShowing

    fun render() {
        column.removeAllViews()
        card = null
        build()
    }

    /** Starts a card; the rows added next go into it. */
    fun section(title: CharSequence) {
        column.addView(
            TextView(context).apply {
                text = title
                textSize = 13f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setTextColor(ContextCompat.getColor(context, R.color.surf_muted))
                setPadding(dp(4), dp(20), dp(4), dp(6))
                ViewCompat.setAccessibilityHeading(this, true)
            },
        )
        card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.tab_row)
            clipToOutline = true
            column.addView(this, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }
    }

    /** A row that opens something; [value] is the current choice or a short explanation. */
    fun link(title: CharSequence, value: CharSequence? = null, onClick: () -> Unit) = add { parent ->
        ItemSettingBinding.inflate(LayoutInflater.from(context), parent, false).apply {
            settingTitle.text = title
            settingValue.text = value
            settingValue.isVisible = !value.isNullOrBlank()
            root.setOnClickListener { onClick() }
        }.root
    }

    fun toggle(title: Int, subtitle: Int, checked: Boolean, onChange: (Boolean) -> Unit) = add { parent ->
        ItemSwitchBinding.inflate(LayoutInflater.from(context), parent, false).apply {
            switchTitle.setText(title)
            switchSubtitle.setText(subtitle)
            switchControl.isChecked = checked
            switchControl.contentDescription = context.getString(title)
            switchControl.setOnCheckedChangeListener { _, on -> onChange(on) }
            root.setOnClickListener { switchControl.toggle() }
        }.root
    }

    /** A muted line under the card. */
    fun note(text: CharSequence) {
        column.addView(
            TextView(context).apply {
                this.text = text
                textSize = 12f
                setTextColor(ContextCompat.getColor(context, R.color.surf_muted))
                setPadding(dp(4), dp(8), dp(4), 0)
            },
        )
    }

    private fun add(row: (LinearLayout) -> View) {
        val parent = card ?: return
        if (parent.childCount > 0) {
            parent.addView(
                View(context).apply { setBackgroundColor(ContextCompat.getColor(context, R.color.surf_line)) },
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)).apply {
                    marginStart = dp(16)
                    marginEnd = dp(16)
                },
            )
        }
        parent.addView(row(parent))
    }
}
