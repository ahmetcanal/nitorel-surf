package com.nitorel.surf

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.LocalDate
import java.util.UUID

/*
 * Captures that could not reach Nitorel (offline, timeout, server busy) wait here and are sent
 * again when the network comes back, after the next successful capture, and when Surf starts:
 * the same rules as the desktop app's offline queue. A permanent refusal drops the item; being
 * signed out keeps it until the user signs in.
 */
class CaptureQueue(context: Context, private val bridge: NitorelBridge) {

    private val file = AtomicFile(File(context.filesDir, "capture-queue.json"))
    private val main = Handler(Looper.getMainLooper())
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private var flushing = false
    private var listening = false

    /** Called with the number of items sent when a flush delivered something. */
    var onDelivered: ((Int) -> Unit)? = null

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            main.postDelayed({ flush() }, 1_500)
        }
    }

    fun start() {
        if (!listening) {
            runCatching { connectivity.registerDefaultNetworkCallback(networkCallback) }
            listening = true
        }
        flush()
    }

    fun stop() {
        if (listening) runCatching { connectivity.unregisterNetworkCallback(networkCallback) }
        listening = false
    }

    val size: Int get() = read().length()

    fun saveToMarks(url: String, note: String, done: (NitorelBridge.Result) -> Unit) =
        capture(JSONObject().put("kind", "marks").put("url", url).put("note", note), done)

    fun sendToDump(text: String, done: (NitorelBridge.Result) -> Unit) =
        capture(JSONObject().put("kind", "dump").put("text", text).put("op", "surf-android-${UUID.randomUUID()}"), done)

    fun sendToDay(text: String, done: (NitorelBridge.Result) -> Unit) =
        capture(
            JSONObject().put("kind", "day").put("text", text)
                .put("date", LocalDate.now().toString()).put("entry", UUID.randomUUID().toString()),
            done,
        )

    fun saveQuoteToMarks(url: String, title: String, quote: String, done: (NitorelBridge.Result) -> Unit) =
        capture(JSONObject().put("kind", "quote").put("url", url).put("title", title).put("quote", quote), done)

    private fun capture(item: JSONObject, done: (NitorelBridge.Result) -> Unit) {
        deliver(item) { result ->
            if (NitorelBridge.isTransient(result)) {
                enqueue(item)
                done(NitorelBridge.Result.Queued)
            } else {
                done(result)
                if (result == NitorelBridge.Result.Saved || result == NitorelBridge.Result.Duplicate) flush()
            }
        }
    }

    private fun deliver(item: JSONObject, done: (NitorelBridge.Result) -> Unit) {
        when (item.optString("kind")) {
            "marks" -> bridge.saveToMarks(item.optString("url"), item.optString("note"), done)
            "dump" -> bridge.sendToDump(item.optString("text"), item.optString("op"), done)
            "day" -> bridge.sendToDay(item.optString("text"), item.optString("date"), item.optString("entry"), done)
            "quote" -> bridge.saveQuoteToMarks(item.optString("url"), item.optString("title"), item.optString("quote"), done)
            else -> done(NitorelBridge.Result.Failed("unknown_kind"))
        }
    }

    /** Sends queued items one by one, oldest first; stops at the first one that still can't go. */
    fun flush() {
        if (flushing) return
        val items = read()
        if (items.length() == 0) return
        flushing = true
        step(items, 0)
    }

    private fun step(items: JSONArray, sent: Int) {
        val item = items.optJSONObject(0)
        if (item == null) {
            finish(items, sent)
            return
        }
        deliver(item) { result ->
            when {
                result == NitorelBridge.Result.SignedOut || NitorelBridge.isTransient(result) -> {
                    item.put("attempts", item.optInt("attempts") + 1)
                    if (item.optInt("attempts") >= MAX_ATTEMPTS) items.remove(0)
                    finish(items, sent)
                }
                else -> {
                    items.remove(0)
                    write(items)
                    step(items, if (result is NitorelBridge.Result.Failed) sent else sent + 1)
                }
            }
        }
    }

    private fun finish(items: JSONArray, sent: Int) {
        write(items)
        flushing = false
        if (sent > 0) onDelivered?.invoke(sent)
    }

    private fun enqueue(item: JSONObject) {
        val items = read()
        items.put(item.put("queuedAt", System.currentTimeMillis()).put("attempts", 0))
        while (items.length() > MAX_ITEMS) items.remove(0)
        write(items)
    }

    private fun read(): JSONArray = runCatching {
        JSONArray(String(file.readFully(), Charsets.UTF_8))
    }.getOrDefault(JSONArray())

    private fun write(items: JSONArray) {
        val out = file.startWrite()
        try {
            out.write(items.toString().toByteArray(Charsets.UTF_8))
            file.finishWrite(out)
        } catch (e: Exception) {
            file.failWrite(out)
        }
    }

    private companion object {
        const val MAX_ITEMS = 200
        const val MAX_ATTEMPTS = 10
    }
}
