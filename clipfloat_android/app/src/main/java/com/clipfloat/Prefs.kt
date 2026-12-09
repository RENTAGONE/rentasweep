package com.clipfloat

import android.content.Context
import android.content.SharedPreferences

/** All user settings in one place. Everything is stored locally in SharedPreferences. */
object Prefs {

    private const val NAME = "clipfloat_prefs"

    const val MIN_KB = 2
    const val MAX_KB = 64
    val PRESET_KB = intArrayOf(6, 10, 16, 32, 48)
    val PRESET_LABEL = arrayOf("1.5k tok (6KB)", "2.5k tok (10KB)", "4k tok (16KB)", "8k tok (32KB)", "12k tok (48KB)")
    val BURST_MS = intArrayOf(1500, 3000, 5000)
    val BURST_LABEL = arrayOf("1.5s", "3s", "5s")

    private fun sp(ctx: Context): SharedPreferences =
        ctx.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    fun chunkKb(ctx: Context): Int = sp(ctx).getInt("chunk_kb", 10).coerceIn(MIN_KB, MAX_KB)
    fun setChunkKb(ctx: Context, kb: Int) {
        sp(ctx).edit().putInt("chunk_kb", kb.coerceIn(MIN_KB, MAX_KB)).apply()
    }

    fun ghostOpacity(ctx: Context): Int = sp(ctx).getInt("ghost_opacity", 60).coerceIn(35, 100)
    fun setGhostOpacity(ctx: Context, pct: Int) {
        sp(ctx).edit().putInt("ghost_opacity", pct.coerceIn(35, 100)).apply()
    }

    fun autoSend(ctx: Context): Boolean = sp(ctx).getBoolean("auto_send", false)
    fun setAutoSend(ctx: Context, on: Boolean) {
        sp(ctx).edit().putBoolean("auto_send", on).apply()
    }

    /** Wrap is ON by default. It only has an effect when a clip has more than one part. */
    fun wrapOff(ctx: Context): Boolean = sp(ctx).getBoolean("wrap_off", false)
    fun setWrapOff(ctx: Context, off: Boolean) {
        sp(ctx).edit().putBoolean("wrap_off", off).apply()
    }

    fun burstMs(ctx: Context): Int {
        val v = sp(ctx).getInt("burst_ms", 3000)
        return if (BURST_MS.contains(v)) v else 3000
    }
    fun setBurstMs(ctx: Context, ms: Int) {
        sp(ctx).edit().putInt("burst_ms", ms).apply()
    }
    fun burstLabel(ctx: Context): String {
        val i = BURST_MS.indexOf(burstMs(ctx))
        return BURST_LABEL[if (i < 0) 1 else i]
    }
    /** Cycles 1.5s, 3s, 5s and returns the new value in ms. */
    fun cycleBurst(ctx: Context): Int {
        val i = BURST_MS.indexOf(burstMs(ctx))
        val next = BURST_MS[(i + 1) % BURST_MS.size]
        setBurstMs(ctx, next)
        return next
    }

    fun appendText(ctx: Context): String = sp(ctx).getString("append_text", "") ?: ""
    fun setAppendText(ctx: Context, s: String) {
        sp(ctx).edit().putString("append_text", s).apply()
    }

    fun pillRight(ctx: Context): Boolean = sp(ctx).getBoolean("pill_right", true)
    fun pillY(ctx: Context): Int = sp(ctx).getInt("pill_y", -1)
    fun setPill(ctx: Context, right: Boolean, y: Int) {
        sp(ctx).edit().putBoolean("pill_right", right).putInt("pill_y", y).apply()
    }
}
