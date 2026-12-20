package com.nitorel.surf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.drawable.Drawable
import androidx.core.content.ContextCompat

/** Desktop Surf's paper: a 14dp dot grid on the paper colour. */
class DotGrid(context: Context) : Drawable() {
    private val paper = ContextCompat.getColor(context, R.color.surf_paper)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        val density = context.resources.displayMetrics.density
        val step = (14 * density).toInt().coerceAtLeast(1)
        val tile = Bitmap.createBitmap(step, step, Bitmap.Config.ARGB_8888)
        Canvas(tile).drawCircle(
            step / 2f, step / 2f, 1.1f * density,
            Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ContextCompat.getColor(context, R.color.surf_dot) },
        )
        shader = BitmapShader(tile, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
    }

    override fun draw(canvas: Canvas) {
        canvas.drawColor(paper)
        canvas.drawRect(bounds, paint)
    }

    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(colorFilter: ColorFilter?) { paint.colorFilter = colorFilter }
    @Deprecated("Deprecated in Drawable")
    override fun getOpacity() = PixelFormat.OPAQUE
}
