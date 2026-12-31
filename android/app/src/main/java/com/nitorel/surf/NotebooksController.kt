package com.nitorel.surf

import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.PopupMenu
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.widget.NestedScrollView
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.text.DateFormat
import java.util.Date

/** The notebooks sheet, the note editor, and the "which notebook?" picker. */
class NotebooksController(
    private val activity: AppCompatActivity,
    val store: NotebookStore,
    private val openUrl: (String) -> Unit,
    private val notify: (String) -> Unit,
) {
    private var sheet: Sheet? = null

    fun dismiss() {
        sheet?.dismiss()
    }

    /** Lists notebooks, or shows one ([notebookId]; null is the drafts). */
    fun show(notebookId: String? = null, inside: Boolean = false) {
        sheet?.dismiss()
        val s = Sheet(activity)
        sheet = s
        s.dialog.setOnDismissListener { if (sheet === s) sheet = null }
        if (inside) renderNotebook(s, notebookId) else renderList(s)
        s.show()
    }

    private fun renderList(s: Sheet) {
        s.title(activity.getString(R.string.notebooks))
        s.headerView(tonal(R.string.new_notebook) { askName(null) { name -> show(store.createNotebook(name).id, inside = true) } })
        s.row(activity.getString(R.string.drafts), countLabel(null)) { show(null, inside = true) }
        store.notebooks().forEach { nb -> s.row(nb.name, countLabel(nb.id)) { show(nb.id, inside = true) } }
        if (store.notebooks().isEmpty()) s.message(activity.getString(R.string.notebooks_empty))
    }

    private fun renderNotebook(s: Sheet, notebookId: String?) {
        val nb = store.notebook(notebookId)
        s.headerView(icon(R.drawable.ic_arrow_back, R.string.action_back) { show() })
        s.title(nb?.name ?: activity.getString(R.string.drafts))
        s.headerView(tonal(R.string.new_note) { s.dismiss(); edit(null, notebookId) })
        if (nb != null) {
            s.headerView(
                icon(R.drawable.ic_more_vert, R.string.collection_options) { anchor ->
                    PopupMenu(activity, anchor).apply {
                        menu.add(0, 1, 0, R.string.rename)
                        menu.add(0, 2, 1, R.string.action_delete)
                        setOnMenuItemClickListener {
                            when (it.itemId) {
                                1 -> askName(nb.name) { name -> store.renameNotebook(nb.id, name); show(nb.id, true) }
                                2 -> confirm(activity.getString(R.string.delete_notebook_confirm, nb.name)) {
                                    store.deleteNotebook(nb.id)
                                    show()
                                }
                            }
                            true
                        }
                        show()
                    }
                },
            )
        }
        val list = store.entries(notebookId)
        if (list.isEmpty()) s.message(activity.getString(R.string.notebook_empty))
        val fmt = DateFormat.getDateInstance(DateFormat.MEDIUM, AppLanguage.activeLocale())
        list.forEach { e ->
            val sub = if (e.kind == NotebookEntry.Kind.PAGE) {
                activity.getString(R.string.saved_page_line, e.url)
            } else {
                fmt.format(Date(e.updatedAt))
            }
            s.row(
                e.title,
                sub,
                onRemove = { confirm(activity.getString(R.string.delete_entry_confirm, e.title)) { store.delete(e.id); show(notebookId, true) } },
                removeLabel = R.string.action_delete,
                onLongClick = { pickNotebook(R.string.move_to_notebook) { target -> store.move(e.id, target); show(notebookId, true) } },
            ) {
                s.dismiss()
                if (e.kind == NotebookEntry.Kind.PAGE) openPage(e) else edit(e.id, notebookId)
            }
        }
    }

    private fun openPage(e: NotebookEntry) {
        MaterialAlertDialogBuilder(activity)
            .setTitle(e.title)
            .setItems(arrayOf(activity.getString(R.string.open_page), activity.getString(R.string.read_saved_copy))) { _, which ->
                if (which == 0) openUrl(e.url) else edit(e.id, e.notebookId, readOnly = true)
            }
            .show()
    }

    /** Opens the note editor; a new note is created only when something was typed. */
    fun edit(entryId: String?, notebookId: String?, readOnly: Boolean = false, initial: String = "") {
        val entry = entryId?.let(store::entry)
        val panel = FullScreenPanel(activity, entry?.title ?: activity.getString(R.string.new_note))
        val ink = ContextCompat.getColor(activity, R.color.surf_ink)
        val title = EditText(activity).apply {
            setText(entry?.title.orEmpty())
            hint = activity.getString(R.string.note_title_hint)
            textSize = 20f
            setTextColor(ink)
            background = null
            isEnabled = !readOnly
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        }
        val body = EditText(activity).apply {
            setText(entry?.let { store.text(it.id) } ?: initial)
            hint = activity.getString(R.string.note_body_hint)
            textSize = 16f
            setTextColor(ink)
            background = null
            gravity = Gravity.TOP
            isFocusable = !readOnly
            setTextIsSelectable(true)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        }
        val column = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(panel.dp(16), 0, panel.dp(16), panel.dp(32))
            addView(title)
            addView(body, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        panel.content.addView(
            NestedScrollView(activity).apply { addView(column) },
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )
        if (!readOnly) {
            panel.dialog.setOnDismissListener {
                val t = title.text.toString()
                val b = body.text.toString()
                when {
                    entry != null -> store.updateNote(entry.id, t, b)
                    t.isNotBlank() || b.isNotBlank() -> {
                        store.createNote(notebookId, t, b)
                        notify(activity.getString(R.string.note_saved))
                    }
                }
            }
        }
        panel.show()
        if (entry == null) body.requestFocus()
    }

    /** Asks for a notebook (drafts, an existing one, or a new one) and answers its id (null = drafts). */
    fun pickNotebook(titleRes: Int, then: (String?) -> Unit) {
        val nbs = store.notebooks()
        val labels = listOf(activity.getString(R.string.drafts)) + nbs.map { it.name } + activity.getString(R.string.new_notebook)
        MaterialAlertDialogBuilder(activity)
            .setTitle(titleRes)
            .setItems(labels.toTypedArray()) { _, which ->
                when (which) {
                    0 -> then(null)
                    labels.lastIndex -> askName(null) { name -> then(store.createNotebook(name).id) }
                    else -> then(nbs[which - 1].id)
                }
            }
            .setNegativeButton(R.string.action_cancel, null)
            .show()
    }

    private fun askName(current: String?, then: (String) -> Unit) {
        val input = EditText(activity).apply {
            setText(current.orEmpty())
            hint = activity.getString(R.string.collection_name_hint)
            setSingleLine()
        }
        val box = FrameLayout(activity).apply {
            val pad = (24 * activity.resources.displayMetrics.density).toInt()
            setPadding(pad, pad / 3, pad, 0)
            addView(input)
        }
        MaterialAlertDialogBuilder(activity)
            .setTitle(if (current == null) R.string.new_notebook else R.string.rename)
            .setView(box)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_save_short) { _, _ ->
                input.text.toString().trim().takeIf { it.isNotEmpty() }?.let(then)
            }
            .show()
    }

    private fun confirm(message: String, then: () -> Unit) {
        MaterialAlertDialogBuilder(activity)
            .setMessage(message)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_delete) { _, _ -> then() }
            .show()
    }

    private fun countLabel(id: String?) = activity.resources.getQuantityString(R.plurals.entry_count, store.count(id), store.count(id))

    private fun tonal(label: Int, onClick: () -> Unit) =
        MaterialButton(activity, null, com.google.android.material.R.attr.materialButtonTonalStyle).apply {
            setText(label)
            setOnClickListener { onClick() }
        }

    private fun icon(res: Int, label: Int, onClick: (ImageButton) -> Unit) = ImageButton(activity).apply {
        setImageResource(res)
        contentDescription = activity.getString(label)
        setBackgroundResource(android.R.color.transparent)
        setOnClickListener { onClick(this) }
        layoutParams = LinearLayout.LayoutParams((44 * activity.resources.displayMetrics.density).toInt(), (44 * activity.resources.displayMetrics.density).toInt())
    }
}
