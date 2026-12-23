package com.nitorel.surf

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.MediaStore
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.io.File

/**
 * Per-origin WebView permissions (camera, microphone, protected media) and camera/audio capture
 * intents for `<input type="file">`. Grants live in memory per session (private tabs keep their
 * own map, wiped when private browsing ends) and always require a secure origin (`https://` or
 * localhost) plus Android's runtime OS permission.
 */
class SitePermissions(
    private val activity: Activity,
    private val requestOsPermissions: (Array<String>, (Map<String, Boolean>) -> Unit) -> Unit,
    private val onOsPermissionDenied: () -> Unit,
) {
    private val normalGrants = HashMap<String, MutableSet<String>>()
    private val privateGrants = HashMap<String, MutableSet<String>>()

    private var activeRequest: PermissionRequest? = null
    private var activeDialog: AlertDialog? = null

    private var pendingPhotoFile: File? = null
    private var pendingPhotoUri: Uri? = null
    private var pendingVideoFile: File? = null
    private var pendingVideoUri: Uri? = null

    init {
        cleanStaleCaptures()
    }

    fun hasRememberedGrants(): Boolean = normalGrants.isNotEmpty() || privateGrants.isNotEmpty()

    fun clearAll() {
        normalGrants.clear()
        privateGrants.clear()
    }

    fun clearPrivate() {
        privateGrants.clear()
    }

    fun clearForUrl(url: String) {
        val key = originKey(url.toUri()) ?: return
        normalGrants.remove(key)
        privateGrants.remove(key)
    }

    fun onPermissionRequest(request: PermissionRequest, isPrivate: Boolean) {
        val origin = request.origin
        val key = originKey(origin)
        if (key == null || !isSecureOrigin(origin)) {
            request.deny()
            return
        }

        val wanted = request.resources.filter { it in SUPPORTED_RESOURCES }
        if (wanted.isEmpty()) {
            request.deny()
            return
        }

        // Another prompt still waiting is denied before showing the new one.
        cancelPendingRequest()

        val table = if (isPrivate) privateGrants else normalGrants
        val remembered = table[key].orEmpty()
        if (wanted.all { it in remembered } && osPermissionsFor(wanted).all(::hasOsPermission)) {
            request.grant(wanted.toTypedArray())
            return
        }

        val host = origin.host?.removePrefix("www.").orEmpty().ifBlank { key }
        val (titleRes, bodyRes) = promptCopy(wanted)

        activeRequest = request
        val dialog = MaterialAlertDialogBuilder(activity)
            .setTitle(titleRes)
            .setMessage(activity.getString(bodyRes, host))
            .setNegativeButton(R.string.permission_deny) { _, _ ->
                if (activeRequest === request) {
                    activeRequest = null
                    activeDialog = null
                    request.deny()
                }
            }
            .setPositiveButton(R.string.permission_allow) { _, _ ->
                if (activeRequest !== request) return@setPositiveButton
                activeDialog = null
                ensureOsPermissionsAndGrant(request, wanted, table, key)
            }
            .setOnCancelListener {
                if (activeRequest === request) {
                    activeRequest = null
                    activeDialog = null
                    request.deny()
                }
            }
            .create()
        activeDialog = dialog
        dialog.show()
    }

    fun onPermissionRequestCanceled(request: PermissionRequest) {
        if (activeRequest === request) {
            activeRequest = null
            activeDialog?.dismiss()
            activeDialog = null
        }
    }

    private fun cancelPendingRequest() {
        val pending = activeRequest
        activeRequest = null
        activeDialog?.dismiss()
        activeDialog = null
        runCatching { pending?.deny() }
    }

    private fun ensureOsPermissionsAndGrant(
        request: PermissionRequest,
        wanted: List<String>,
        table: MutableMap<String, MutableSet<String>>,
        originKey: String,
    ) {
        val missingOs = osPermissionsFor(wanted).filterNot(::hasOsPermission)
        if (missingOs.isEmpty()) {
            activeRequest = null
            finishGrant(request, wanted, table, originKey)
            return
        }
        requestOsPermissions(missingOs.toTypedArray()) {
            if (activeRequest !== request) return@requestOsPermissions
            activeRequest = null
            val grantable = wanted.filter { res -> osPermissionsFor(listOf(res)).all(::hasOsPermission) }
            if (grantable.isEmpty()) {
                runCatching { request.deny() }
                onOsPermissionDenied()
            } else {
                finishGrant(request, grantable, table, originKey)
            }
        }
    }

    private fun finishGrant(
        request: PermissionRequest,
        grantable: List<String>,
        table: MutableMap<String, MutableSet<String>>,
        originKey: String,
    ) {
        table.getOrPut(originKey) { HashSet() }.addAll(grantable)
        runCatching { request.grant(grantable.toTypedArray()) }
    }

    /**
     * Prepares the chooser Intent for `<input type="file">`, adding camera photo/video and voice
     * recorder capture options when accepted. If `capture` was requested on the input and Android's
     * CAMERA permission is not yet granted, asks for CAMERA first so `ACTION_IMAGE_CAPTURE` will
     * not throw `SecurityException`.
     */
    fun prepareFileChooser(
        params: WebChromeClient.FileChooserParams,
        launch: (Intent) -> Unit,
    ) {
        clearCaptureFiles()
        val types = params.acceptTypes.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        val wantsAll = types.isEmpty() || types.any { it == "*/*" }
        val wantsImage = wantsAll || types.any { it.startsWith("image/") || it in IMAGE_EXTS }
        val wantsVideo = wantsAll || types.any { it.startsWith("video/") || it in VIDEO_EXTS }
        val wantsAudio = wantsAll || types.any { it.startsWith("audio/") || it in AUDIO_EXTS }

        val needsCameraForCapture = (wantsImage || wantsVideo) && params.isCaptureEnabled && !hasOsPermission(Manifest.permission.CAMERA)
        if (needsCameraForCapture) {
            requestOsPermissions(arrayOf(Manifest.permission.CAMERA)) {
                launch(buildChooserIntent(params, wantsImage, wantsVideo, wantsAudio))
            }
            return
        }
        launch(buildChooserIntent(params, wantsImage, wantsVideo, wantsAudio))
    }

    private fun buildChooserIntent(
        params: WebChromeClient.FileChooserParams,
        wantsImage: Boolean,
        wantsVideo: Boolean,
        wantsAudio: Boolean,
    ): Intent {
        val extras = mutableListOf<Intent>()
        // Declaring CAMERA in AndroidManifest requires runtime CAMERA grant before launching ACTION_IMAGE_CAPTURE.
        val canLaunchCamera = hasOsPermission(Manifest.permission.CAMERA)
        if (canLaunchCamera && wantsImage) {
            createCaptureUri("photo_", ".jpg")?.let { (file, uri) ->
                val capture = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                if (capture.resolveActivity(activity.packageManager) != null) {
                    pendingPhotoFile = file
                    pendingPhotoUri = uri
                    extras += capture
                } else {
                    file.delete()
                }
            }
        }
        if (canLaunchCamera && wantsVideo) {
            createCaptureUri("video_", ".mp4")?.let { (file, uri) ->
                val capture = Intent(MediaStore.ACTION_VIDEO_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                if (capture.resolveActivity(activity.packageManager) != null) {
                    pendingVideoFile = file
                    pendingVideoUri = uri
                    extras += capture
                } else {
                    file.delete()
                }
            }
        }
        if (wantsAudio) {
            val record = Intent(MediaStore.Audio.Media.RECORD_SOUND_ACTION)
            if (record.resolveActivity(activity.packageManager) != null) {
                extras += record
            }
        }

        if (params.isCaptureEnabled && extras.size == 1) {
            return extras.first()
        }

        val base = params.createIntent()
        if (extras.isEmpty()) return base
        return Intent.createChooser(base, params.title).apply {
            putExtra(Intent.EXTRA_INITIAL_INTENTS, extras.toTypedArray())
        }
    }

    fun parseFileChooserResult(resultCode: Int, data: Intent?): Array<Uri>? {
        val photoFile = pendingPhotoFile
        val photoUri = pendingPhotoUri
        val videoFile = pendingVideoFile
        val videoUri = pendingVideoUri
        pendingPhotoFile = null
        pendingPhotoUri = null
        pendingVideoFile = null
        pendingVideoUri = null

        if (resultCode != Activity.RESULT_OK) {
            photoFile?.delete()
            videoFile?.delete()
            return null
        }

        val parsed = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        if (!parsed.isNullOrEmpty()) {
            if (photoFile != null && photoFile.length() == 0L) photoFile.delete()
            if (videoFile != null && videoFile.length() == 0L) videoFile.delete()
            return parsed
        }
        val clip = data?.clipData
        if (clip != null && clip.itemCount > 0) {
            val uris = (0 until clip.itemCount).mapNotNull { clip.getItemAt(it)?.uri }
            if (uris.isNotEmpty()) return uris.toTypedArray()
        }
        if (photoFile != null && photoUri != null && photoFile.exists() && photoFile.length() > 0L) {
            videoFile?.delete()
            return arrayOf(photoUri)
        }
        if (videoFile != null && videoUri != null && videoFile.exists() && videoFile.length() > 0L) {
            photoFile?.delete()
            return arrayOf(videoUri)
        }
        photoFile?.delete()
        videoFile?.delete()
        return null
    }

    fun destroy() {
        cancelPendingRequest()
        clearCaptureFiles()
    }

    private fun clearCaptureFiles() {
        pendingPhotoFile?.takeIf { it.length() == 0L }?.delete()
        pendingVideoFile?.takeIf { it.length() == 0L }?.delete()
        pendingPhotoFile = null
        pendingPhotoUri = null
        pendingVideoFile = null
        pendingVideoUri = null
    }

    private fun cleanStaleCaptures() {
        runCatching {
            val dir = File(activity.cacheDir, CAPTURES_DIR)
            val cutoff = System.currentTimeMillis() - 60 * 60 * 1000L
            dir.listFiles()?.forEach { f -> if (f.lastModified() < cutoff) f.delete() }
        }
    }

    private fun createCaptureUri(prefix: String, suffix: String): Pair<File, Uri>? = runCatching {
        val dir = File(activity.cacheDir, CAPTURES_DIR).apply { mkdirs() }
        val file = File.createTempFile(prefix, suffix, dir)
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
        file to uri
    }.getOrNull()

    private fun hasOsPermission(permission: String): Boolean =
        ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED

    companion object {
        private const val CAPTURES_DIR = "captures"

        private val SUPPORTED_RESOURCES = setOf(
            PermissionRequest.RESOURCE_VIDEO_CAPTURE,
            PermissionRequest.RESOURCE_AUDIO_CAPTURE,
            PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID,
        )

        private val IMAGE_EXTS = setOf(".jpg", ".jpeg", ".png", ".webp", ".heic", ".gif")
        private val VIDEO_EXTS = setOf(".mp4", ".webm", ".mov", ".mkv")
        private val AUDIO_EXTS = setOf(".mp3", ".wav", ".ogg", ".m4a", ".aac", ".opus")

        fun isSecureOrigin(uri: Uri?): Boolean {
            if (uri == null) return false
            val scheme = uri.scheme?.lowercase() ?: return false
            if (scheme == "https") return !uri.host.isNullOrBlank()
            if (scheme == "http") {
                val host = uri.host?.lowercase()?.trim('[', ']') ?: return false
                return host == "localhost" || host == "127.0.0.1" || host == "::1"
            }
            return false
        }

        fun originKey(uri: Uri?): String? {
            if (uri == null) return null
            val scheme = uri.scheme?.lowercase() ?: return null
            val host = uri.host?.lowercase() ?: return null
            if (scheme != "https" && scheme != "http") return null
            val port = uri.port
            val defaultPort = (scheme == "https" && port == 443) || (scheme == "http" && port == 80)
            return if (port == -1 || defaultPort) "$scheme://$host" else "$scheme://$host:$port"
        }

        fun osPermissionsFor(resources: Collection<String>): List<String> {
            val out = mutableListOf<String>()
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in resources) out += Manifest.permission.CAMERA
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in resources) out += Manifest.permission.RECORD_AUDIO
            return out
        }

        private fun promptCopy(resources: List<String>): Pair<Int, Int> {
            val cam = PermissionRequest.RESOURCE_VIDEO_CAPTURE in resources
            val mic = PermissionRequest.RESOURCE_AUDIO_CAPTURE in resources
            return when {
                cam && mic -> R.string.permission_camera_mic_title to R.string.permission_camera_mic_body
                cam -> R.string.permission_camera_title to R.string.permission_camera_body
                mic -> R.string.permission_mic_title to R.string.permission_mic_body
                else -> R.string.permission_drm_title to R.string.permission_drm_body
            }
        }
    }
}
