package com.clipfloat

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import java.util.Locale

/** Matte Carbon palette. Flat colors only, no gradients. */
object Colors {
    val BASE: Int = Color.parseColor("#09090B")
    val SURFACE: Int = Color.parseColor("#121216")
    val ELEVATED: Int = Color.parseColor("#1A1A20")
    val BORDER: Int = Color.parseColor("#26262B")
    val EMERALD: Int = Color.parseColor("#10B981")
    val AMBER: Int = Color.parseColor("#F59E0B")
    val TEXT: Int = Color.parseColor("#F4F4F5")
    val MUTED: Int = Color.parseColor("#8E8E98")
    val PREVIEW: Int = Color.parseColor("#C9C9D1")
}

/** Small helpers so every screen is built in code with zero XML layouts and zero libraries. */
class Ui(ctx: Context) {

    companion object {
        const val MATCH = -1
        const val WRAP = -2
    }

    private val density: Float = ctx.resources.displayMetrics.density
    private val context: Context = ctx

    fun dp(v: Int): Int = (v * density + 0.5f).toInt()

    fun rect(fill: Int, radiusDp: Int, strokeColor: Int = 0, strokeDp: Int = 0): GradientDrawable {
        val d = GradientDrawable()
        d.shape = GradientDrawable.RECTANGLE
        d.cornerRadius = dp(radiusDp).toFloat()
        d.setColor(fill)
        if (strokeDp > 0) d.setStroke(dp(strokeDp), strokeColor)
        return d
    }

    fun withRipple(content: Drawable, radiusDp: Int): Drawable {
        return RippleDrawable(
            ColorStateList.valueOf(0x22FFFFFF),
            content,
            rect(Color.WHITE, radiusDp)
        )
    }

    /** Text with monospace tabular numbers. */
    fun tv(s: String, sp: Float, color: Int, bold: Boolean = false, mono: Boolean = true): TextView {
        val t = TextView(context)
        t.text = s
        t.textSize = sp
        t.setTextColor(color)
        val style = if (bold) Typeface.BOLD else Typeface.NORMAL
        t.typeface = if (mono) Typeface.create(Typeface.MONOSPACE, style) else Typeface.create(Typeface.DEFAULT, style)
        t.fontFeatureSettings = "tnum"
        t.includeFontPadding = false
        return t
    }

    fun style(b: TextView, bg: Int, fg: Int, strokeColor: Int = 0, strokeDp: Int = 0, radiusDp: Int = 10) {
        b.background = withRipple(rect(bg, radiusDp, strokeColor, strokeDp), radiusDp)
        b.setTextColor(fg)
    }

    fun button(
        text: String,
        bg: Int,
        fg: Int,
        sp: Float,
        strokeColor: Int = 0,
        strokeDp: Int = 0,
        radiusDp: Int = 10,
        onClick: () -> Unit
    ): TextView {
        val b = tv(text, sp, fg, bold = true)
        b.gravity = Gravity.CENTER
        style(b, bg, fg, strokeColor, strokeDp, radiusDp)
        b.isClickable = true
        b.setOnClickListener { onClick() }
        return b
    }

    /** Elevated control with a 1dp border. */
    fun chip(text: String, onClick: () -> Unit): TextView {
        val c = button(text, Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 8, onClick)
        c.setPadding(dp(10), 0, dp(10), 0)
        return c
    }

    fun styleChip(c: TextView, selected: Boolean) {
        style(
            c,
            if (selected) Colors.EMERALD else Colors.ELEVATED,
            if (selected) Colors.BASE else Colors.TEXT,
            if (selected) Colors.EMERALD else Colors.BORDER,
            1,
            8
        )
    }

    fun input(hint: String, initial: String): EditText {
        val e = EditText(context)
        e.setText(initial)
        e.hint = hint
        e.setHintTextColor(Colors.MUTED)
        e.setTextColor(Colors.TEXT)
        e.textSize = 13f
        e.typeface = Typeface.MONOSPACE
        e.setSingleLine(true)
        e.imeOptions = EditorInfo.IME_ACTION_DONE
        e.background = rect(Colors.ELEVATED, 10, Colors.BORDER, 1)
        e.setPadding(dp(10), 0, dp(10), 0)
        e.includeFontPadding = false
        return e
    }

    fun slider(lo: Int, hi: Int, value: Int, onChange: (Int) -> Unit): SeekBar {
        val s = SeekBar(context)
        s.max = hi - lo
        s.progress = value - lo
        s.progressTintList = ColorStateList.valueOf(Colors.EMERALD)
        s.progressBackgroundTintList = ColorStateList.valueOf(Colors.BORDER)
        s.thumbTintList = ColorStateList.valueOf(Colors.EMERALD)
        s.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
                if (fromUser) onChange(progress + lo)
            }

            override fun onStartTrackingTouch(seekBar: SeekBar) {}

            override fun onStopTrackingTouch(seekBar: SeekBar) {}
        })
        return s
    }

    fun lp(
        w: Int,
        h: Int,
        weight: Float = 0f,
        left: Int = 0,
        top: Int = 0,
        right: Int = 0,
        bottom: Int = 0
    ): LinearLayout.LayoutParams {
        val p = LinearLayout.LayoutParams(w, h, weight)
        p.setMargins(dp(left), dp(top), dp(right), dp(bottom))
        return p
    }
}

/** Segmented chunk progress bar. Sent parts are emerald, the current part is white (amber while bursting). */
class SegmentBar(ctx: Context) : View(ctx) {

    private var total = 1
    private var current = 0
    private var amber = false
    private val paint = Paint()
    private val density: Float = ctx.resources.displayMetrics.density

    fun setState(total: Int, current: Int, amber: Boolean) {
        this.total = maxOf(1, total)
        this.current = current
        this.amber = amber
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val n = total
        val cur = current.coerceIn(0, n - 1)
        val gap = if (n <= 40) density * 2f else if (n <= 80) density else 0f
        val segW = (w - gap * (n - 1)) / n
        val currentColor = if (amber) Colors.AMBER else Colors.TEXT
        if (segW < 2f) {
            paint.color = Colors.BORDER
            canvas.drawRect(0f, 0f, w, h, paint)
            paint.color = Colors.EMERALD
            canvas.drawRect(0f, 0f, w * cur / n, h, paint)
            paint.color = currentColor
            val mx = w * cur / n
            canvas.drawRect(mx, 0f, minOf(w, mx + density * 3f), h, paint)
            return
        }
        for (i in 0 until n) {
            val left = i * (segW + gap)
            paint.color = when {
                i < cur -> Colors.EMERALD
                i == cur -> currentColor
                else -> Colors.BORDER
            }
            canvas.drawRect(left, 0f, left + segW, h, paint)
        }
    }
}

/** Overlay root view. Reports touches and the Back key so the service can release keyboard focus. */
class OverlayRoot(ctx: Context) : FrameLayout(ctx) {

    var onTouchDown: ((MotionEvent) -> Unit)? = null
    var onBack: (() -> Unit)? = null

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (ev.actionMasked == MotionEvent.ACTION_DOWN) onTouchDown?.invoke(ev)
        return super.dispatchTouchEvent(ev)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.action == KeyEvent.ACTION_UP) onBack?.invoke()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
}

/** Bar with an amber 5 second countdown and an UNDO button, shown after a clip is deleted. */
class UndoBar(ctx: Context, private val ui: Ui, private val onUndo: (Clip) -> Unit) : LinearLayout(ctx) {

    private val uiHandler = Handler(Looper.getMainLooper())
    private val label: TextView = ui.tv("", 12f, Colors.TEXT)
    private val count: TextView = ui.tv("", 12f, Colors.AMBER, bold = true)
    private var pending: Clip? = null
    private var deadline = 0L

    private val ticker = object : Runnable {
        override fun run() {
            val left = deadline - SystemClock.uptimeMillis()
            if (left <= 0L) {
                dismiss()
                return
            }
            count.text = String.format(Locale.US, "%.1fs", left / 1000.0)
            uiHandler.postDelayed(this, 100)
        }
    }

    init {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        background = ui.rect(Colors.ELEVATED, 10, Colors.BORDER, 1)
        setPadding(ui.dp(10), ui.dp(6), ui.dp(6), ui.dp(6))
        visibility = View.GONE
        label.maxLines = 1
        label.ellipsize = TextUtils.TruncateAt.END
        addView(label, ui.lp(0, Ui.WRAP, 1f))
        addView(count, ui.lp(Ui.WRAP, Ui.WRAP, right = 8))
        addView(
            ui.button("UNDO", Colors.EMERALD, Colors.BASE, 12f, radiusDp = 8) { undo() },
            ui.lp(ui.dp(60), ui.dp(30))
        )
    }

    fun show(c: Clip) {
        pending = c
        val t = if (c.title.length > 20) c.title.substring(0, 17) + "..." else c.title
        label.text = "Deleted " + t
        deadline = SystemClock.uptimeMillis() + 5000L
        visibility = View.VISIBLE
        uiHandler.removeCallbacks(ticker)
        uiHandler.post(ticker)
    }

    fun dismiss() {
        uiHandler.removeCallbacks(ticker)
        pending = null
        visibility = View.GONE
    }

    private fun undo() {
        val c = pending ?: return
        dismiss()
        onUndo(c)
    }

    override fun onDetachedFromWindow() {
        uiHandler.removeCallbacks(ticker)
        super.onDetachedFromWindow()
    }
}
