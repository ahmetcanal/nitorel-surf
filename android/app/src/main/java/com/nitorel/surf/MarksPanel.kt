package com.nitorel.surf

import android.app.DatePickerDialog
import android.content.Context
import android.graphics.Bitmap
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.ArrayAdapter
import android.widget.CheckBox
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.Spinner
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import com.google.android.material.button.MaterialButton
import com.google.android.material.button.MaterialButtonToggleGroup
import com.google.android.material.chip.Chip
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.time.LocalDate
import java.util.Calendar
import java.util.Locale

/** Marks inside Surf: the task agenda and the library shelf (collections and bookmarks). */
class MarksPanel(
    private val activity: AppCompatActivity,
    private val bridge: NitorelBridge,
    private val favicon: (String) -> Bitmap?,
    private val openUrl: (String) -> Unit,
    private val signIn: () -> Unit,
    private val notify: (String) -> Unit,
) {
    private val prefs = activity.getSharedPreferences("marks_panel", Context.MODE_PRIVATE)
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
        val actionRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, s.dp(4), 0, s.dp(8))
        }
        val addProject = MaterialButton(activity, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
            setText(R.string.agenda_new_project)
            setIconResource(R.drawable.ic_add)
            setOnClickListener { showCreateProject(s, agenda) }
        }
        val addTask = MaterialButton(activity, null, com.google.android.material.R.attr.materialButtonTonalStyle).apply {
            setText(R.string.agenda_new_task)
            setIconResource(R.drawable.ic_add)
            setOnClickListener {
                if (agenda.projects.isEmpty()) {
                    showCreateProject(s, agenda)
                } else {
                    showCreateTask(s, agenda)
                }
            }
        }
        actionRow.addView(
            addProject,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = s.dp(8)
            },
        )
        actionRow.addView(addTask)
        s.body.addView(actionRow)

        val today = LocalDate.now().toString()
        val open = agenda.tasks.filter { !it.done }
        val groups = listOf(
            R.string.agenda_overdue to open.filter { it.dueDate != null && it.dueDate < today },
            R.string.agenda_today to open.filter { it.dueDate == today },
            R.string.agenda_upcoming to open.filter { it.dueDate != null && it.dueDate > today }.sortedBy { it.dueDate },
            R.string.agenda_no_date to open.filter { it.dueDate == null },
            R.string.agenda_done to agenda.tasks.filter { it.done }.take(10),
        )
        if (agenda.tasks.isEmpty()) {
            s.message(
                activity.getString(
                    if (agenda.projects.isEmpty()) R.string.agenda_no_projects else R.string.agenda_empty,
                ),
            )
        }
        for ((label, tasks) in groups) {
            if (tasks.isEmpty()) continue
            s.section(activity.getString(label))
            tasks.forEach { task -> s.body.addView(taskRow(s, agenda, task)) }
        }
    }

    private fun showCreateProject(s: Sheet, agenda: NitorelBridge.Agenda) {
        val density = activity.resources.displayMetrics.density
        val pad = (24 * density).toInt()
        val box = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, (12 * density).toInt(), pad, 0)
        }
        val titleInput = EditText(activity).apply {
            hint = activity.getString(R.string.agenda_project_name_hint)
            setSingleLine()
            filters = arrayOf(android.text.InputFilter.LengthFilter(300))
        }
        var chosenDate: String? = null
        val dateRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, (12 * density).toInt(), 0, 0)
        }
        val dateButton = MaterialButton(activity, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
            text = activity.getString(R.string.agenda_pick_date)
        }
        val clearDate = MaterialButton(activity, null, android.R.attr.borderlessButtonStyle).apply {
            setText(R.string.agenda_clear_date)
            visibility = android.view.View.GONE
        }
        dateButton.setOnClickListener {
            pickDate(chosenDate) { picked ->
                chosenDate = picked
                dateButton.text = picked
                clearDate.visibility = android.view.View.VISIBLE
            }
        }
        clearDate.setOnClickListener {
            chosenDate = null
            dateButton.text = activity.getString(R.string.agenda_pick_date)
            clearDate.visibility = android.view.View.GONE
        }
        dateRow.addView(dateButton)
        dateRow.addView(clearDate)
        box.addView(titleInput)
        box.addView(dateRow)

        MaterialAlertDialogBuilder(activity)
            .setTitle(R.string.agenda_new_project)
            .setView(box)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_create) { _, _ ->
                val name = titleInput.text?.toString()?.trim().orEmpty()
                if (name.isEmpty()) return@setPositiveButton
                bridge.createProject(agenda.version, name, chosenDate) { result ->
                    when (result) {
                        NitorelBridge.Result.Saved -> {
                            notify(activity.getString(R.string.agenda_project_created))
                            loadAgenda(s)
                        }
                        is NitorelBridge.Result.Failed -> {
                            val msg = when (result.detail) {
                                "conflict" -> activity.getString(R.string.agenda_changed)
                                "plan_limit" -> activity.getString(R.string.agenda_project_limit)
                                else -> activity.getString(R.string.save_failed_detail, result.detail)
                            }
                            notify(msg)
                            loadAgenda(s)
                        }
                        else -> {
                            notify(activity.getString(R.string.signed_out))
                            loadAgenda(s)
                        }
                    }
                }
            }
            .show()
        titleInput.requestFocus()
    }

    private fun showCreateTask(s: Sheet, agenda: NitorelBridge.Agenda) {
        val projects = agenda.projects
        if (projects.isEmpty()) {
            showCreateProject(s, agenda)
            return
        }
        val density = activity.resources.displayMetrics.density
        val pad = (24 * density).toInt()
        val box = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, (12 * density).toInt(), pad, 0)
        }
        val titleInput = EditText(activity).apply {
            hint = activity.getString(R.string.agenda_task_name_hint)
            setSingleLine()
            filters = arrayOf(android.text.InputFilter.LengthFilter(300))
        }
        val projectSpinner = Spinner(activity).apply {
            adapter = ArrayAdapter(
                activity,
                android.R.layout.simple_spinner_dropdown_item,
                projects.map { it.title },
            )
            val lastId = prefs.getString("last_project_id", null)
            val idx = projects.indexOfFirst { it.id == lastId }
            if (idx >= 0) setSelection(idx)
        }
        var chosenDate: String? = LocalDate.now().toString()
        val dateRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, (12 * density).toInt(), 0, 0)
        }
        val dateButton = MaterialButton(activity, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
            text = chosenDate
        }
        val clearDate = MaterialButton(activity, null, android.R.attr.borderlessButtonStyle).apply {
            setText(R.string.agenda_clear_date)
        }
        dateButton.setOnClickListener {
            pickDate(chosenDate) { picked ->
                chosenDate = picked
                dateButton.text = picked
                clearDate.visibility = android.view.View.VISIBLE
            }
        }
        clearDate.setOnClickListener {
            chosenDate = null
            dateButton.text = activity.getString(R.string.agenda_pick_date)
            clearDate.visibility = android.view.View.GONE
        }
        dateRow.addView(dateButton)
        dateRow.addView(clearDate)

        box.addView(titleInput)
        box.addView(
            projectSpinner,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = (12 * density).toInt()
            },
        )
        box.addView(dateRow)

        MaterialAlertDialogBuilder(activity)
            .setTitle(R.string.agenda_new_task)
            .setView(box)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.agenda_add_task) { _, _ ->
                val title = titleInput.text?.toString()?.trim().orEmpty()
                val project = projects.getOrNull(projectSpinner.selectedItemPosition) ?: return@setPositiveButton
                if (title.isEmpty()) return@setPositiveButton
                bridge.createTask(agenda.version, project.id, title, chosenDate) { result ->
                    when (result) {
                        NitorelBridge.Result.Saved -> {
                            prefs.edit { putString("last_project_id", project.id) }
                            notify(activity.getString(R.string.agenda_task_created))
                            loadAgenda(s)
                        }
                        is NitorelBridge.Result.Failed -> {
                            notify(
                                activity.getString(
                                    if (result.detail == "conflict") R.string.agenda_changed else R.string.save_failed_detail,
                                    result.detail,
                                ),
                            )
                            loadAgenda(s)
                        }
                        else -> {
                            notify(activity.getString(R.string.signed_out))
                            loadAgenda(s)
                        }
                    }
                }
            }
            .show()
        titleInput.requestFocus()
    }

    private fun pickDate(current: String?, onPicked: (String) -> Unit) {
        val cal = Calendar.getInstance()
        if (current != null) {
            runCatching {
                val parsed = LocalDate.parse(current)
                cal.set(parsed.year, parsed.monthValue - 1, parsed.dayOfMonth)
            }
        }
        DatePickerDialog(
            activity,
            { _, year, month, day ->
                onPicked(String.format(Locale.US, "%04d-%02d-%02d", year, month + 1, day))
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH),
        ).show()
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
