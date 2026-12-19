package com.nitorel.surf

import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.view.LayoutInflater
import android.view.View
import android.widget.LinearLayout
import android.widget.PopupMenu
import java.text.NumberFormat
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.isVisible
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.nitorel.surf.databinding.DialogCollectionBinding
import com.nitorel.surf.databinding.ItemCollectionBinding
import com.nitorel.surf.databinding.ItemTabBinding
import com.nitorel.surf.databinding.SheetCollectionsBinding

/** The collections sheet, and the dialogs that add a page to a collection or edit one. */
class CollectionsController(
    private val activity: AppCompatActivity,
    private val store: CollectionStore,
    private val openUrl: (String) -> Unit,
    private val openAll: (List<String>) -> Unit,
    private val notify: (String) -> Unit,
    private val favicon: (String) -> android.graphics.Bitmap? = { null },
) {
    private var sheet: BottomSheetDialog? = null

    /** Shows the list of collections, or straight into one when [collectionId] is given. */
    fun show(collectionId: String? = null) {
        sheet?.dismiss()
        val dialog = BottomSheetDialog(activity)
        val view = SheetCollectionsBinding.inflate(LayoutInflater.from(dialog.context))
        dialog.setContentView(view.root)
        dialog.setOnDismissListener { if (sheet === dialog) sheet = null }
        sheet = dialog
        val collection = collectionId?.let(store::get)
        if (collection != null) renderCollection(view, collection) else renderList(view)
        dialog.show()
    }

    fun dismiss() {
        sheet?.dismiss()
    }

    /** Asks which collection to put [url] in (or makes a new one), then adds it. */
    fun pickAndAdd(url: String, title: String) {
        if (!AddressInput.isWebUrl(url)) {
            notify(activity.getString(R.string.not_a_web_page))
            return
        }
        val collections = store.all()
        if (collections.isEmpty()) {
            editDialog(null) { created -> add(created, url, title) }
            return
        }
        val labels = collections.map { "${it.name}  ·  ${store.count(it.id)}" } +
            activity.getString(R.string.new_collection)
        MaterialAlertDialogBuilder(activity)
            .setTitle(R.string.add_to_collection)
            .setItems(labels.toTypedArray()) { _, which ->
                val target = collections.getOrNull(which)
                if (target != null) add(target, url, title) else editDialog(null) { created -> add(created, url, title) }
            }
            .setNegativeButton(R.string.action_cancel, null)
            .show()
    }

    private fun add(collection: SurfCollection, url: String, title: String) {
        val added = store.add(collection.id, url, title)
        notify(
            activity.getString(
                if (added) R.string.added_to_collection else R.string.already_in_collection,
                collection.name,
            ),
        )
    }

    private fun renderList(view: SheetCollectionsBinding) {
        view.collectionsBack.isVisible = false
        view.collectionsDot.isVisible = false
        view.collectionsMore.isVisible = false
        view.collectionsTitle.text = activity.getString(R.string.collections)
        view.collectionsAction.text = activity.getString(R.string.new_collection)
        view.collectionsAction.setIconResource(R.drawable.ic_add)
        view.collectionsAction.setOnClickListener {
            editDialog(null) { created -> renderCollection(view, created) }
        }

        view.collectionsList.removeAllViews()
        val collections = store.all()
        view.collectionsEmpty.isVisible = collections.isEmpty()
        view.collectionsEmpty.text = activity.getString(R.string.collections_empty)
        for (collection in collections) {
            val row = ItemCollectionBinding.inflate(LayoutInflater.from(view.root.context), view.collectionsList, false)
            row.collectionDot.background = dot(collection.color)
            row.collectionName.text = collection.name
            row.collectionCount.text = NumberFormat.getIntegerInstance().format(store.count(collection.id))
            row.root.setOnClickListener { renderCollection(view, collection) }
            view.collectionsList.addView(row.root)
        }
    }

    private fun renderCollection(view: SheetCollectionsBinding, collection: SurfCollection) {
        val links = store.items(collection.id)
        view.collectionsBack.isVisible = true
        view.collectionsBack.setOnClickListener { renderList(view) }
        view.collectionsDot.isVisible = true
        view.collectionsDot.background = dot(collection.color)
        view.collectionsTitle.text = collection.name
        view.collectionsAction.text = activity.getString(R.string.open_all)
        view.collectionsAction.icon = null
        view.collectionsAction.isEnabled = links.isNotEmpty()
        view.collectionsAction.setOnClickListener {
            dismiss()
            // Oldest first, so the tabs end up in the order the links were saved.
            openAll(links.reversed().map { it.url })
        }
        view.collectionsMore.isVisible = true
        view.collectionsMore.setOnClickListener { anchor ->
            PopupMenu(activity, anchor).apply {
                menu.add(0, 1, 1, R.string.edit_collection)
                menu.add(0, 2, 2, R.string.delete_collection)
                setOnMenuItemClickListener { item ->
                    when (item.itemId) {
                        1 -> editDialog(collection) { updated -> renderCollection(view, updated) }
                        2 -> confirmDelete(collection, links.size) { renderList(view) }
                    }
                    true
                }
                show()
            }
        }

        view.collectionsList.removeAllViews()
        view.collectionsEmpty.isVisible = links.isEmpty()
        view.collectionsEmpty.text = activity.getString(R.string.collection_empty)
        for (link in links) {
            val row = ItemTabBinding.inflate(LayoutInflater.from(view.root.context), view.collectionsList, false)
            row.tabTitle.text = link.title
            row.tabUrl.text = link.url
            favicon(link.url)?.let {
                row.tabIcon.setImageBitmap(it)
                row.tabIcon.isVisible = true
            }
            row.tabClose.contentDescription = activity.getString(R.string.remove_link)
            row.root.setOnClickListener {
                dismiss()
                openUrl(link.url)
            }
            row.tabClose.setOnClickListener {
                store.remove(link.id)
                renderCollection(view, collection)
            }
            view.collectionsList.addView(row.root)
        }
    }

    /** Creates a collection ([existing] null) or edits one, then calls [done] with the result. */
    private fun editDialog(existing: SurfCollection?, done: (SurfCollection) -> Unit) {
        val view = DialogCollectionBinding.inflate(activity.layoutInflater)
        var color = existing?.color ?: CollectionColor.AMBER
        view.collectionNameInput.setText(existing?.name.orEmpty())

        val swatches = CollectionColor.entries.map { option ->
            View(activity).apply {
                val size = dp(36)
                layoutParams = LinearLayout.LayoutParams(size, size).apply { marginEnd = dp(12) }
                contentDescription = activity.getString(colorLabel(option))
                isClickable = true
                isFocusable = true
            } to option
        }
        fun paint() = swatches.forEach { (swatch, option) ->
            swatch.background = dot(option, selected = option == color)
            swatch.isSelected = option == color
        }
        swatches.forEach { (swatch, option) ->
            swatch.setOnClickListener {
                color = option
                paint()
            }
            view.collectionColors.addView(swatch)
        }
        paint()

        val dialog = MaterialAlertDialogBuilder(activity)
            .setTitle(if (existing == null) R.string.new_collection else R.string.edit_collection)
            .setView(view.root)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(if (existing == null) R.string.action_create else R.string.action_save_short, null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val name = view.collectionNameInput.text?.toString()?.trim().orEmpty()
                if (name.isEmpty()) {
                    view.collectionNameLayout.error = activity.getString(R.string.collection_name_hint)
                    return@setOnClickListener
                }
                val result = if (existing == null) {
                    store.create(name, color)
                } else {
                    store.update(existing.id, name, color)
                    store.get(existing.id) ?: existing
                }
                dialog.dismiss()
                done(result)
            }
        }
        dialog.show()
        view.collectionNameInput.requestFocus()
    }

    private fun confirmDelete(collection: SurfCollection, count: Int, done: () -> Unit) {
        MaterialAlertDialogBuilder(activity)
            .setTitle(R.string.delete_collection)
            .setMessage(activity.resources.getQuantityString(R.plurals.delete_collection_confirm, count, collection.name, count))
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_delete) { _, _ ->
                store.delete(collection.id)
                done()
            }
            .show()
    }

    private fun dot(color: CollectionColor, selected: Boolean = false) = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(color.argb)
        if (selected) setStroke(dp(3), ColorStateList.valueOf(activity.getColor(R.color.surf_ink)))
    }

    private fun colorLabel(color: CollectionColor) = when (color) {
        CollectionColor.AMBER -> R.string.color_amber
        CollectionColor.TEAL -> R.string.color_teal
        CollectionColor.VIOLET -> R.string.color_violet
        CollectionColor.ROSE -> R.string.color_rose
        CollectionColor.INK -> R.string.color_ink
    }

    private fun dp(value: Int) = (value * activity.resources.displayMetrics.density).toInt()
}
