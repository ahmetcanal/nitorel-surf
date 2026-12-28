package com.nitorel.surf

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

/** Home-screen 4x1 quick search, QR scan, and Dump capture bar for Nitorel Surf. */
class SurfWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (widgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_surf_search)
            views.setOnClickPendingIntent(R.id.widget_search_bar, actionIntent(context, 101, MainActivity.ACTION_NEW_TAB))
            views.setOnClickPendingIntent(R.id.widget_qr_btn, actionIntent(context, 102, MainActivity.ACTION_SCAN_QR))
            views.setOnClickPendingIntent(R.id.widget_dump_btn, actionIntent(context, 103, MainActivity.ACTION_DUMP_NOTE))
            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }

    private fun actionIntent(context: Context, reqCode: Int, action: String): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            this.action = action
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
