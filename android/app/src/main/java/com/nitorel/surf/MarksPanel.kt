package com.nitorel.surf

import android.graphics.Bitmap
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.widget.CheckBox
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import com.google.android.material.button.MaterialButton
import com.google.android.material.button.MaterialButtonToggleGroup
import com.google.android.material.chip.Chip
import java.time.LocalDate

/** Marks inside Surf: the task agenda and the library shelf (collections and bookmarks). */
class MarksPanel(
    private val activity: AppCompatActivity,
    private val bridge: NitorelBridge,
    private val favicon: (String) -> Bitmap?,
    private val openUrl: (String) -> Unit,
    private val signIn: () -> Unit,
    private val notify: (String) -> Unit,
) {
    private var sheet: Sheet? = null
    private var query = ""
    private var collection: String? = null

    fun dismiss() {
        sheet?.dismiss()
    }

    fun show(library: Boolean = false) {
        sheet?.dismiss()
        val s = Sheet(activity)
        sheet = s
        s.dialog.setOnDismissListener { if (sheet === s) sheet = null }
        s.title(activity.getString(R.string.marks))
        val toggle = MaterialButtonToggleGroup(activity).apply { isSingleSelection = true; isSelectionRequired = true }
        val agendaButton = button(R.string.agenda).also(toggle::addView)
        val libraryButton = button(R.string.library).also(toggle::addView)
        s.headerView(toggle)
        toggle.addOnButtonCheckedListener { _, id, checked ->
            if (!checked) return@addOnButtonCheckedListener
            if (id == libraryButton.id) loadLibrary(s) else loadAgenda(s)
        }
        toggle.check(if (library) libraryButton.id else agendaButton.id)
        s.show()
    }

    private fun button(label: Int) = MaterialButton(activity, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
        id = android.view.View.generateViewId()
        setText(label)
    }

    private fun loading(s: Sheet) {
        s.clear()
        s.message(activity.getString(R.string.loading))
    }

    private fun failed(s: Sheet, read: NitorelBridge.Read<*>, retry: () -> Unit) {
        s.clear()
        when (read) {
            NitorelBridge.Read.SignedOut -> {
                s.message(activity.getString(R.string.signed_out))
                s.row(activity.getString(R.string.sign_in), null) { s.dismiss(); signIn() }
            }
            NitorelBridge.Read.Disabled -> s.message(activity.getString(R.string.marks_unavailable))
            is NitorelBridge.Read.Failed -> {
                s.message(activity.getString(R.string.load_failed_detail, read.detail))
                s.row(activity.getString(R.string.try_again), null) { retry() }
            }
            is NitorelBridge.Read.Ok -> Unit
        }
    }

    // region Agenda

    private fun loadAgenda(s: Sheet) {
        loading(s)
        bridge.agenda { read ->
            if (sheet !== s) return@agenda
            if (read is NitorelBridge.Read.Ok) renderAgenda(s, read.value) else failed(s, read) { loadAgenda(s) }
        }
    }

    private fun renderAgenda(s: Sheet, agenda: NitorelBridge.Agenda) {
        s.clear()
        val today = LocalDate.now().toString()
        val open = agenda.tasks.filter { !it.done }
        val groups = listOf(
            R.string.agenda_overdue to open.filter { it.dueDate != null && it.dueDate < today },
            R.string.agenda_today to open.filter { it.dueDate == today },
            R.string.agenda_upcoming to open.filter { it.dueDate != null && it.dueDate > today }.sortedBy { it.dueDate },
            R.string.agenda_no_date to open.filter { it.dueDate == null },
            R.string.agenda_done to agenda.tasks.filter { it.done }.take(10),
        )
        if (agenda.tasks.isEmpty()) s.message(activity.getString(R.string.agenda_empty))
        for ((label, tasks) in groups) {
            if (tasks.isEmpty()) continue
            s.section(activity.getString(label))
            tasks.forEach { task -> s.body.addView(taskRow(s, agenda, task)) }
        }
    }

    private fun taskRow(s: Sheet, agenda: NitorelBridge.Agenda, task: NitorelBridge.AgendaTask) = CheckBox(activity).apply {
        val sub = listOfNotNull(task.project.takeIf { it.isNotBlank() }, task.dueDate).joinToString(" · ")
        text = if (sub.isEmpty()) task.title else "${task.title}\n$sub"
        isChecked = task.done
        setTextColor(ContextCompat.getColor(activity, R.color.surf_ink))
        setPadding(s.dp(8), s.dp(10), 0, s.dp(10))
        setOnCheckedChangeListener { box, checked ->
            box.isEnabled = false
            bridge.setTaskDone(agenda.version, task, checked) { result ->
                when (result) {
                    NitorelBridge.Result.Saved -> loadAgenda(s)
                    is NitorelBridge.Result.Failed -> {
                        notify(activity.getString(if (result.detail == "conflict") R.string.agenda_changed else R.string.save_failed_detail, result.detail))
                        loadAgenda(s)
                    }
                    else -> {
                        notify(activity.getString(R.string.signed_out))
                        loadAgenda(s)
                    }
                }
            }
        }
    }

    // endregion

    // region Library

    private fun loadLibrary(s: Sheet) {
        loading(s)
        bridge.library(query, collection) { read ->
            if (sheet !== s) return@library
            if (read is NitorelBridge.Read.Ok) renderLibrary(s, read.value) else failed(s, read) { loadLibrary(s) }
        }
    }

    private fun renderLibrary(s: Sheet, library: NitorelBridge.Library) {
        s.clear()
        val search = EditText(activity).apply {
            setText(query)
            hint = activity.getString(R.string.search_marks)
            setSingleLine()
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            setOnEditorActionListener { v, action, event ->
                if (action == EditorInfo.IME_ACTION_SEARCH || event?.keyCode == KeyEvent.KEYCODE_ENTER) {
                    query = v.text.toString().trim()
                    loadLibrary(s)
                    true
                } else {
                    false
                }
            }
        }
        s.body.addView(search)
        val chips = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        fun chip(label: String, id: String?) = Chip(activity).apply {
            text = label
            isCheckable = true
            isChecked = collection == id
            setOnClickListener {
                collection = id
                loadLibrary(s)
            }
            chips.addView(this)
        }
        chip(activity.getString(R.string.all), null)
        library.collections.filter { it.parentId == null }.forEach { chip(it.name, it.id) }
        s.body.addView(HorizontalScrollView(activity).apply { isHorizontalScrollBarEnabled = false; addView(chips) })
        if (library.items.isEmpty()) s.message(activity.getString(R.string.library_empty))
        library.items.forEach { item ->
            val host = item.url.toUri().host?.removePrefix("www.").orEmpty()
            val quote = NitorelBridge.quotesIn(item.note, 1).firstOrNull()
            s.row(item.title, quote?.let { "“$it”" } ?: host, favicon(item.url)) {
                s.dismiss()
                openUrl(item.url)
            }
        }
    }

    // endregion
}
