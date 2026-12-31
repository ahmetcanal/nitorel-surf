package com.nitorel.surf

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

data class Notebook(val id: String, val name: String, val createdAt: Long)

/** A note (Markdown the user writes) or a saved page (a clipped article with its link). */
data class NotebookEntry(
    val id: String,
    val notebookId: String?,
    val kind: Kind,
    val title: String,
    val url: String,
    val createdAt: Long,
    val updatedAt: Long,
) {
    enum class Kind { NOTE, PAGE }
}

/**
 * Notebooks on the phone, like Surf desktop's: notes and saved pages. Notes outside a notebook are
 * drafts ("Taslaklar"). Bodies are Markdown files next to the index, so a big page never slows the list.
 */
class NotebookStore(private val context: Context) {
    private val dir = File(context.filesDir, "notebooks").apply { mkdirs() }
    private val index = AtomicFile(File(dir, "index.json"))
    private val notebooks = mutableListOf<Notebook>()
    private val entries = mutableListOf<NotebookEntry>()

    /** Called after any change (vault sync uses it to know there is something to send). */
    var onChange: (() -> Unit)? = null

    init {
        load()
    }

    fun notebooks(): List<Notebook> = notebooks.sortedBy { it.name.lowercase() }

    fun notebook(id: String?): Notebook? = id?.let { i -> notebooks.firstOrNull { it.id == i } }

    fun entries(notebookId: String?): List<NotebookEntry> =
        entries.filter { it.notebookId == notebookId }.sortedByDescending { it.updatedAt }

    fun allEntries(): List<NotebookEntry> = entries.toList()

    fun entry(id: String): NotebookEntry? = entries.firstOrNull { it.id == id }

    fun count(notebookId: String?): Int = entries.count { it.notebookId == notebookId }

    fun createNotebook(name: String): Notebook {
        val existing = notebooks.firstOrNull { it.name.equals(name.trim(), ignoreCase = true) }
        if (existing != null) return existing
        val nb = Notebook(
            UUID.randomUUID().toString(),
            name.trim().take(NAME_MAX).ifEmpty { context.getString(R.string.default_notebook_name) },
            System.currentTimeMillis(),
        )
        notebooks += nb
        save()
        return nb
    }

    fun renameNotebook(id: String, name: String) {
        val i = notebooks.indexOfFirst { it.id == id }
        if (i < 0 || name.isBlank()) return
        notebooks[i] = notebooks[i].copy(name = name.trim().take(NAME_MAX))
        save()
    }

    /** Deletes the notebook; its notes and pages go with it. */
    fun deleteNotebook(id: String) {
        entries.filter { it.notebookId == id }.forEach { body(it.id).delete() }
        entries.removeAll { it.notebookId == id }
        notebooks.removeAll { it.id == id }
        save()
    }

    fun createNote(notebookId: String?, title: String, text: String, at: Long = System.currentTimeMillis()): NotebookEntry {
        val entry = NotebookEntry(UUID.randomUUID().toString(), notebookId, NotebookEntry.Kind.NOTE, cleanTitle(title, text), "", at, at)
        body(entry.id).writeText(text)
        entries += entry
        save()
        return entry
    }

    fun addPage(notebookId: String?, url: String, title: String, markdown: String): NotebookEntry {
        val now = System.currentTimeMillis()
        val entry = NotebookEntry(UUID.randomUUID().toString(), notebookId, NotebookEntry.Kind.PAGE, title.trim().ifEmpty { url }.take(TITLE_MAX), url, now, now)
        body(entry.id).writeText(markdown)
        entries += entry
        save()
        return entry
    }

    /** Saves a note's text; [at] lets sync keep the time a change was made in the vault. */
    fun updateNote(id: String, title: String, text: String, at: Long = System.currentTimeMillis()) {
        val i = entries.indexOfFirst { it.id == id }
        if (i < 0) return
        if (entries[i].title == title && text(id) == text) return
        body(id).writeText(text)
        entries[i] = entries[i].copy(title = cleanTitle(title, text), updatedAt = at)
        save()
    }

    fun move(id: String, notebookId: String?) {
        val i = entries.indexOfFirst { it.id == id }
        if (i < 0) return
        entries[i] = entries[i].copy(notebookId = notebookId, updatedAt = System.currentTimeMillis())
        save()
    }

    fun delete(id: String) {
        if (entries.removeAll { it.id == id }) {
            body(id).delete()
            save()
        }
    }

    fun text(id: String): String = runCatching { body(id).readText() }.getOrDefault("")

    private fun body(id: String) = File(dir, "$id.md")

    private fun cleanTitle(title: String, text: String): String =
        title.trim().ifEmpty { text.lineSequence().map { it.trim().trimStart('#').trim() }.firstOrNull { it.isNotEmpty() }.orEmpty() }
            .take(TITLE_MAX)
            .ifEmpty { context.getString(R.string.untitled_note) }

    private fun load() {
        val json = runCatching { JSONObject(String(index.readFully(), Charsets.UTF_8)) }.getOrNull() ?: return
        val nbs = json.optJSONArray("notebooks") ?: JSONArray()
        for (i in 0 until nbs.length()) {
            val o = nbs.getJSONObject(i)
            notebooks += Notebook(o.getString("id"), o.optString("name"), o.optLong("createdAt"))
        }
        val es = json.optJSONArray("entries") ?: JSONArray()
        for (i in 0 until es.length()) {
            val o = es.getJSONObject(i)
            entries += NotebookEntry(
                o.getString("id"),
                o.optString("notebookId").takeIf { it.isNotEmpty() && !o.isNull("notebookId") },
                if (o.optString("kind") == "page") NotebookEntry.Kind.PAGE else NotebookEntry.Kind.NOTE,
                o.optString("title"),
                o.optString("url"),
                o.optLong("createdAt"),
                o.optLong("updatedAt"),
            )
        }
    }

    private fun save() {
        val json = JSONObject()
            .put("version", 1)
            .put("notebooks", JSONArray(notebooks.map { JSONObject().put("id", it.id).put("name", it.name).put("createdAt", it.createdAt) }))
            .put(
                "entries",
                JSONArray(
                    entries.map {
                        JSONObject().put("id", it.id).put("notebookId", it.notebookId ?: JSONObject.NULL)
                            .put("kind", if (it.kind == NotebookEntry.Kind.PAGE) "page" else "note")
                            .put("title", it.title).put("url", it.url)
                            .put("createdAt", it.createdAt).put("updatedAt", it.updatedAt)
                    },
                ),
            )
        val out = index.startWrite()
        try {
            out.write(json.toString().toByteArray(Charsets.UTF_8))
            index.finishWrite(out)
        } catch (e: Exception) {
            index.failWrite(out)
            throw e
        }
        onChange?.invoke()
    }

    private companion object {
        const val NAME_MAX = 80
        const val TITLE_MAX = 200
    }
}
