package com.nitorel.surf

import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.os.Build
import android.util.AttributeSet
import android.view.View
import android.view.ViewTreeObserver
import android.widget.LinearLayout
import androidx.appcompat.widget.AppCompatTextView

/**
 * Real frosted glass on Android 12+: the view draws a blurred copy of [source] under
 * its own translucent background, every frame the page changes. Older phones keep the plain
 * translucent tint. The view must be unscaled for the copy to line up; while it is scaled (the
 * toolbar shrinking into the pill) only the tint is drawn. Never give it a WebView: a second
 * draw of a web page makes WebView render only the part under the bar.
 */
class GlassBackdrop(private val view: View) {
    var source: View? = null
        set(value) {
            field = value
            view.invalidate()
        }
    private val node = if (Build.VERSION.SDK_INT >= 31) RenderNode("glass") else null
    private val mine = IntArray(2)
    private val theirs = IntArray(2)
    private val radius = 22f * view.resources.displayMetrics.density
    private val redraw = ViewTreeObserver.OnPreDrawListener {
        if (view.isShown && view.alpha > 0f) view.invalidate()
        true
    }

    fun attach() = view.viewTreeObserver.addOnPreDrawListener(redraw)

    fun detach() = view.viewTreeObserver.removeOnPreDrawListener(redraw)

    fun draw(canvas: Canvas) {
        val src = source ?: return
        if (Build.VERSION.SDK_INT < 31 || node == null || !canvas.isHardwareAccelerated) return
        if (view.scaleX != 1f || view.scaleY != 1f || !src.isShown || view.width == 0 || view.height == 0) return
        view.getLocationInWindow(mine)
        src.getLocationInWindow(theirs)
        node.setPosition(0, 0, view.width, view.height)
        val rec = node.beginRecording()
        rec.translate((theirs[0] - mine[0]).toFloat(), (theirs[1] - mine[1]).toFloat())
        src.draw(rec)
        node.endRecording()
        node.setRenderEffect(RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP))
        canvas.drawRenderNode(node)
    }
}

class GlassLayout @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : LinearLayout(context, attrs) {
    val glass = GlassBackdrop(this)

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        glass.attach()
    }

    override fun onDetachedFromWindow() {
        glass.detach()
        super.onDetachedFromWindow()
    }

    override fun draw(canvas: Canvas) {
        glass.draw(canvas)
        super.draw(canvas)
    }
}

class GlassText @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : AppCompatTextView(context, attrs) {
    val glass = GlassBackdrop(this)

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        glass.attach()
    }

    override fun onDetachedFromWindow() {
        glass.detach()
        super.onDetachedFromWindow()
    }

    override fun draw(canvas: Canvas) {
        glass.draw(canvas)
        super.draw(canvas)
    }
}
