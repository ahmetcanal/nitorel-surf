package com.nitorel.surf

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.util.UUID

/** The desktop's collection colors, in the same order and with the same ids. */
enum class CollectionColor(val id: String, val hex: Long) {
    AMBER("amber", 0xFFC68A3F),
    TEAL("teal", 0xFF4B8FA6),
    VIOLET("violet", 0xFF846CB4),
    ROSE("rose", 0xFFD07D88),
    INK("ink", 0xFF4C463E),
    ;

    val argb: Int get() = hex.toInt()

    companion object {
        fun of(id: String?): CollectionColor = entries.firstOrNull { it.id == id } ?: AMBER
    }
}

data class SurfCollection(
    val id: String,
    val name: String,
    val parentId: String?,
    val color: CollectionColor,
    val createdAt: String,
)

data class SurfCollectionItem(
    val id: String,
    val collectionId: String,
    val url: String,
    val title: String,
    val addedAt: String,
)

/**
 * Local link collections, kept on the phone only. The file has the desktop's snapshot shape
 * (version 1: collections, items), so a later import or sync can read it as is.
 */
class CollectionStore(context: Context) {
    private val file = AtomicFile(File(context.filesDir, "collections.json"))

    private val collections = mutableListOf<SurfCollection>()
    private val items = mutableListOf<SurfCollectionItem>()

    init {
        load()
    }

    fun all(): List<SurfCollection> = collections.toList()

    fun get(id: String): SurfCollection? = collections.firstOrNull { it.id == id }

    /** Newest first, like the desktop sidebar. */
    fun items(collectionId: String): List<SurfCollectionItem> =
        items.filter { it.collectionId == collectionId }.sortedByDescending { it.addedAt }

    fun count(collectionId: String): Int = items.count { it.collectionId == collectionId }

    fun create(name: String, color: CollectionColor): SurfCollection {
        val collection = SurfCollection(UUID.randomUUID().toString(), clean(name), null, color, now())
        collections += collection
        save()
        return collection
    }

    fun update(id: String, name: String, color: CollectionColor) {
        val index = collections.indexOfFirst { it.id == id }
        if (index < 0) return
        collections[index] = collections[index].copy(name = clean(name), color = color)
        save()
    }

    /** Deletes the collection, its subcollections (from desktop sync) and their links. */
    fun delete(id: String) {
        val gone = mutableSetOf(id)
        do {
            val more = collections.filter { it.parentId in gone && it.id !in gone }.map { it.id }
            gone += more
        } while (more.isNotEmpty())
        collections.removeAll { it.id in gone }
        items.removeAll { it.collectionId in gone }
        save()
    }

    fun allItems(): List<SurfCollectionItem> = items.toList()

    /** Replaces everything at once (collection sync). */
    fun replace(nextCollections: List<SurfCollection>, nextItems: List<SurfCollectionItem>) {
        collections.clear()
        collections += nextCollections
        val known = collections.map { it.id }.toSet()
        items.clear()
        items += nextItems.filter { it.collectionId in known && AddressInput.isWebUrl(it.url) }
        save()
    }

    /** Adds a link; false if the collection already holds this URL. */
    fun add(collectionId: String, url: String, title: String): Boolean {
        if (get(collectionId) == null || !AddressInput.isWebUrl(url)) return false
        if (items.any { it.collectionId == collectionId && it.url == url }) return false
        items += SurfCollectionItem(
            UUID.randomUUID().toString(),
            collectionId,
            url,
            title.trim().ifEmpty { url }.take(TITLE_MAX),
            now(),
        )
        save()
        return true
    }

    fun remove(itemId: String) {
        if (items.removeAll { it.id == itemId }) save()
    }

    private fun clean(name: String) = name.trim().take(NAME_MAX)

    private fun now() = Instant.now().toString()

    private fun load() {
        val raw = runCatching { file.readFully().decodeToString() }.getOrNull() ?: return
        runCatching {
            val json = JSONObject(raw)
            val list = json.optJSONArray("collections") ?: JSONArray()
            for (i in 0 until list.length()) {
                val c = list.getJSONObject(i)
                val id = c.optString("id").takeIf { it.isNotEmpty() } ?: continue
                collections += SurfCollection(
                    id,
                    c.optString("name"),
                    c.optString("parentId").takeIf { it.isNotEmpty() && it != "null" },
                    CollectionColor.of(c.optString("color")),
                    c.optString("createdAt"),
                )
            }
            val known = collections.map { it.id }.toSet()
            val links = json.optJSONArray("items") ?: JSONArray()
            for (i in 0 until links.length()) {
                val item = links.getJSONObject(i)
                val collectionId = item.optString("collectionId")
                val url = item.optString("url")
                if (collectionId !in known || !AddressInput.isWebUrl(url)) continue
                items += SurfCollectionItem(
                    item.optString("id").ifEmpty { UUID.randomUUID().toString() },
                    collectionId,
                    url,
                    item.optString("title"),
                    item.optString("addedAt"),
                )
            }
        }.onFailure {
            // A broken file must not lose what is still readable on the next save: keep a copy.
            collections.clear()
            items.clear()
            runCatching { file.baseFile.copyTo(File(file.baseFile.path + ".broken"), overwrite = true) }
        }
    }

    private fun save() {
        val json = JSONObject()
            .put("version", 1)
            .put(
                "collections",
                JSONArray(
                    collections.map {
                        JSONObject()
                            .put("id", it.id)
                            .put("name", it.name)
                            .put("parentId", it.parentId ?: JSONObject.NULL)
                            .put("color", it.color.id)
                            .put("createdAt", it.createdAt)
                    },
                ),
            )
            .put(
                "items",
                JSONArray(
                    items.map {
                        JSONObject()
                            .put("id", it.id)
                            .put("collectionId", it.collectionId)
                            .put("url", it.url)
                            .put("title", it.title)
                            .put("addedAt", it.addedAt)
                    },
                ),
            )
            .put("selectedCollectionId", JSONObject.NULL)
        val out = file.startWrite()
        try {
            out.write(json.toString().toByteArray())
            file.finishWrite(out)
        } catch (error: Exception) {
            file.failWrite(out)
            throw error
        }
    }

    private companion object {
        const val NAME_MAX = 80
        const val TITLE_MAX = 300
    }
}
