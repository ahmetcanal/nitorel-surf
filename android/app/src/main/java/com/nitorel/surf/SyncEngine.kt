package com.nitorel.surf

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Base64
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicReference

/*
 * Both syncs that need the Nitorel account. Each is opt-in, off by default, as on desktop.
 *
 * Collections <-> Surf's cloud state (sync.nitorel.com/api/sync/surf-state, the file Surf desktop
 * writes). Android touches only its `collections` part and leaves desktop's tabs and workspaces as
 * they are. It writes only on top of a state desktop already created, always with If-Match, so a
 * desktop change in between is never overwritten: the next run merges again. Changes on either side
 * win over an unchanged other side; deletions on either side are carried over.
 *
 * Notebooks <-> the vault's `Surf/` folder (free with an account), with desktop's rules: notes become
 * `Surf/<notebook>/<title>.md` (drafts: `Surf/Taslaklar/`), every write is etag-checked, a note
 * changed on both sides keeps both (Surf's copy as "… (çakışma Surf <time>).md"), new vault files
 * become notes, and saved pages go one way as `surf: sayfa` files.
 */
class SyncEngine(
    private val context: Context,
    private val account: NitorelAccount,
    private val collections: CollectionStore,
    private val notebooks: NotebookStore,
) {
    enum class Outcome { OK, SIGNED_OUT, PRO_REQUIRED, NO_CLOUD_STATE, LOCKED, CONFLICT, OFFLINE, ERROR }

    enum class Unlock { OK, NOT_ENCRYPTED, WRONG_PASSPHRASE, FAILED }

    data class DesktopTab(val title: String, val url: String, val workspace: String, val pinned: Boolean)

    private val prefs = context.getSharedPreferences("nitorel_sync", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var running = false

    var collectionsEnabled: Boolean
        get() = prefs.getBoolean("collections_on", false)
        set(value) = prefs.edit { putBoolean("collections_on", value) }

    var vaultEnabled: Boolean
        get() = prefs.getBoolean("vault_on", false)
        set(value) = prefs.edit { putBoolean("vault_on", value) }

    val lastRun: Long get() = prefs.getLong("last_run", 0)

    /** Runs the syncs that are on; [done] gets one outcome per sync, on the main thread. */
    fun run(force: Boolean = false, done: (Map<String, Outcome>) -> Unit) {
        if (running || !account.signedIn || (!collectionsEnabled && !vaultEnabled)) return done(emptyMap())
        if (!force && System.currentTimeMillis() - lastRun < AUTO_INTERVAL_MS) return done(emptyMap())
        running = true
        if (prefs.getString("account", null) != account.userId) {
            reset()
            prefs.edit { putString("account", account.userId) }
        }
        account.io.execute {
            details.clear()
            val results = linkedMapOf<String, Outcome>()
            if (collectionsEnabled) results["collections"] = guard("collections") { syncCollections() }
            if (vaultEnabled) results["vault"] = guard("vault") { syncVault() }
            prefs.edit { putLong("last_run", System.currentTimeMillis()) }
            running = false
            main.post { done(results) }
        }
    }

    private fun guard(part: String, block: () -> Outcome): Outcome = try {
        lastDetail = null
        block().also { if (it != Outcome.OK) details[part] = "$part ${lastDetail.orEmpty()}".trim() }
    } catch (e: java.io.IOException) {
        Outcome.OFFLINE
    } catch (e: Exception) {
        android.util.Log.w("NitorelSurf", "Sync failed", e)
        details[part] = "$part ${e.javaClass.simpleName}: ${e.message.orEmpty().take(80)}".trimEnd(' ', ':')
        Outcome.ERROR
    }

    private fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        val result = AtomicReference<Result<T>>()
        val latch = CountDownLatch(1)
        main.post {
            result.set(runCatching(block))
            latch.countDown()
        }
        latch.await()
        return result.get().getOrThrow()
    }

    /** The last refusal from the sync server, such as "403 sync_scope_required", shown with the message. */
    @Volatile private var lastDetail: String? = null

    /** Why each sync part last failed, such as "vault 403 sync_scope_required", shown with the message. */
    val details: MutableMap<String, String> = java.util.concurrent.ConcurrentHashMap()

    private fun statusOutcome(answer: NitorelAccount.Http): Outcome? {
        if (answer.status in 200..299) return null
        val code = runCatching { JSONObject(answer.body).optString("error") }.getOrNull().orEmpty()
            .takeIf { it.matches(Regex("[a-z_]{1,40}")) }
        // Any refusal is kept, so a later "failed" message can say which request and why.
        lastDetail = listOfNotNull(answer.status.toString(), code).joinToString(" ")
        return when (answer.status) {
            401, 403 -> Outcome.SIGNED_OUT
            402 -> Outcome.PRO_REQUIRED
            else -> null
        }
    }

    // region Collections

    private fun syncCollections(): Outcome {
        val remote = account.sync("GET", "/api/sync/surf-state")
        statusOutcome(remote)?.let { return it }
        if (remote.status == 404) return Outcome.NO_CLOUD_STATE
        if (remote.status != 200 || remote.etag == null) return Outcome.ERROR
        val wire = JSONObject(remote.body)
        val stored = storedKey()
        val sealedBy: SyncKey?
        val state = if (wire.optString("format") == SurfStateCrypto.FORMAT) {
            sealedBy = stored?.takeIf { it.matches(wire) } ?: return Outcome.LOCKED
            JSONObject(SurfStateCrypto.open(wire.getString("data"), wire.getString("iv"), sealedBy.key, account.userId.orEmpty()))
        } else {
            // Once this device has seen an encrypted copy, a plaintext one is not trusted.
            if (stored != null) return Outcome.ERROR
            sealedBy = null
            wire
        }
        if (state.optInt("version") != 1 || state.optString("format") != "nitorel-surf-sidebar") return Outcome.ERROR
        cacheDesktopTabs(state)
        val cloud = state.optJSONObject("collections") ?: JSONObject().put("collections", JSONArray()).put("items", JSONArray())

        val remoteFolders = objects(cloud.optJSONArray("collections")).associateBy { it.optString("id") }
        val remoteItems = objects(cloud.optJSONArray("items")).associateBy { it.optString("id") }
        val (localFolders, localItems) = onMain { collections.all() to collections.allItems() }
        val localF = localFolders.associateBy { it.id }
        val localI = localItems.associateBy { it.id }
        val lastF = stringMap("col_folders")
        val lastI = stringMap("col_items")

        val folders = linkedMapOf<String, SurfCollection>()
        for (id in (localF.keys + remoteFolders.keys)) {
            val local = localF[id]
            val cloudFolder = remoteFolders[id]?.let(::folderOf)
            val was = lastF[id]
            folders[id] = when {
                local != null && cloudFolder != null -> if (was != null && hashOf(local) != was) local else cloudFolder
                local != null -> if (was != null) continue else local // deleted in the cloud, or new here
                cloudFolder != null -> if (was != null) continue else cloudFolder // deleted here, or new there
                else -> continue
            }
        }
        // Drop folders whose parent chain is broken, so desktop's validator accepts the result.
        do {
            val broken = folders.values.filter { f -> f.parentId != null && f.parentId !in folders }.map { it.id }
            broken.forEach(folders::remove)
        } while (broken.isNotEmpty())

        val items = linkedMapOf<String, SurfCollectionItem>()
        for (id in (localI.keys + remoteItems.keys)) {
            val local = localI[id]
            val cloudItem = remoteItems[id]?.let(::itemOf)
            val was = lastI[id]
            val pick = when {
                local != null && cloudItem != null -> if (was != null && hashOf(local) != was) local else cloudItem
                local != null -> if (was != null) null else local
                cloudItem != null -> if (was != null) null else cloudItem
                else -> null
            } ?: continue
            if (pick.collectionId in folders && items.values.none { it.collectionId == pick.collectionId && it.url == pick.url }) {
                items[id] = pick
            }
        }
        val mergedFolders = folders.values.take(MAX_FOLDERS)
        val keptIds = mergedFolders.map { it.id }.toSet()
        val mergedItems = items.values.filter { it.collectionId in keptIds }.take(MAX_ITEMS)

        val nextCloud = JSONObject(cloud.toString())
            .put("collections", JSONArray(mergedFolders.map(::folderJson)))
            .put("items", JSONArray(mergedItems.map(::itemJson)))
        if (sameCollections(cloud, nextCloud).not()) {
            state.put("collections", nextCloud)
            val body = sealedBy?.let { seal(state.toString(), it) } ?: state.toString()
            if (body.toByteArray().size > MAX_STATE_BYTES) return Outcome.ERROR
            val put = account.sync("PUT", "/api/sync/surf-state", body, mapOf("content-type" to "application/json", "if-match" to remote.etag))
            statusOutcome(put)?.let { return it }
            if (put.status == 412 || put.status == 409) return Outcome.CONFLICT
            if (put.status !in 200..299) return Outcome.ERROR
        }
        onMain { collections.replace(mergedFolders, mergedItems) }
        prefs.edit {
            putString("col_folders", JSONObject(mergedFolders.associate { it.id to hashOf(it) }).toString())
            putString("col_items", JSONObject(mergedItems.associate { it.id to hashOf(it) }).toString())
        }
        return Outcome.OK
    }

    private class SyncKey(val key: ByteArray, val salt: String, val iterations: Int) {
        fun matches(envelope: JSONObject) = envelope.optInt("version") == 1 &&
            envelope.optString("kdf") == SurfStateCrypto.KDF &&
            envelope.optString("salt") == salt && envelope.optInt("iterations") == iterations
    }

    private fun storedKey(): SyncKey? = prefs.getString("sync_key", null)?.let { saved ->
        val o = JSONObject(account.unprotect(saved))
        SyncKey(Base64.getDecoder().decode(o.getString("key")), o.getString("salt"), o.getInt("iterations"))
    }

    private fun seal(plain: String, k: SyncKey): String {
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        return JSONObject()
            .put("version", 1).put("format", SurfStateCrypto.FORMAT).put("kdf", SurfStateCrypto.KDF)
            .put("iterations", k.iterations).put("salt", k.salt)
            .put("iv", Base64.getEncoder().encodeToString(iv))
            .put("data", SurfStateCrypto.seal(plain, iv, k.key, account.userId.orEmpty()))
            .toString()
    }

    /** Joins the encrypted cloud copy: keeps the derived key, never the passphrase. */
    fun unlock(passphrase: String, done: (Unlock) -> Unit) {
        account.io.execute {
            val result = runCatching {
                val remote = account.sync("GET", "/api/sync/surf-state")
                val wire = if (remote.status == 200) JSONObject(remote.body) else null
                if (wire == null) return@runCatching if (remote.status == 404) Unlock.NOT_ENCRYPTED else Unlock.FAILED
                if (wire.optString("format") != SurfStateCrypto.FORMAT) return@runCatching Unlock.NOT_ENCRYPTED
                val salt = wire.getString("salt")
                val iterations = wire.getInt("iterations")
                val key = SurfStateCrypto.derive(passphrase, salt, iterations)
                try {
                    SurfStateCrypto.open(wire.getString("data"), wire.getString("iv"), key, account.userId.orEmpty())
                } catch (e: GeneralSecurityException) {
                    return@runCatching Unlock.WRONG_PASSPHRASE
                }
                val o = JSONObject().put("key", Base64.getEncoder().encodeToString(key)).put("salt", salt).put("iterations", iterations)
                prefs.edit { putString("account", account.userId).putString("sync_key", account.protect(o.toString())) }
                Unlock.OK
            }.getOrDefault(Unlock.FAILED)
            main.post { done(result) }
        }
    }

    private fun sameCollections(a: JSONObject, b: JSONObject): Boolean {
        val key = { o: JSONObject ->
            objects(o.optJSONArray("collections")).map { hashOf(folderOf(it) ?: return@map "") }.sorted() +
                objects(o.optJSONArray("items")).map { hashOf(itemOf(it) ?: return@map "") }.sorted()
        }
        return key(a) == key(b)
    }

    private fun folderOf(o: JSONObject): SurfCollection? {
        val id = o.optString("id").takeIf(ID::matches) ?: return null
        return SurfCollection(
            id,
            clean(o.optString("name"), 80).ifEmpty { return null },
            o.optString("parentId").takeIf { !o.isNull("parentId") && ID.matches(it) },
            CollectionColor.of(o.optString("color")),
            clean(o.optString("createdAt"), 64).ifEmpty { Instant.now().toString() },
        )
    }

    private fun itemOf(o: JSONObject): SurfCollectionItem? {
        val id = o.optString("id").takeIf(ID::matches) ?: return null
        val url = o.optString("url").takeIf(AddressInput::isWebUrl) ?: return null
        return SurfCollectionItem(id, o.optString("collectionId"), url, clean(o.optString("title"), 200), clean(o.optString("addedAt"), 64))
    }

    private fun folderJson(f: SurfCollection) = JSONObject()
        .put("id", f.id).put("name", clean(f.name, 80)).put("parentId", f.parentId ?: JSONObject.NULL)
        .put("color", f.color.id).put("createdAt", clean(f.createdAt, 64))

    private fun itemJson(i: SurfCollectionItem) = JSONObject()
        .put("id", i.id).put("collectionId", i.collectionId).put("url", i.url.take(4096))
        .put("title", clean(i.title, 200)).put("addedAt", clean(i.addedAt, 64))

    private fun hashOf(f: SurfCollection) = sha("${f.name}|${f.color.id}|${f.parentId}")

    private fun hashOf(i: SurfCollectionItem) = sha("${i.url}|${i.title}|${i.collectionId}")

    // endregion

    // region Vault

    private data class Linked(val path: String, val etag: String, val hash: String)

    private data class LocalNote(val id: String, val path: String, val title: String, val text: String)

    private fun syncVault(): Outcome {
        val remote = mutableMapOf<String, String>()
        var cursor: String? = null
        do {
            val q = if (cursor != null) "?cursor=${Uri.encode(cursor)}" else ""
            val page = account.sync("GET", "/api/sync/files$q")
            statusOutcome(page)?.let { return it }
            if (page.status != 200) return Outcome.ERROR
            val json = JSONObject(page.body)
            objects(json.optJSONArray("files")).forEach { f ->
                val path = f.optString("path")
                if (isSurfPath(path)) remote[path] = f.optString("etag")
            }
            cursor = json.optString("cursor").takeIf { it.isNotEmpty() && !json.isNull("cursor") }
        } while (cursor != null)

        val linked = linkedMap("vault_notes")
        val sources = linkedMap("vault_pages")
        val ignored = stringMap("vault_ignored").toMutableMap()
        val unlinked = (prefs.getStringSet("vault_unlinked", emptySet()) ?: emptySet()).toMutableSet()

        val (notes, pages) = onMain { localNotes() to localPages() }
        val claimed = mutableSetOf<String>()

        for (note in notes) {
            if (note.id in unlinked) continue
            val hash = sha(note.text)
            val link = linked[note.id]
            if (link == null) {
                val (path, etag) = create(note.path, note.text, remote) ?: continue
                linked[note.id] = Linked(path, etag, hash)
                claimed += path
                continue
            }
            val remoteEtag = remote[link.path]
            claimed += link.path
            when {
                remoteEtag == null -> if (hash == link.hash) {
                    // Deleted in the vault: the note stays here, unlinked, and is not uploaded again.
                    linked.remove(note.id)
                    unlinked += note.id
                } else {
                    create(note.path, note.text, remote)?.let { (path, etag) -> linked[note.id] = Linked(path, etag, hash); claimed += path }
                }
                remoteEtag == link.etag -> when {
                    hash == link.hash && note.path == link.path -> Unit
                    note.path == link.path -> {
                        val put = account.sync("PUT", "/api/sync/file?path=${Uri.encode(link.path)}", note.text, md + ("if-match" to link.etag))
                        statusOutcome(put)?.let { return it }
                        if (put.status in 200..299 && put.etag != null) linked[note.id] = Linked(link.path, put.etag, hash)
                    }
                    else -> {
                        // Renamed or moved here: write the new path, then remove the old file.
                        val created = create(note.path, note.text, remote) ?: continue
                        account.sync("DELETE", "/api/sync/file?path=${Uri.encode(link.path)}", null, mapOf("if-match" to link.etag))
                        linked[note.id] = Linked(created.first, created.second, hash)
                        claimed += created.first
                    }
                }
                else -> {
                    val got = account.sync("GET", "/api/sync/file?path=${Uri.encode(link.path)}")
                    statusOutcome(got)?.let { return it }
                    if (got.status != 200) continue
                    if (hash != link.hash) {
                        // Changed on both sides: keep Surf's text next to it in the vault.
                        create(conflictPath(link.path), note.text, remote)
                    }
                    onMain { notebooks.updateNote(note.id, note.title, got.body) }
                    linked[note.id] = Linked(link.path, got.etag ?: remoteEtag, sha(got.body))
                }
            }
        }

        // Notes deleted here: delete their file if the vault still has the version we wrote.
        val noteIds = notes.map { it.id }.toSet()
        for ((id, link) in linked.toMap()) {
            if (id in noteIds) continue
            if (remote[link.path] == link.etag) {
                account.sync("DELETE", "/api/sync/file?path=${Uri.encode(link.path)}", null, mapOf("if-match" to link.etag))
            }
            linked.remove(id)
        }
        unlinked.retainAll(noteIds)

        // Saved pages: one way, Surf -> vault.
        val pageIds = pages.map { it.first.id }.toSet()
        for ((entry, markdown) in pages) {
            val fp = sha(markdown)
            val link = sources[entry.id]
            val path = pathFor(entry.notebookId, entry.title)
            if (link == null) {
                create(path, markdown, remote)?.let { (p, e) -> sources[entry.id] = Linked(p, e, fp); claimed += p }
                continue
            }
            claimed += link.path
            val remoteEtag = remote[link.path] ?: continue // deleted in the vault: not written again
            if (remoteEtag != link.etag || link.hash == fp) continue // edited there, or nothing new
            val put = account.sync("PUT", "/api/sync/file?path=${Uri.encode(link.path)}", markdown, md + ("if-match" to link.etag))
            if (put.status in 200..299 && put.etag != null) sources[entry.id] = Linked(link.path, put.etag, fp)
        }
        for ((id, link) in sources.toMap()) {
            if (id in pageIds) continue
            if (remote[link.path] == link.etag) {
                account.sync("DELETE", "/api/sync/file?path=${Uri.encode(link.path)}", null, mapOf("if-match" to link.etag))
            }
            sources.remove(id)
        }

        // New files in the vault's Surf folder become notes here (source pages are skipped).
        for ((path, etag) in remote) {
            if (path in claimed || ignored[path] == etag) continue
            if (linked.values.any { it.path == path } || sources.values.any { it.path == path }) continue
            val got = account.sync("GET", "/api/sync/file?path=${Uri.encode(path)}")
            if (got.status != 200) continue
            if (isSourceMarkdown(got.body)) {
                ignored[path] = got.etag ?: etag
                continue
            }
            val parts = path.removePrefix("Surf/").removeSuffix(".md").split('/')
            if (parts.size < 2) continue
            val folder = parts[0]
            val title = parts.drop(1).joinToString(" - ")
            val id = onMain {
                val nb = if (folder == DRAFTS) null else notebooks.createNotebook(folder).id
                notebooks.createNote(nb, title, got.body).id
            }
            linked[id] = Linked(path, got.etag ?: etag, sha(got.body))
        }

        prefs.edit {
            putString("vault_notes", linkedJson(linked))
            putString("vault_pages", linkedJson(sources))
            putString("vault_ignored", JSONObject(ignored as Map<*, *>).toString())
            putStringSet("vault_unlinked", unlinked)
        }
        return Outcome.OK
    }

    /** Writes a new file without overwriting: `name.md`, then `name (2).md`… Answers its path and etag. */
    private fun create(path: String, text: String, remote: MutableMap<String, String>): Pair<String, String>? {
        val base = path.removeSuffix(".md")
        for (n in 1..20) {
            val candidate = if (n == 1) "$base.md" else "$base ($n).md"
            if (candidate in remote) continue
            val put = account.sync("PUT", "/api/sync/file?path=${Uri.encode(candidate)}", text, md + ("if-none-match" to "*"))
            if (put.status == 412) continue
            if (put.status !in 200..299 || put.etag == null) return null
            remote[candidate] = put.etag
            return candidate to put.etag
        }
        return null
    }

    private fun localNotes(): List<LocalNote> {
        val used = mutableSetOf<String>()
        return notebooks.allEntries().filter { it.kind == NotebookEntry.Kind.NOTE }.sortedBy { it.createdAt }.map { e ->
            var path = pathFor(e.notebookId, e.title)
            var n = 2
            while (!used.add(path.lowercase())) path = pathFor(e.notebookId, "${e.title} (${n++})")
            LocalNote(e.id, path, e.title, notebooks.text(e.id))
        }
    }

    private fun localPages(): List<Pair<NotebookEntry, String>> =
        notebooks.allEntries().filter { it.kind == NotebookEntry.Kind.PAGE }.map { e ->
            e to sourceMarkdown(e, notebooks.notebook(e.notebookId)?.name ?: DRAFTS, notebooks.text(e.id))
        }

    private fun pathFor(notebookId: String?, title: String): String {
        val folder = notebooks.notebook(notebookId)?.name?.let { safeName(it, context.getString(R.string.default_notebook_name)) } ?: DRAFTS
        return "Surf/$folder/${safeName(title, context.getString(R.string.untitled_note))}.md"
    }

    /** Desktop's source file: `surf: sayfa` frontmatter, a one-way notice, the link, then the text. */
    private fun sourceMarkdown(e: NotebookEntry, notebook: String, clip: String): String {
        val body = clip.replace(Regex("^---\\n[\\s\\S]*?\\n---\\n"), "").trim()
            .removePrefix("# ${e.title.replace(Regex("\\s+"), " ")}").trim()
        val title = e.title.replace(Regex("\\s+"), " ").trim().ifEmpty { e.url }
        val saved = LocalDateTime.ofInstant(Instant.ofEpochMilli(e.createdAt), ZoneId.systemDefault()).toLocalDate().toString()
        val q = { v: String -> JSONObject.quote(v).replace("\\/", "/") }
        val head = listOf("---", "type: kaynak", "surf: sayfa", "title: ${q(title)}", "source: ${q(e.url)}", "created: ${q(saved)}", "tags:", "  - ${q("surf/sayfa")}", "---", "")
        return listOf(
            head.joinToString("\n"),
            "# $title\n",
            "> ${context.getString(R.string.sync_saved_page_notice, notebook)}\n",
            "[${e.url}](${e.url})\n",
            if (body.isNotEmpty()) "$body\n" else "",
        ).filter { it.isNotEmpty() }.joinToString("\n")
    }

    private fun isSourceMarkdown(markdown: String): Boolean {
        val m = Regex("^---\\r?\\n([\\s\\S]*?)\\r?\\n---").find(markdown) ?: return false
        return Regex("^surf:\\s*[\"']?(sayfa|video|belge)[\"']?\\s*$", RegexOption.MULTILINE).containsMatchIn(m.groupValues[1])
    }

    private fun conflictPath(path: String): String {
        val now = LocalDateTime.now()
        val stamp = "%04d-%02d-%02d %02d-%02d".format(now.year, now.monthValue, now.dayOfMonth, now.hour, now.minute)
        return path.replace(Regex("\\.md$"), " (${context.getString(R.string.sync_conflict_suffix, stamp)}).md")
    }

    private fun isSurfPath(p: String) = p.startsWith("Surf/") && p.endsWith(".md") && p.length <= 512 &&
        p.split('/').all { it.isNotEmpty() && it != "." && it != ".." } && p.none { it.code < 32 || it == '\\' }

    private fun safeName(name: String, fallback: String) = name
        .replace(Regex("[\\u0000-\\u001f\\\\/:*?\"<>|]"), "-")
        .replace(Regex("\\s+"), " ")
        .replace(Regex("^[.\\s]+|[.\\s]+$"), "")
        .take(120).trim()
        .ifEmpty { fallback }

    private val md = mapOf("content-type" to "text/markdown; charset=utf-8")

    // endregion

    private fun objects(array: JSONArray?): List<JSONObject> =
        if (array == null) emptyList() else (0 until array.length()).mapNotNull { array.optJSONObject(it) }

    private fun stringMap(key: String): Map<String, String> = runCatching {
        val o = JSONObject(prefs.getString(key, "{}")!!)
        o.keys().asSequence().associateWith { o.getString(it) }
    }.getOrDefault(emptyMap())

    private fun linkedMap(key: String): MutableMap<String, Linked> = runCatching {
        val o = JSONObject(prefs.getString(key, "{}")!!)
        o.keys().asSequence().associateWith { k ->
            val v = o.getJSONObject(k)
            Linked(v.getString("path"), v.getString("etag"), v.getString("hash"))
        }.toMutableMap()
    }.getOrDefault(mutableMapOf())

    private fun linkedJson(map: Map<String, Linked>) =
        JSONObject(map.mapValues { (_, l) -> JSONObject().put("path", l.path).put("etag", l.etag).put("hash", l.hash) }).toString()

    private fun clean(text: String, max: Int) = text.filter { it.code >= 32 && it.code != 127 }.trim().take(max)

    private fun sha(text: String) =
        MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

    /** Read-only snapshot of open tabs synced from desktop Surf (empty until synced). */
    fun desktopTabs(): List<DesktopTab> = runCatching {
        val arr = JSONArray(prefs.getString("desktop_tabs", "[]") ?: "[]")
        objects(arr).mapNotNull { o ->
            val url = o.optString("url").takeIf(AddressInput::isWebUrl) ?: return@mapNotNull null
            DesktopTab(
                title = clean(o.optString("title"), 200),
                url = url,
                workspace = clean(o.optString("workspace"), 40),
                pinned = o.optBoolean("pinned", false),
            )
        }
    }.getOrDefault(emptyList())

    /** Sends an open mobile tab into E2EE surf-state so desktop Surf can open it in 1 click. */
    fun sendTabToDesktop(title: String, url: String, done: (Outcome) -> Unit) {
        if (!account.signedIn) return done(Outcome.SIGNED_OUT)
        if (!AddressInput.isWebUrl(url)) return done(Outcome.ERROR)
        account.io.execute {
            val outcome = guard("send-tab") {
                val remote = account.sync("GET", "/api/sync/surf-state")
                statusOutcome(remote)?.let { return@guard it }
                if (remote.status == 404) return@guard Outcome.NO_CLOUD_STATE
                if (remote.status != 200 || remote.etag == null) return@guard Outcome.ERROR
                val wire = JSONObject(remote.body)
                val stored = storedKey()
                val sealedBy: SyncKey?
                val state = if (wire.optString("format") == SurfStateCrypto.FORMAT) {
                    sealedBy = stored?.takeIf { it.matches(wire) } ?: return@guard Outcome.LOCKED
                    JSONObject(SurfStateCrypto.open(wire.getString("data"), wire.getString("iv"), sealedBy.key, account.userId.orEmpty()))
                } else {
                    if (stored != null) return@guard Outcome.ERROR
                    sealedBy = null
                    wire
                }
                if (state.optInt("version") != 1 || state.optString("format") != "nitorel-surf-sidebar") {
                    return@guard Outcome.ERROR
                }
                val cleanUrl = url.substringBefore('#').substringBefore('?').take(4096)
                if (!AddressInput.isWebUrl(cleanUrl)) return@guard Outcome.ERROR
                val existing = objects(state.optJSONArray("mobileTabs"))
                    .filterNot { it.optString("url") == cleanUrl }
                    .take(29)
                val nextArr = JSONArray()
                val entryId = "mob-${System.currentTimeMillis().toString(36)}"
                nextArr.put(
                    JSONObject()
                        .put("id", entryId)
                        .put("url", cleanUrl)
                        .put("title", clean(title, 200).ifEmpty { cleanUrl })
                        .put("sentAt", Instant.now().toString()),
                )
                for (item in existing) nextArr.put(item)
                state.put("mobileTabs", nextArr)
                val body = sealedBy?.let { seal(state.toString(), it) } ?: state.toString()
                if (body.toByteArray().size > MAX_STATE_BYTES) return@guard Outcome.ERROR
                val put = account.sync(
                    "PUT",
                    "/api/sync/surf-state",
                    body,
                    mapOf("content-type" to "application/json", "if-match" to remote.etag),
                )
                statusOutcome(put)?.let { return@guard it }
                if (put.status == 412 || put.status == 409) return@guard Outcome.CONFLICT
                if (put.status !in 200..299) return@guard Outcome.ERROR
                Outcome.OK
            }
            main.post { done(outcome) }
        }
    }

    private fun cacheDesktopTabs(state: JSONObject) {
        val workspaces = objects(state.optJSONArray("workspaces"))
            .associate { it.optString("id") to clean(it.optString("name"), 40) }
        val arr = JSONArray()
        val seen = mutableSetOf<String>()
        for (o in objects(state.optJSONArray("tabs"))) {
            val url = o.optString("url").takeIf(AddressInput::isWebUrl) ?: continue
            if (!seen.add(url)) continue
            val customTitle = clean(o.optString("customTitle"), 80)
            val title = customTitle.ifEmpty { clean(o.optString("title"), 200) }
            val workspace = workspaces[o.optString("workspaceId")].orEmpty()
            arr.put(
                JSONObject()
                    .put("title", title)
                    .put("url", url)
                    .put("workspace", workspace)
                    .put("pinned", o.optBoolean("pinned", false)),
            )
            if (arr.length() >= MAX_DESKTOP_TABS) break
        }
        prefs.edit { putString("desktop_tabs", arr.toString()) }
    }

    /** Forgets what was synced (after signing out or switching accounts). */
    fun reset() {
        val keep = collectionsEnabled to vaultEnabled
        prefs.edit { clear() }
        collectionsEnabled = keep.first
        vaultEnabled = keep.second
    }

    private companion object {
        const val DRAFTS = "Taslaklar"
        const val AUTO_INTERVAL_MS = 5 * 60_000L
        const val MAX_FOLDERS = 500
        const val MAX_ITEMS = 5000
        const val MAX_DESKTOP_TABS = 50
        const val MAX_STATE_BYTES = 2 * 1024 * 1024
        val ID = Regex("^[a-zA-Z0-9_-]{1,128}$")
    }
}
