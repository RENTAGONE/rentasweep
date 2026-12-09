package com.clipfloat

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.ByteArrayOutputStream
import java.io.InputStream

/** Reads a text file from a content Uri (file picker or share sheet) into the vault. */
object FileImport {

    /** Returns the saved clip, or null after showing an error toast. */
    fun importUri(ctx: Context, uri: Uri): Clip? {
        val name = displayName(ctx, uri)
        val limit = ClipStore.MAX_CHARS
        try {
            val stream = ctx.contentResolver.openInputStream(uri)
            if (stream == null) {
                ClipUtils.toast(ctx, "Cannot open $name")
                return null
            }
            val bytes = stream.use { readUpTo(it, limit + 1) }
            if (bytes.size > limit) {
                ClipUtils.toast(ctx, "$name is too large (max 1 MB)")
                return null
            }
            val head = minOf(bytes.size, 4096)
            for (i in 0 until head) {
                if (bytes[i].toInt() == 0) {
                    ClipUtils.toast(ctx, "$name is not a text file")
                    return null
                }
            }
            var text = String(bytes, Charsets.UTF_8)
            if (text.startsWith("\uFEFF")) text = text.substring(1)
            val clip = ClipUtils.save(ctx, name, text)
            if (clip != null) ClipUtils.toast(ctx, "Saved " + ClipUtils.displayLine(clip, 24))
            return clip
        } catch (e: Exception) {
            ClipUtils.toast(ctx, "Could not read $name")
            return null
        }
    }

    private fun displayName(ctx: Context, uri: Uri): String {
        try {
            val cursor = ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            if (cursor != null) {
                cursor.use { c ->
                    if (c.moveToFirst()) {
                        val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (idx >= 0) {
                            val n = c.getString(idx)
                            if (!n.isNullOrBlank()) return n
                        }
                    }
                }
            }
        } catch (e: Exception) {
            // fall through to the path segment
        }
        return uri.lastPathSegment ?: "file"
    }

    private fun readUpTo(input: InputStream, max: Int): ByteArray {
        val out = ByteArrayOutputStream(minOf(max, 65536))
        val buf = ByteArray(16384)
        var total = 0
        while (total < max) {
            val n = input.read(buf, 0, minOf(buf.size, max - total))
            if (n < 0) break
            out.write(buf, 0, n)
            total += n
        }
        return out.toByteArray()
    }
}
