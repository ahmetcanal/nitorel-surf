package com.nitorel.surf

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.Image
import android.media.ImageReader
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.provider.Settings
import android.util.Size
import android.view.HapticFeedbackConstants
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.TextView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updateLayoutParams
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import java.util.EnumMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Offline QR code scanner using Android Camera2 + ZXing core.
 * No Google Play Services, no telemetry, frames never leave memory.
 */
class QrScannerActivity : AppCompatActivity() {

    private lateinit var preview: TextureView
    private lateinit var torchButton: ImageButton
    private lateinit var hintText: TextView

    private var cameraThread: HandlerThread? = null
    private var cameraHandler: Handler? = null
    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var imageReader: ImageReader? = null
    private var previewRequestBuilder: CaptureRequest.Builder? = null

    private var cameraId: String? = null
    private var previewSize: Size = Size(1280, 720)
    private var analysisSize: Size = Size(640, 480)
    private var sensorOrientation = 90
    private var hasFlash = false
    private var torchOn = false
    private var frameCounter = 0

    private val delivered = AtomicBoolean(false)
    private val decoding = AtomicBoolean(false)

    private val reader = MultiFormatReader().apply {
        val hints = EnumMap<DecodeHintType, Any>(DecodeHintType::class.java)
        hints[DecodeHintType.POSSIBLE_FORMATS] = listOf(BarcodeFormat.QR_CODE)
        hints[DecodeHintType.TRY_HARDER] = true
        setHints(hints)
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            tryOpenCamera()
        } else {
            showPermissionDenied()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContentView(R.layout.activity_qr_scanner)

        preview = findViewById(R.id.qr_preview)
        torchButton = findViewById(R.id.qr_torch)
        hintText = findViewById(R.id.qr_hint)

        val root = findViewById<FrameLayout>(R.id.qr_root)
        val overlayPlaceholder = findViewById<View>(R.id.qr_overlay)
        val idx = root.indexOfChild(overlayPlaceholder)
        root.removeViewAt(idx)
        root.addView(
            ViewfinderView(this),
            idx,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )

        val topBar = findViewById<View>(R.id.qr_top_bar)
        val bottomBar = findViewById<View>(R.id.qr_bottom_bar)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            topBar.updateLayoutParams<ViewGroup.MarginLayoutParams> { topMargin = bars.top }
            bottomBar.updateLayoutParams<ViewGroup.MarginLayoutParams> { bottomMargin = bars.bottom }
            insets
        }

        findViewById<ImageButton>(R.id.qr_close).setOnClickListener { finish() }
        torchButton.setOnClickListener { toggleTorch() }

        preview.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
                configureTransform(width, height)
                tryOpenCamera()
            }

            override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
                configureTransform(width, height)
            }

            override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean = true
            override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = Unit
        }
    }

    override fun onResume() {
        super.onResume()
        startThread()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            if (preview.isAvailable) {
                tryOpenCamera()
            }
        } else if (!isFinishing) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onPause() {
        closeCamera()
        stopThread()
        super.onPause()
    }

    private fun startThread() {
        if (cameraThread != null) return
        cameraThread = HandlerThread("qr-scanner").also {
            it.start()
            cameraHandler = Handler(it.looper)
        }
    }

    private fun stopThread() {
        cameraThread?.quitSafely()
        runCatching { cameraThread?.join(500) }
        cameraThread = null
        cameraHandler = null
    }

    @SuppressLint("MissingPermission")
    private fun tryOpenCamera() {
        if (delivered.get() || cameraDevice != null || !preview.isAvailable) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val manager = getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val chosen = chooseCamera(manager)
        if (chosen == null) {
            hintText.setText(R.string.qr_no_camera)
            return
        }
        cameraId = chosen
        val chars = manager.getCameraCharacteristics(chosen)
        sensorOrientation = chars.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
        hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        torchButton.visibility = if (hasFlash) View.VISIBLE else View.GONE
        torchOn = false
        torchButton.alpha = 0.7f

        val map = chars.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
        if (map != null) {
            val previewChoices = map.getOutputSizes(SurfaceTexture::class.java).orEmpty()
            previewSize = pickBestSize(previewChoices, 1280, 720, 1920)
            val yuvChoices = map.getOutputSizes(ImageFormat.YUV_420_888).orEmpty()
            analysisSize = pickBestSize(yuvChoices, 960, 720, 1280)
        }
        configureTransform(preview.width, preview.height)

        imageReader = ImageReader.newInstance(
            analysisSize.width,
            analysisSize.height,
            ImageFormat.YUV_420_888,
            2,
        ).apply {
            setOnImageAvailableListener({ ir -> processLatestImage(ir) }, cameraHandler)
        }

        try {
            manager.openCamera(
                chosen,
                object : CameraDevice.StateCallback() {
                    override fun onOpened(camera: CameraDevice) {
                        if (isFinishing || isDestroyed) {
                            camera.close()
                            return
                        }
                        cameraDevice = camera
                        createSession(camera)
                    }

                    override fun onDisconnected(camera: CameraDevice) {
                        camera.close()
                        if (cameraDevice === camera) cameraDevice = null
                    }

                    override fun onError(camera: CameraDevice, error: Int) {
                        camera.close()
                        if (cameraDevice === camera) cameraDevice = null
                        runOnUiThread {
                            if (!isFinishing) hintText.setText(R.string.qr_no_camera)
                        }
                    }
                },
                cameraHandler,
            )
        } catch (_: Exception) {
            hintText.setText(R.string.qr_no_camera)
        }
    }

    private fun chooseCamera(manager: CameraManager): String? {
        return try {
            val ids = manager.cameraIdList
            ids.firstOrNull { id ->
                manager.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
            } ?: ids.firstOrNull()
        } catch (_: Exception) {
            null
        }
    }

    private fun pickBestSize(sizes: Array<out Size>, targetW: Int, targetH: Int, maxDim: Int): Size {
        if (sizes.isEmpty()) return Size(targetW, targetH)
        val capped = sizes.filter { max(it.width, it.height) <= maxDim }.ifEmpty { sizes.toList() }
        val targetArea = targetW.toLong() * targetH.toLong()
        return capped.minByOrNull { s ->
            abs(s.width.toLong() * s.height.toLong() - targetArea)
        } ?: Size(targetW, targetH)
    }

    private fun createSession(camera: CameraDevice) {
        val texture = preview.surfaceTexture ?: return
        val readerSurface = imageReader?.surface ?: return
        texture.setDefaultBufferSize(previewSize.width, previewSize.height)
        val previewSurface = Surface(texture)

        try {
            val request = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                addTarget(previewSurface)
                addTarget(readerSurface)
                set(
                    CaptureRequest.CONTROL_AF_MODE,
                    CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE,
                )
                set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
                set(
                    CaptureRequest.FLASH_MODE,
                    if (torchOn) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF,
                )
            }
            previewRequestBuilder = request

            @Suppress("DEPRECATION")
            camera.createCaptureSession(
                listOf(previewSurface, readerSurface),
                object : CameraCaptureSession.StateCallback() {
                    override fun onConfigured(session: CameraCaptureSession) {
                        if (cameraDevice !== camera) return
                        captureSession = session
                        runCatching {
                            session.setRepeatingRequest(request.build(), null, cameraHandler)
                        }
                    }

                    override fun onConfigureFailed(session: CameraCaptureSession) {
                        runOnUiThread {
                            if (!isFinishing) hintText.setText(R.string.qr_no_camera)
                        }
                    }
                },
                cameraHandler,
            )
        } catch (_: Exception) {
            runOnUiThread {
                if (!isFinishing) hintText.setText(R.string.qr_no_camera)
            }
        }
    }

    private fun toggleTorch() {
        if (!hasFlash) return
        val session = captureSession ?: return
        val request = previewRequestBuilder ?: return
        torchOn = !torchOn
        torchButton.alpha = if (torchOn) 1.0f else 0.7f
        runCatching {
            request.set(
                CaptureRequest.FLASH_MODE,
                if (torchOn) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF,
            )
            session.setRepeatingRequest(request.build(), null, cameraHandler)
        }
    }

    private fun closeCamera() {
        runCatching { captureSession?.close() }
        captureSession = null
        previewRequestBuilder = null
        runCatching { cameraDevice?.close() }
        cameraDevice = null
        runCatching { imageReader?.close() }
        imageReader = null
        torchOn = false
    }

    private fun configureTransform(viewWidth: Int, viewHeight: Int) {
        if (viewWidth <= 0 || viewHeight <= 0 || !preview.isAvailable) return
        val matrix = Matrix()
        val rotated = sensorOrientation == 90 || sensorOrientation == 270
        val bufW = if (rotated) previewSize.height.toFloat() else previewSize.width.toFloat()
        val bufH = if (rotated) previewSize.width.toFloat() else previewSize.height.toFloat()
        val viewAspect = viewWidth.toFloat() / viewHeight.toFloat()
        val bufAspect = bufW / bufH
        val scaleX: Float
        val scaleY: Float
        if (viewAspect > bufAspect) {
            scaleX = 1f
            scaleY = viewAspect / bufAspect
        } else {
            scaleX = bufAspect / viewAspect
            scaleY = 1f
        }
        matrix.setScale(scaleX, scaleY, viewWidth / 2f, viewHeight / 2f)
        preview.setTransform(matrix)
    }

    private fun processLatestImage(ir: ImageReader) {
        val image = try {
            ir.acquireLatestImage()
        } catch (_: Exception) {
            null
        } ?: return

        if (delivered.get() || !decoding.compareAndSet(false, true)) {
            image.close()
            return
        }
        try {
            val decoded = decodeQrFromYuv(image, invert = (frameCounter++ % 2 == 1))
            if (decoded != null && delivered.compareAndSet(false, true)) {
                val safe = decoded.trim().take(MAX_QR_LENGTH)
                runOnUiThread {
                    preview.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
                    setResult(RESULT_OK, Intent().putExtra(EXTRA_TEXT, safe))
                    finish()
                }
            }
        } catch (_: Exception) {
            // Skip malformed frame and continue scanning.
        } finally {
            image.close()
            decoding.set(false)
        }
    }

    private fun decodeQrFromYuv(image: Image, invert: Boolean): String? {
        val plane = image.planes[0]
        val width = image.width
        val height = image.height
        val rowStride = plane.rowStride
        val pixelStride = plane.pixelStride
        val buffer = plane.buffer
        buffer.rewind()

        val data = ByteArray(width * height)
        if (pixelStride == 1 && rowStride == width) {
            buffer.get(data, 0, min(data.size, buffer.remaining()))
        } else {
            val rowBytes = ByteArray(rowStride)
            var outOffset = 0
            for (y in 0 until height) {
                val remaining = buffer.remaining()
                if (remaining <= 0) break
                val toRead = min(rowStride, remaining)
                buffer.get(rowBytes, 0, toRead)
                for (x in 0 until width) {
                    val srcIdx = x * pixelStride
                    if (srcIdx < toRead) {
                        data[outOffset++] = rowBytes[srcIdx]
                    } else {
                        outOffset++
                    }
                }
            }
        }

        val side = (min(width, height) * 0.78f).toInt().coerceAtLeast(16)
        val left = (width - side) / 2
        val top = (height - side) / 2
        val baseSource = PlanarYUVLuminanceSource(
            data,
            width,
            height,
            left,
            top,
            side,
            side,
            false,
        )
        val source = if (invert) baseSource.invert() else baseSource
        return try {
            reader.decodeWithState(BinaryBitmap(HybridBinarizer(source))).text
        } catch (_: NotFoundException) {
            null
        } finally {
            reader.reset()
        }
    }

    private fun showPermissionDenied() {
        val canAskAgain = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.scan_qr)
            .setMessage(R.string.qr_permission_denied)
            .setNegativeButton(R.string.action_close) { _, _ -> finish() }
            .setPositiveButton(if (canAskAgain) R.string.try_again else R.string.qr_open_settings) { _, _ ->
                if (canAskAgain) {
                    permissionLauncher.launch(Manifest.permission.CAMERA)
                } else {
                    startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                            data = Uri.fromParts("package", packageName, null)
                        },
                    )
                    finish()
                }
            }
            .setOnCancelListener { finish() }
            .show()
    }

    /** Subtle dimmed mask with warm peach corner brackets matching Nitorel Surf. */
    private class ViewfinderView(context: Context) : View(context) {
        private val scrim = Paint().apply { color = Color.parseColor("#8C0F0D0A") }
        private val clear = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
        }
        private val bracket = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#E7BB87")
            style = Paint.Style.STROKE
            strokeWidth = 4f * resources.displayMetrics.density
            strokeCap = Paint.Cap.ROUND
        }
        private val rect = RectF()
        private val radius = 20f * resources.displayMetrics.density
        private val corner = 28f * resources.displayMetrics.density

        init {
            setLayerType(LAYER_TYPE_HARDWARE, null)
        }

        override fun onDraw(canvas: Canvas) {
            val w = width.toFloat()
            val h = height.toFloat()
            val side = min(w, h) * 0.66f
            val left = (w - side) / 2f
            val top = (h - side) / 2f - h * 0.04f
            rect.set(left, top, left + side, top + side)

            canvas.drawRect(0f, 0f, w, h, scrim)
            canvas.drawRoundRect(rect, radius, radius, clear)

            // Four corner brackets.
            val r = rect
            canvas.drawLine(r.left, r.top + corner, r.left, r.top, bracket)
            canvas.drawLine(r.left, r.top, r.left + corner, r.top, bracket)

            canvas.drawLine(r.right - corner, r.top, r.right, r.top, bracket)
            canvas.drawLine(r.right, r.top, r.right, r.top + corner, bracket)

            canvas.drawLine(r.left, r.bottom - corner, r.left, r.bottom, bracket)
            canvas.drawLine(r.left, r.bottom, r.left + corner, r.bottom, bracket)

            canvas.drawLine(r.right - corner, r.bottom, r.right, r.bottom, bracket)
            canvas.drawLine(r.right, r.bottom, r.right, r.bottom - corner, bracket)
        }
    }

    companion object {
        const val EXTRA_TEXT = "com.nitorel.surf.QR_TEXT"
        private const val MAX_QR_LENGTH = 4096
    }
}
