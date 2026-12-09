package com.clipfloat

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.view.ContextThemeWrapper
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.animation.PathInterpolator
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import java.util.Locale
import kotlin.math.abs

/**
 * Foreground service that owns the floating overlay. One overlay window, three modes:
 *  PILL  : 44dp edge ghost pill showing k/N. Tap sends the current part. Double tap or long press opens the HUD.
 *  HUD   : slim 64dp bar docked at the top with the stepper, progress, INJECT or COPY, AUTO, TURN and X.
 *  VAULT : compact sheet (55% of the screen) with search, clips, pins, chunk controls and imports.
 * TURN cycles PILL, HUD, VAULT. X returns to the pill. Mode changes use a 180ms cubic-bezier transition.
 */
class OverlayService : Service() {

    private enum class Mode { PILL, HUD, VAULT }

    companion object {
        const val ACTION_STOP = "com.clipfloat.action.STOP"
        private const val CHANNEL_ID = "clipfloat_bubble"
        private const val NOTIF_ID = 1001
        private const val INPUT_IDLE_MS = 15000L

        @Volatile
        var running = false
    }

    private lateinit var wm: WindowManager
    private lateinit var themed: Context
    private lateinit var ui: Ui
    private lateinit var imm: InputMethodManager
    private lateinit var root: OverlayRoot
    private lateinit var lp: WindowManager.LayoutParams
    private val handler = Handler(Looper.getMainLooper())
    private val ease = PathInterpolator(0.4f, 0f, 0.2f, 1f)
    private val slop: Int by lazy { ViewConfiguration.get(themed).scaledTouchSlop }

    private var rootAttached = false
    private var mode = Mode.PILL
    private var content: View? = null
    private var transitioning = false
    private var windowFocusable = false
    private var pillRight = true
    private var pillY = 0
    private var dragging = false
    private var pStartX = 0
    private var pStartY = 0
    private var pDownX = 0f
    private var pDownY = 0f

    // Pill
    private var pillText: TextView? = null

    // HUD
    private var hudCounter: TextView? = null
    private var hudBar: SegmentBar? = null
    private var hudPrimary: TextView? = null
    private var hudAuto: TextView? = null

    // Vault
    private val inputs = ArrayList<EditText>()
    private val presetChips = ArrayList<TextView>()
    private var vInfo: TextView? = null
    private var vStrip: LinearLayout? = null
    private var vList: LinearLayout? = null
    private var vSizeLabel: TextView? = null
    private var vSlider: SeekBar? = null
    private var vWrap: TextView? = null
    private var vAutoSend: TextView? = null
    private var vBurst: TextView? = null
    private var vStop: TextView? = null
    private var vUndo: UndoBar? = null
    private var query = ""

    // Model
    private var selectedId: String? = null
    private var knownIds: Set<String> = emptySet()
    private var lastKb = 0
    private val progress = HashMap<String, Int>()

    // Burst
    private var bursting = false
    private var burstDeadline = 0L

    private val onClipsChanged: () -> Unit = {
        syncSelection()
        refreshUi()
    }

    private val releaseRunnable = Runnable { releaseInputFocus() }

    private val idleRunnable = Runnable {
        val c = content
        if (c != null && mode == Mode.PILL) {
            c.animate().alpha(Prefs.ghostOpacity(this) / 100f).setDuration(180).setInterpolator(ease).start()
        }
    }

    private val burstTick = object : Runnable {
        override fun run() {
            if (!bursting) return
            val left = burstDeadline - SystemClock.uptimeMillis()
            if (left <= 0L) {
                burstStep()
            } else {
                showCountdown(left)
                handler.postDelayed(this, 100)
            }
        }
    }

    // ---------------------------------------------------------------- lifecycle

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        imm = getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager
        themed = ContextThemeWrapper(this, android.R.style.Theme_DeviceDefault)
        ui = Ui(themed)

        try {
            ensureChannel()
            startForegroundCompat()
        } catch (e: Exception) {
            ClipUtils.toast(this, "Could not start the foreground service")
            stopSelf()
            return
        }

        if (!Settings.canDrawOverlays(this)) {
            ClipUtils.toast(this, "Grant the overlay permission first")
            stopSelf()
            return
        }

        ClipStore.addListener(onClipsChanged)
        syncSelection()
        lastKb = Prefs.chunkKb(this)

        val (_, sh) = screenSize()
        pillRight = Prefs.pillRight(this)
        pillY = if (Prefs.pillY(this) >= 0) Prefs.pillY(this) else sh / 3

        root = OverlayRoot(themed)
        root.onTouchDown = { ev -> onRootTouch(ev) }
        root.onBack = { releaseInputFocus() }
        lp = WindowManager.LayoutParams(
            Ui.WRAP, ui.dp(44),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = Gravity.TOP or Gravity.START
        lp.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING

        try {
            swapTo(Mode.PILL, false)
            wm.addView(root, lp)
            rootAttached = true
        } catch (e: Exception) {
            ClipUtils.toast(this, "Could not show the overlay")
            stopSelf()
            return
        }
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        return START_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (rootAttached) applyWindow(mode)
    }

    override fun onDestroy() {
        running = false
        bursting = false
        handler.removeCallbacksAndMessages(null)
        ClipStore.removeListener(onClipsChanged)
        if (rootAttached) {
            try {
                wm.removeView(root)
            } catch (e: Exception) {
                // already removed
            }
            rootAttached = false
        }
        super.onDestroy()
    }

    // ---------------------------------------------------------------- notification

    private fun ensureChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        val ch = NotificationChannel(CHANNEL_ID, "Floating overlay", NotificationManager.IMPORTANCE_MIN)
        ch.description = "Keeps the ClipFloat overlay alive"
        ch.setShowBadge(false)
        ch.setSound(null, null)
        ch.enableVibration(false)
        nm.createNotificationChannel(ch)
    }

    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, OverlayService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopAction = Notification.Action.Builder(
            Icon.createWithResource(this, R.drawable.ic_notification), "STOP", stop
        ).build()
        return Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("ClipFloat is running")
            .setContentText("Tap the pill to send the next part")
            .setContentIntent(open)
            .setOngoing(true)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .addAction(stopAction)
            .build()
    }

    private fun startForegroundCompat() {
        val n = buildNotification()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIF_ID, n)
        }
    }

    // ---------------------------------------------------------------- window and modes

    private fun screenSize(): Pair<Int, Int> {
        val m = themed.resources.displayMetrics
        return Pair(m.widthPixels, m.heightPixels)
    }

    private fun topInset(): Int {
        val id = resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (id > 0) resources.getDimensionPixelSize(id) else ui.dp(24)
    }

    private fun updateRoot() {
        if (!rootAttached) return
        try {
            wm.updateViewLayout(root, lp)
        } catch (e: Exception) {
            // window is going away
        }
    }

    private fun applyWindow(m: Mode) {
        val (sw, sh) = screenSize()
        val top = topInset()
        when (m) {
            Mode.PILL -> {
                lp.width = Ui.WRAP
                lp.height = ui.dp(44)
                lp.gravity = Gravity.TOP or (if (pillRight) Gravity.END else Gravity.START)
                lp.x = ui.dp(2)
                lp.y = pillY.coerceIn(top, maxOf(top, sh - ui.dp(44) - ui.dp(24)))
            }
            Mode.HUD -> {
                lp.width = sw - ui.dp(16)
                lp.height = ui.dp(64)
                lp.gravity = Gravity.TOP or Gravity.START
                lp.x = ui.dp(8)
                lp.y = top + ui.dp(4)
            }
            Mode.VAULT -> {
                lp.width = sw - ui.dp(16)
                lp.height = (sh * 0.55f).toInt()
                lp.gravity = Gravity.TOP or Gravity.START
                lp.x = ui.dp(8)
                lp.y = top + ui.dp(4)
            }
        }
        updateRoot()
    }

    private fun setMode(m: Mode) {
        if (transitioning) return
        if (m == mode && content != null) return
        releaseInputFocus()
        val old = content
        if (old == null || !rootAttached) {
            swapTo(m, false)
            return
        }
        transitioning = true
        handler.removeCallbacks(idleRunnable)
        old.animate().cancel()
        old.animate().alpha(0f).setDuration(90).setInterpolator(ease).withEndAction { swapTo(m, true) }.start()
    }

    private fun turn() {
        when (mode) {
            Mode.PILL -> setMode(Mode.HUD)
            Mode.HUD -> setMode(Mode.VAULT)
            Mode.VAULT -> setMode(Mode.PILL)
        }
    }

    private fun swapTo(m: Mode, animate: Boolean) {
        mode = m
        transitioning = false
        pillText = null
        hudCounter = null
        hudBar = null
        hudPrimary = null
        hudAuto = null
        vInfo = null
        vStrip = null
        vList = null
        vSizeLabel = null
        vSlider = null
        vWrap = null
        vAutoSend = null
        vBurst = null
        vStop = null
        vUndo = null
        inputs.clear()
        presetChips.clear()
        root.removeAllViews()

        val v: View = when (m) {
            Mode.PILL -> buildPill()
            Mode.HUD -> buildHud()
            Mode.VAULT -> buildVault()
        }
        content = v
        val w = if (m == Mode.PILL) Ui.WRAP else Ui.MATCH
        val h = if (m == Mode.PILL) ui.dp(44) else Ui.MATCH
        root.addView(v, FrameLayout.LayoutParams(w, h))
        applyWindow(m)
        refreshUi()

        if (animate) {
            v.alpha = 0f
            v.scaleX = 0.97f
            v.scaleY = 0.97f
            v.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(90).setInterpolator(ease)
                .withEndAction { if (mode == Mode.PILL) armIdle() }.start()
        } else if (m == Mode.PILL) {
            armIdle()
        }
    }

    // ---------------------------------------------------------------- state 1: edge ghost pill

    private fun armIdle() {
        handler.removeCallbacks(idleRunnable)
        handler.postDelayed(idleRunnable, 1500)
    }

    private fun buildPill(): View {
        val t = ui.tv("0/0", 12f, Colors.TEXT, bold = true)
        t.gravity = Gravity.CENTER
        t.minWidth = ui.dp(44)
        t.setPadding(ui.dp(8), 0, ui.dp(8), 0)
        t.background = ui.rect(Colors.ELEVATED, 22, Colors.EMERALD, 1)
        pillText = t

        val gd = GestureDetector(themed, object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                if (bursting) stopBurst("AUTO-FIRE stopped") else dispatchCurrent(false)
                armIdle()
                return true
            }

            override fun onDoubleTap(e: MotionEvent): Boolean {
                setMode(Mode.HUD)
                return true
            }

            override fun onLongPress(e: MotionEvent) {
                setMode(Mode.HUD)
            }
        })
        t.setOnTouchListener { v, e -> onPillTouch(v, e, gd) }
        return t
    }

    private fun onPillTouch(v: View, e: MotionEvent, gd: GestureDetector): Boolean {
        gd.onTouchEvent(e)
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                handler.removeCallbacks(idleRunnable)
                v.animate().cancel()
                v.alpha = 1f
                val (sw, _) = screenSize()
                val w = if (v.width > 0) v.width else ui.dp(44)
                pStartX = if (pillRight) sw - w - lp.x else lp.x
                pStartY = lp.y
                pDownX = e.rawX
                pDownY = e.rawY
                dragging = false
            }
            MotionEvent.ACTION_MOVE -> {
                val dx = e.rawX - pDownX
                val dy = e.rawY - pDownY
                if (!dragging && (abs(dx) > slop || abs(dy) > slop)) {
                    dragging = true
                    lp.gravity = Gravity.TOP or Gravity.START
                }
                if (dragging) {
                    val (sw, sh) = screenSize()
                    val w = if (v.width > 0) v.width else ui.dp(44)
                    val top = topInset()
                    lp.x = (pStartX + dx.toInt()).coerceIn(0, maxOf(0, sw - w))
                    lp.y = (pStartY + dy.toInt()).coerceIn(top, maxOf(top, sh - ui.dp(44) - ui.dp(8)))
                    updateRoot()
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (dragging) {
                    dragging = false
                    snapPill(v)
                } else {
                    armIdle()
                }
            }
        }
        return true
    }

    /** Magnetically snaps the pill to the nearest screen edge. */
    private fun snapPill(v: View) {
        val (sw, _) = screenSize()
        val w = if (v.width > 0) v.width else ui.dp(44)
        val margin = ui.dp(2)
        val fromX = lp.x
        val toRight = fromX + w / 2 > sw / 2
        val toX = if (toRight) sw - w - margin else margin
        val anim = ValueAnimator.ofInt(fromX, toX)
        anim.duration = 180
        anim.interpolator = ease
        anim.addUpdateListener { a ->
            lp.x = a.animatedValue as Int
            updateRoot()
        }
        anim.addListener(object : AnimatorListenerAdapter() {
            override fun onAnimationEnd(animation: Animator) {
                if (mode != Mode.PILL) return
                pillRight = toRight
                pillY = lp.y
                lp.gravity = Gravity.TOP or (if (toRight) Gravity.END else Gravity.START)
                lp.x = margin
                updateRoot()
                Prefs.setPill(this@OverlayService, pillRight, pillY)
                armIdle()
            }
        })
        anim.start()
    }

    // ---------------------------------------------------------------- state 2: slim top HUD

    private fun buildHud(): View {
        val box = LinearLayout(themed)
        box.orientation = LinearLayout.VERTICAL
        box.background = ui.rect(Colors.SURFACE, 14, Colors.BORDER, 1)
        box.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), ui.dp(6))

        val row = LinearLayout(themed)
        row.orientation = LinearLayout.HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL

        row.addView(
            ui.button("<", Colors.ELEVATED, Colors.TEXT, 14f, Colors.BORDER, 1, 8) { step(-1) },
            ui.lp(ui.dp(30), ui.dp(34))
        )
        val counter = ui.tv("0/0", 13f, Colors.TEXT, bold = true)
        counter.gravity = Gravity.CENTER
        counter.minWidth = ui.dp(46)
        hudCounter = counter
        row.addView(counter, ui.lp(Ui.WRAP, Ui.WRAP))
        row.addView(
            ui.button(">", Colors.ELEVATED, Colors.TEXT, 14f, Colors.BORDER, 1, 8) { step(1) },
            ui.lp(ui.dp(30), ui.dp(34))
        )

        val primary = ui.button("COPY", Colors.EMERALD, Colors.BASE, 12f, radiusDp = 8) {
            if (!bursting) dispatchCurrent(false)
        }
        primary.setOnLongClickListener {
            val on = !Prefs.autoSend(this)
            Prefs.setAutoSend(this, on)
            ClipUtils.toast(this, if (on) "AUTO-SEND: ON" else "AUTO-SEND: OFF")
            true
        }
        hudPrimary = primary
        row.addView(primary, ui.lp(0, ui.dp(34), 1f, left = 6, right = 4))

        val auto = ui.button("AUTO", Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 8) {
            if (bursting) stopBurst("AUTO-FIRE stopped") else startBurst()
        }
        auto.setOnLongClickListener {
            Prefs.cycleBurst(this)
            ClipUtils.toast(this, "AUTO-FIRE interval: " + Prefs.burstLabel(this))
            true
        }
        hudAuto = auto
        row.addView(auto, ui.lp(ui.dp(46), ui.dp(34), right = 4))

        row.addView(
            ui.button("TURN", Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 8) { turn() },
            ui.lp(ui.dp(46), ui.dp(34), right = 4)
        )
        row.addView(
            ui.button("X", Colors.ELEVATED, Colors.TEXT, 12f, Colors.BORDER, 1, 8) { setMode(Mode.PILL) },
            ui.lp(ui.dp(30), ui.dp(34))
        )
        box.addView(row, ui.lp(Ui.MATCH, ui.dp(34)))

        val bar = SegmentBar(themed)
        hudBar = bar
        box.addView(bar, ui.lp(Ui.MATCH, ui.dp(6), top = 6))
        return box
    }

    private fun step(delta: Int) {
        val c = selectedClip() ?: return
        val n = partsOf(c).size
        if (n == 0) return
        progress[c.id] = (indexOf(c, n) + delta).coerceIn(0, n - 1)
        refreshUi()
    }

    // ---------------------------------------------------------------- state 3: vault sheet

    private fun buildVault(): View {
        val box = LinearLayout(themed)
        box.orientation = LinearLayout.VERTICAL
        box.background = ui.rect(Colors.SURFACE, 14, Colors.BORDER, 1)
        box.setPadding(ui.dp(10), ui.dp(10), ui.dp(10), ui.dp(10))

        // Header
        val head = LinearLayout(themed)
        head.orientation = LinearLayout.HORIZONTAL
        head.gravity = Gravity.CENTER_VERTICAL
        head.addView(ui.tv("VAULT", 13f, Colors.EMERALD, bold = true), ui.lp(0, Ui.WRAP, 1f))
        val stop = ui.button("STOP", Colors.AMBER, Colors.BASE, 11f, radiusDp = 8) { stopBurst("AUTO-FIRE stopped") }
        stop.visibility = View.GONE
        vStop = stop
        head.addView(stop, ui.lp(ui.dp(54), ui.dp(32), right = 6))
        head.addView(
            ui.button("TURN", Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 8) { turn() },
            ui.lp(ui.dp(54), ui.dp(32), right = 6)
        )
        head.addView(
            ui.button("X", Colors.ELEVATED, Colors.TEXT, 12f, Colors.BORDER, 1, 8) { setMode(Mode.PILL) },
            ui.lp(ui.dp(32), ui.dp(32))
        )
        box.addView(head, ui.lp(Ui.MATCH, ui.dp(32), bottom = 8))

        // Scrolling body
        val scroll = ScrollView(themed)
        scroll.overScrollMode = View.OVER_SCROLL_NEVER
        val body = LinearLayout(themed)
        body.orientation = LinearLayout.VERTICAL
        scroll.addView(body, FrameLayout.LayoutParams(Ui.MATCH, Ui.WRAP))
        box.addView(scroll, ui.lp(Ui.MATCH, 0, 1f))

        val search = ui.input("Search clips", query)
        wireInput(search) {
            query = it
            refreshVaultList()
        }
        body.addView(search, ui.lp(Ui.MATCH, ui.dp(38)))

        val append = ui.input("Append instruction to last part", Prefs.appendText(this))
        wireInput(append) { Prefs.setAppendText(this, it) }
        body.addView(append, ui.lp(Ui.MATCH, ui.dp(38), top = 6))

        body.addView(ui.tv("CHUNK SIZE", 10f, Colors.MUTED, bold = true), ui.lp(Ui.MATCH, Ui.WRAP, top = 10, bottom = 4))
        val presetScroll = HorizontalScrollView(themed)
        presetScroll.isHorizontalScrollBarEnabled = false
        val presetRow = LinearLayout(themed)
        presetRow.orientation = LinearLayout.HORIZONTAL
        for (k in Prefs.PRESET_KB.indices) {
            val kb = Prefs.PRESET_KB[k]
            val chip = ui.chip(Prefs.PRESET_LABEL[k]) { applyChunkKb(kb) }
            presetChips.add(chip)
            presetRow.addView(chip, ui.lp(Ui.WRAP, ui.dp(30), right = 6))
        }
        presetScroll.addView(presetRow)
        body.addView(presetScroll, ui.lp(Ui.MATCH, Ui.WRAP))

        val sizeRow = LinearLayout(themed)
        sizeRow.orientation = LinearLayout.HORIZONTAL
        sizeRow.gravity = Gravity.CENTER_VERTICAL
        val slider = ui.slider(Prefs.MIN_KB, Prefs.MAX_KB, Prefs.chunkKb(this)) { applyChunkKb(it) }
        vSlider = slider
        val sizeLabel = ui.tv("", 11f, Colors.TEXT, bold = true)
        sizeLabel.gravity = Gravity.END
        sizeLabel.minWidth = ui.dp(52)
        vSizeLabel = sizeLabel
        sizeRow.addView(slider, ui.lp(0, ui.dp(32), 1f))
        sizeRow.addView(sizeLabel, ui.lp(Ui.WRAP, Ui.WRAP))
        body.addView(sizeRow, ui.lp(Ui.MATCH, Ui.WRAP, top = 2))

        val toggles = LinearLayout(themed)
        toggles.orientation = LinearLayout.HORIZONTAL
        val wrap = ui.chip("WRAP: ON") { toggleWrap() }
        val autoSend = ui.chip("AUTO-SEND: OFF") { toggleAutoSend() }
        val burst = ui.chip("BURST 3s") {
            Prefs.cycleBurst(this)
            refreshUi()
        }
        vWrap = wrap
        vAutoSend = autoSend
        vBurst = burst
        toggles.addView(wrap, ui.lp(Ui.WRAP, ui.dp(30), right = 6))
        toggles.addView(autoSend, ui.lp(Ui.WRAP, ui.dp(30), right = 6))
        toggles.addView(burst, ui.lp(Ui.WRAP, ui.dp(30)))
        val toggleScroll = HorizontalScrollView(themed)
        toggleScroll.isHorizontalScrollBarEnabled = false
        toggleScroll.addView(toggles)
        body.addView(toggleScroll, ui.lp(Ui.MATCH, Ui.WRAP, top = 8))

        val info = ui.tv("", 11f, Colors.MUTED)
        vInfo = info
        body.addView(info, ui.lp(Ui.MATCH, Ui.WRAP, top = 10))

        val stripScroll = HorizontalScrollView(themed)
        stripScroll.isHorizontalScrollBarEnabled = false
        val strip = LinearLayout(themed)
        strip.orientation = LinearLayout.HORIZONTAL
        vStrip = strip
        stripScroll.addView(strip)
        body.addView(stripScroll, ui.lp(Ui.MATCH, Ui.WRAP, top = 6))

        body.addView(ui.tv("CLIPS", 10f, Colors.MUTED, bold = true), ui.lp(Ui.MATCH, Ui.WRAP, top = 12, bottom = 4))
        val list = LinearLayout(themed)
        list.orientation = LinearLayout.VERTICAL
        vList = list
        body.addView(list, ui.lp(Ui.MATCH, Ui.WRAP))

        // Undo bar and bottom actions
        val undo = UndoBar(themed, ui) { clip -> ClipStore.restore(this, clip) }
        vUndo = undo
        box.addView(undo, ui.lp(Ui.MATCH, Ui.WRAP, top = 6))

        val actions = LinearLayout(themed)
        actions.orientation = LinearLayout.HORIZONTAL
        actions.addView(
            ui.button("+ FILE", Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 10) { addFile() },
            ui.lp(0, ui.dp(38), 1f, right = 3)
        )
        actions.addView(
            ui.button("+ CLIPBOARD", Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 10) { addClipboard() },
            ui.lp(0, ui.dp(38), 1f, left = 3, right = 3)
        )
        actions.addView(
            ui.button("COPY ALL", Colors.EMERALD, Colors.BASE, 11f, radiusDp = 10) { copyAll() },
            ui.lp(0, ui.dp(38), 1f, left = 3)
        )
        box.addView(actions, ui.lp(Ui.MATCH, Ui.WRAP, top = 6))
        return box
    }

    private fun wireInput(et: EditText, onChange: (String) -> Unit) {
        inputs.add(et)
        et.setOnTouchListener { _, ev ->
            if (ev.actionMasked == MotionEvent.ACTION_DOWN) focusField(et)
            false
        }
        et.setOnEditorActionListener { _, _, _ ->
            releaseInputFocus()
            true
        }
        et.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}

            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}

            override fun afterTextChanged(s: Editable?) {
                onChange(s?.toString() ?: "")
                if (windowFocusable) {
                    handler.removeCallbacks(releaseRunnable)
                    handler.postDelayed(releaseRunnable, INPUT_IDLE_MS)
                }
            }
        })
    }

    /** The overlay is not focusable so the app below keeps its keyboard. For typing it becomes focusable briefly. */
    private fun setWindowFocusable(f: Boolean) {
        if (f == windowFocusable) return
        windowFocusable = f
        lp.flags = if (f) {
            lp.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()
        } else {
            lp.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        updateRoot()
    }

    private fun focusField(et: EditText) {
        setWindowFocusable(true)
        handler.removeCallbacks(releaseRunnable)
        handler.postDelayed(releaseRunnable, INPUT_IDLE_MS)
        et.requestFocus()
        handler.postDelayed({ imm.showSoftInput(et, InputMethodManager.SHOW_IMPLICIT) }, 200)
    }

    private fun releaseInputFocus() {
        if (!windowFocusable) return
        handler.removeCallbacks(releaseRunnable)
        val f = root.findFocus()
        if (f != null) f.clearFocus()
        imm.hideSoftInputFromWindow(root.windowToken, 0)
        setWindowFocusable(false)
    }

    private fun onRootTouch(ev: MotionEvent) {
        if (!windowFocusable) return
        for (e in inputs) {
            val loc = IntArray(2)
            e.getLocationOnScreen(loc)
            if (ev.rawX >= loc[0] && ev.rawX <= loc[0] + e.width &&
                ev.rawY >= loc[1] && ev.rawY <= loc[1] + e.height
            ) return
        }
        releaseInputFocus()
    }

    // ---------------------------------------------------------------- model helpers

    private fun syncSelection() {
        val clips = ClipStore.all(this)
        val fresh = clips.firstOrNull { it.id !in knownIds }
        if (fresh != null && knownIds.isNotEmpty()) selectedId = fresh.id
        knownIds = clips.map { it.id }.toHashSet()
        if (clips.none { it.id == selectedId }) selectedId = clips.firstOrNull()?.id
    }

    private fun selectedClip(): Clip? {
        val id = selectedId ?: return null
        return ClipStore.get(this, id)
    }

    private fun partsOf(c: Clip): IntArray = Chunker.bounds(c.id, c.text, Prefs.chunkKb(this))

    private fun indexOf(c: Clip, n: Int): Int = (progress[c.id] ?: 0).coerceIn(0, maxOf(0, n - 1))

    private fun injectAvailable(): Boolean = ClipFloatAccessibilityService.instance != null

    private fun applyChunkKb(kb: Int) {
        Prefs.setChunkKb(this, kb)
        progress.clear()
        lastKb = kb
        refreshUi()
    }

    private fun toggleWrap() {
        Prefs.setWrapOff(this, !Prefs.wrapOff(this))
        refreshUi()
    }

    private fun toggleAutoSend() {
        Prefs.setAutoSend(this, !Prefs.autoSend(this))
        refreshUi()
    }

    private fun selectClip(id: String) {
        selectedId = id
        refreshUi()
    }

    private fun selectPart(i: Int, send: Boolean) {
        val c = selectedClip() ?: return
        progress[c.id] = i
        refreshUi()
        if (send) dispatchCurrent(false)
    }

    // ---------------------------------------------------------------- refresh

    private fun refreshUi() {
        val kb = Prefs.chunkKb(this)
        if (kb != lastKb) {
            lastKb = kb
            progress.clear()
        }
        val c = selectedClip()
        var n = 0
        var idx = 0
        if (c != null) {
            n = partsOf(c).size
            idx = indexOf(c, n)
        }
        val label = if (n == 0) "0/0" else "" + (idx + 1) + "/" + n

        val pt = pillText
        if (pt != null) {
            pt.text = label
            pt.background = ui.rect(Colors.ELEVATED, 22, if (bursting) Colors.AMBER else Colors.EMERALD, 1)
        }
        hudCounter?.text = label
        hudBar?.setState(n, idx, bursting)

        val hp = hudPrimary
        if (hp != null) {
            if (bursting) {
                ui.style(hp, Colors.ELEVATED, Colors.AMBER, Colors.AMBER, 1, 8)
            } else {
                hp.text = if (injectAvailable()) "INJECT" else "COPY"
                ui.style(hp, Colors.EMERALD, Colors.BASE, 0, 0, 8)
            }
        }
        val ha = hudAuto
        if (ha != null) {
            if (bursting) {
                ha.text = "STOP"
                ui.style(ha, Colors.AMBER, Colors.BASE, 0, 0, 8)
            } else {
                ha.text = "AUTO"
                ui.style(ha, Colors.ELEVATED, Colors.TEXT, Colors.BORDER, 1, 8)
            }
        }
        if (mode == Mode.VAULT) refreshVault(c, n, idx)
    }

    private fun refreshVault(c: Clip?, n: Int, idx: Int) {
        val kb = Prefs.chunkKb(this)
        for (k in presetChips.indices) ui.styleChip(presetChips[k], Prefs.PRESET_KB[k] == kb)
        vSizeLabel?.text = "$kb KB"
        val sl = vSlider
        if (sl != null && sl.progress != kb - Prefs.MIN_KB) sl.progress = kb - Prefs.MIN_KB

        val wrapOn = !Prefs.wrapOff(this) && n > 1
        vWrap?.let {
            it.text = if (wrapOn) "WRAP: ON" else "WRAP: OFF"
            ui.styleChip(it, wrapOn)
        }
        val auto = Prefs.autoSend(this)
        vAutoSend?.let {
            it.text = if (auto) "AUTO-SEND: ON" else "AUTO-SEND: OFF"
            ui.styleChip(it, auto)
        }
        vBurst?.let {
            it.text = "BURST " + Prefs.burstLabel(this)
            ui.styleChip(it, false)
        }
        vStop?.visibility = if (bursting) View.VISIBLE else View.GONE

        val info = vInfo
        if (info != null) {
            info.text = if (c == null) {
                "No clip selected"
            } else {
                ClipUtils.statLine(c, n) + " | part " + (idx + 1) + "/" + n
            }
        }
        refreshStrip(c, n, idx)
        refreshVaultList()
    }

    private fun refreshStrip(c: Clip?, n: Int, idx: Int) {
        val strip = vStrip ?: return
        strip.removeAllViews()
        if (c == null) return
        for (i in 0 until n) {
            val chip = ui.chip("" + (i + 1)) { selectPart(i, true) }
            chip.minWidth = ui.dp(34)
            chip.setPadding(ui.dp(6), 0, ui.dp(6), 0)
            chip.setOnLongClickListener {
                selectPart(i, false)
                true
            }
            ui.styleChip(chip, i == idx)
            strip.addView(chip, ui.lp(Ui.WRAP, ui.dp(30), right = 4))
        }
    }

    private fun refreshVaultList() {
        val box = vList ?: return
        box.removeAllViews()
        val q = query.trim()
        val clips = ClipStore.all(this).filter {
            q.isEmpty() || it.title.contains(q, true) || it.text.contains(q, true)
        }
        if (clips.isEmpty()) {
            val msg = if (q.isEmpty()) {
                "No clips yet. Use + FILE, + CLIPBOARD, the share sheet, or Save to ClipFloat."
            } else {
                "No clips match your search."
            }
            box.addView(ui.tv(msg, 11f, Colors.MUTED, mono = false), ui.lp(Ui.MATCH, Ui.WRAP, top = 4))
            return
        }
        for (c in clips) box.addView(buildVaultRow(c), ui.lp(Ui.MATCH, Ui.WRAP, bottom = 6))
    }

    private fun buildVaultRow(c: Clip): View {
        val selected = c.id == selectedId
        val card = LinearLayout(themed)
        card.orientation = LinearLayout.HORIZONTAL
        card.gravity = Gravity.CENTER_VERTICAL
        card.background = ui.withRipple(
            ui.rect(Colors.ELEVATED, 10, if (selected) Colors.EMERALD else Colors.BORDER, 1), 10
        )
        card.setPadding(ui.dp(10), ui.dp(8), ui.dp(6), ui.dp(8))
        card.isClickable = true
        card.setOnClickListener { selectClip(c.id) }

        val col = LinearLayout(themed)
        col.orientation = LinearLayout.VERTICAL
        val name = ui.tv(c.title, 12f, Colors.TEXT, bold = selected)
        name.maxLines = 1
        name.ellipsize = TextUtils.TruncateAt.END
        col.addView(name, ui.lp(Ui.MATCH, Ui.WRAP))
        val parts = partsOf(c).size
        val stat = ui.tv(ClipUtils.statLine(c, parts), 10f, Colors.MUTED)
        stat.maxLines = 1
        stat.ellipsize = TextUtils.TruncateAt.END
        col.addView(stat, ui.lp(Ui.MATCH, Ui.WRAP, top = 3))
        card.addView(col, ui.lp(0, Ui.WRAP, 1f))

        val pin = ui.button(
            if (c.pinned) "PINNED" else "PIN",
            if (c.pinned) Colors.EMERALD else Colors.SURFACE,
            if (c.pinned) Colors.BASE else Colors.MUTED,
            10f, Colors.BORDER, 1, 8
        ) { ClipStore.setPinned(this, c.id, !c.pinned) }
        pin.setPadding(ui.dp(8), 0, ui.dp(8), 0)
        card.addView(pin, ui.lp(Ui.WRAP, ui.dp(28), left = 6))

        val del = ui.button("DEL", Colors.SURFACE, Colors.MUTED, 10f, Colors.BORDER, 1, 8) { deleteClip(c) }
        del.setPadding(ui.dp(8), 0, ui.dp(8), 0)
        card.addView(del, ui.lp(Ui.WRAP, ui.dp(28), left = 4))
        return card
    }

    private fun deleteClip(c: Clip) {
        progress.remove(c.id)
        Chunker.forget(c.id)
        ClipStore.delete(this, c.id)
        vUndo?.show(c)
    }

    // ---------------------------------------------------------------- dispatch

    /**
     * Sends the current part. With Accessibility Auto-Inject on it is inserted into the focused
     * input (and sent when AUTO-SEND is on). Otherwise it is copied to the clipboard.
     * Then it advances to the next part. Returns true when the part was delivered.
     */
    private fun dispatchCurrent(burst: Boolean): Boolean {
        val c = selectedClip()
        if (c == null) {
            if (!burst) ClipUtils.toast(this, "No clip selected. Open the vault with TURN")
            return false
        }
        val ends = partsOf(c)
        val n = ends.size
        if (n == 0) return false
        val i = indexOf(c, n)
        val wrap = !Prefs.wrapOff(this) && n > 1
        val payload = Chunker.payload(c.text, ends, i, wrap, Prefs.appendText(this))

        val svc = ClipFloatAccessibilityService.instance
        var delivered = false
        if (svc != null) {
            val send = burst || Prefs.autoSend(this)
            delivered = svc.inject(payload, send) { ok ->
                if (!ok) ClipUtils.toast(this, "Send button not found. The text was inserted")
            }
            if (!delivered && burst) return false
            if (delivered && !burst) ClipUtils.toast(this, "Injected part " + (i + 1) + "/" + n)
        }
        if (!delivered) {
            if (!ClipUtils.copyToClipboard(this, payload)) {
                ClipUtils.toast(this, "Copy failed. Pick a smaller chunk size")
                return false
            }
            val what = if (n == 1) {
                "Copied " + ClipUtils.fmt(payload.length) + " chars"
            } else {
                "Copied part " + (i + 1) + "/" + n + " (" + ClipUtils.fmt(payload.length) + " chars)"
            }
            ClipUtils.toast(this, if (svc != null) "Inject failed. $what" else what)
        }
        ClipUtils.tick(this)
        progress[c.id] = if (i < n - 1) i + 1 else 0
        refreshUi()
        return true
    }

    private fun copyAll() {
        val c = selectedClip()
        if (c == null) {
            ClipUtils.toast(this, "No clip selected")
            return
        }
        if (ClipUtils.copyToClipboard(this, c.text)) {
            ClipUtils.toast(this, "Copied " + ClipUtils.fmt(c.length) + " chars")
        } else {
            ClipUtils.toast(this, "Copy failed. The clip is too large, send it in parts")
        }
    }

    private fun addFile() {
        // Shrink to the pill first so the overlay does not cover the system file picker.
        setMode(Mode.PILL)
        try {
            val i = Intent(this, ImportFileActivity::class.java)
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(i)
        } catch (e: Exception) {
            ClipUtils.toast(this, "Open ClipFloat and tap Import File there")
        }
    }

    private fun addClipboard() {
        try {
            val i = Intent(this, ClipboardImportActivity::class.java)
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(i)
        } catch (e: Exception) {
            ClipUtils.toast(this, "Open ClipFloat and tap + FROM CLIPBOARD there")
        }
    }

    // ---------------------------------------------------------------- AUTO-FIRE burst

    private fun startBurst() {
        if (!injectAvailable()) {
            ClipUtils.toast(this, "AUTO-FIRE needs Accessibility Auto-Inject. Enable it in the ClipFloat app")
            return
        }
        val c = selectedClip()
        if (c == null) {
            ClipUtils.toast(this, "No clip selected")
            return
        }
        val n = partsOf(c).size
        val left = n - indexOf(c, n)
        bursting = true
        ClipUtils.toast(this, "AUTO-FIRE: " + left + (if (left == 1) " part, " else " parts, ") + Prefs.burstLabel(this) + " apart, auto-send on")
        refreshUi()
        burstStep()
    }

    private fun burstStep() {
        if (!bursting) return
        if (!dispatchCurrent(true)) {
            stopBurst("AUTO-FIRE stopped. Inject failed")
            return
        }
        val c = selectedClip()
        val finished = c == null || indexOf(c, partsOf(c).size) == 0
        if (finished) {
            stopBurst("AUTO-FIRE complete")
            return
        }
        burstDeadline = SystemClock.uptimeMillis() + Prefs.burstMs(this)
        handler.removeCallbacks(burstTick)
        handler.post(burstTick)
    }

    private fun stopBurst(msg: String) {
        val was = bursting
        bursting = false
        handler.removeCallbacks(burstTick)
        if (was) ClipUtils.toast(this, msg)
        refreshUi()
    }

    private fun showCountdown(leftMs: Long) {
        hudPrimary?.text = String.format(Locale.US, "%.1fs", leftMs / 1000.0)
    }
}
