package com.clipfloat

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.VibrationEffect
import android.os.Vibrator
import android.widget.Toast
import java.util.Locale

object ClipUtils {

    fun fmt(n: Int): String = String.format(Locale.US, "%,d", n)

    /** Estimated token text, for example ~4,855 tok. */
    fun tokStr(chars: Int): String = "~" + fmt(Chunker.tokens(chars)) + " tok"

    fun toast(ctx: Context, msg: String) {
        Toast.makeText(ctx.applicationContext, msg, Toast.LENGTH_SHORT).show()
    }

    /** A short 15 ms haptic tick. Silently ignored if the device cannot vibrate. */
    @Suppress("DEPRECATION")
    fun tick(ctx: Context) {
        try {
            val v = ctx.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            v.vibrate(VibrationEffect.createOneShot(15, VibrationEffect.DEFAULT_AMPLITUDE))
        } catch (e: Exception) {
            // no vibrator available
        }
    }

    fun titleFrom(text: String): String {
        var first = ""
        for (line in text.lineSequence()) {
            val t = line.trim()
            if (t.isNotEmpty()) {
                first = t
                break
            }
        }
        if (first.isEmpty()) return "Clip"
        if (first.length <= 32) return first
        var cut = 32
        if (Character.isHighSurrogate(first[cut - 1])) cut--
        return first.substring(0, cut).trimEnd() + "..."
    }

    /** Example: Code.gs (19,420 chars, ~4,855 tok) */
    fun displayLine(c: Clip, maxTitle: Int): String {
        val t = if (c.title.length > maxTitle) c.title.substring(0, maxTitle - 3) + "..." else c.title
        return t + " (" + fmt(c.length) + " chars, " + tokStr(c.length) + ")"
    }

    /** Example: 19,420 chars | ~4,855 tok | 3 parts */
    fun statLine(c: Clip, parts: Int): String {
        return fmt(c.length) + " chars | " + tokStr(c.length) + " | " + parts + (if (parts == 1) " part" else " parts")
    }

    fun copyToClipboard(ctx: Context, text: String): Boolean {
        return try {
            val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("ClipFloat", text))
            true
        } catch (e: Exception) {
            false
        }
    }

    /** Only works while ClipFloat has window focus (Android 10+ rule). */
    fun readClipboardText(ctx: Context): String? {
        return try {
            val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            if (!cm.hasPrimaryClip()) return null
            val clip = cm.primaryClip ?: return null
            if (clip.itemCount == 0) return null
            clip.getItemAt(0).coerceToText(ctx)?.toString()
        } catch (e: Exception) {
            null
        }
    }

    /** Validates and saves. Returns the saved clip, or null after showing an error toast. */
    fun save(ctx: Context, title: String?, text: String): Clip? {
        if (text.isBlank()) {
            toast(ctx, "Nothing to save")
            return null
        }
        if (text.length > ClipStore.MAX_CHARS) {
            toast(ctx, "Too large (max 1 MB)")
            return null
        }
        val name = if (title.isNullOrBlank()) titleFrom(text) else title
        val clip = ClipStore.add(ctx, name, text)
        if (clip == null) toast(ctx, "Could not save")
        return clip
    }
}
