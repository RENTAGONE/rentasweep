package com.clipfloat

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Local vault. Everything lives in files/clips.json inside the app's private storage.
 * Lists are replaced, never mutated in place, so readers always see a consistent snapshot.
 */
object ClipStore {

    const val MAX_CHARS = 1_048_576
    private const val FILE_NAME = "clips.json"

    private val lock = Any()
    private val main = Handler(Looper.getMainLooper())
    private val listeners = CopyOnWriteArrayList<() -> Unit>()
    private var cache: List<Clip>? = null

    fun addListener(listener: () -> Unit) {
        listeners.addIfAbsent(listener)
    }

    fun removeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    /** Pinned clips first, then newest first. */
    fun all(ctx: Context): List<Clip> = synchronized(lock) { load(ctx).sortedByDescending { it.pinned } }

    fun get(ctx: Context, id: String): Clip? = synchronized(lock) {
        load(ctx).firstOrNull { it.id == id }
    }

    fun add(ctx: Context, title: String, text: String): Clip? {
        val clip = Clip(UUID.randomUUID().toString(), title, text, System.currentTimeMillis())
        synchronized(lock) {
            val current = load(ctx)
            val next = ArrayList<Clip>(current.size + 1)
            next.add(clip)
            next.addAll(current)
            try {
                persist(ctx, next)
            } catch (e: Exception) {
                return null
            }
            cache = next
        }
        notifyChanged()
        return clip
    }

    fun delete(ctx: Context, id: String) {
        synchronized(lock) {
            val current = load(ctx)
            val next = current.filter { it.id != id }
            if (next.size == current.size) return
            try {
                persist(ctx, next)
            } catch (e: Exception) {
                return
            }
            cache = next
        }
        notifyChanged()
    }

    fun setPinned(ctx: Context, id: String, pinned: Boolean) {
        synchronized(lock) {
            val current = load(ctx)
            val next = current.map { if (it.id == id) it.copy(pinned = pinned) else it }
            try {
                persist(ctx, next)
            } catch (e: Exception) {
                return
            }
            cache = next
        }
        notifyChanged()
    }

    /** Puts a deleted clip back (undo), keeping the newest first order by creation time. */
    fun restore(ctx: Context, clip: Clip) {
        synchronized(lock) {
            val current = load(ctx)
            if (current.any { it.id == clip.id }) return
            val next = ArrayList<Clip>(current.size + 1)
            var inserted = false
            for (c in current) {
                if (!inserted && c.created < clip.created) {
                    next.add(clip)
                    inserted = true
                }
                next.add(c)
            }
            if (!inserted) next.add(clip)
            try {
                persist(ctx, next)
            } catch (e: Exception) {
                return
            }
            cache = next
        }
        notifyChanged()
    }

    private fun notifyChanged() {
        main.post {
            for (l in listeners) l()
        }
    }

    private fun load(ctx: Context): List<Clip> {
        cache?.let { return it }
        val list = ArrayList<Clip>()
        val file = File(ctx.applicationContext.filesDir, FILE_NAME)
        if (file.exists()) {
            try {
                val arr = JSONArray(file.readText(Charsets.UTF_8))
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Clip(
                            o.getString("id"),
                            o.optString("title", "Clip"),
                            o.getString("text"),
                            o.optLong("created", 0L),
                            o.optBoolean("pinned", false)
                        )
                    )
                }
            } catch (e: Exception) {
                // Keep the unreadable file for recovery and start with an empty vault.
                file.renameTo(File(file.parentFile, "$FILE_NAME.bad"))
                list.clear()
            }
        }
        cache = list
        return list
    }

    private fun persist(ctx: Context, list: List<Clip>) {
        val arr = JSONArray()
        for (c in list) {
            val o = JSONObject()
            o.put("id", c.id)
            o.put("title", c.title)
            o.put("text", c.text)
            o.put("created", c.created)
            o.put("pinned", c.pinned)
            arr.put(o)
        }
        val dir = ctx.applicationContext.filesDir
        val tmp = File(dir, "$FILE_NAME.tmp")
        tmp.writeText(arr.toString(), Charsets.UTF_8)
        val dst = File(dir, FILE_NAME)
        if (!tmp.renameTo(dst)) {
            dst.delete()
            if (!tmp.renameTo(dst)) throw java.io.IOException("Could not write $FILE_NAME")
        }
    }
}
