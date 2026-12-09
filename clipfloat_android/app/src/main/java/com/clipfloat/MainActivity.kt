package com.clipfloat

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView

/** Control center: live status cards, quick settings and a searchable vault. */
class MainActivity : Activity() {

    private lateinit var ui: Ui
    private lateinit var overlayBadge: TextView
    private lateinit var overlayBtn: TextView
    private lateinit var a11yBadge: TextView
    private lateinit var a11yBtn: TextView
    private lateinit var toggleBtn: TextView
    private lateinit var sizeLabel: TextView
    private lateinit var sizeSlider: SeekBar
    private lateinit var opacityLabel: TextView
    private lateinit var opacitySlider: SeekBar
    private lateinit var autoSendChip: TextView
    private lateinit var wrapChip: TextView
    private lateinit var countLabel: TextView
    private lateinit var listBox: LinearLayout
    private lateinit var undoBar: UndoBar

    private val presetChips = ArrayList<TextView>()
    private val burstChips = ArrayList<TextView>()
    private var query = ""
    private val onChanged: () -> Unit = { refreshList() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ui = Ui(this)
        buildUi()
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    override fun onStart() {
        super.onStart()
        ClipStore.addListener(onChanged)
        refreshList()
    }

    override fun onResume() {
        super.onResume()
        updateStatus()
    }

    override fun onStop() {
        ClipStore.removeListener(onChanged)
        super.onStop()
    }

    // ---------------------------------------------------------------- UI

    private fun card(): LinearLayout {
        val c = LinearLayout(this)
        c.orientation = LinearLayout.VERTICAL
        c.background = ui.rect(Colors.SURFACE, 14, Colors.BORDER, 1)
        c.setPadding(ui.dp(14), ui.dp(14), ui.dp(14), ui.dp(14))
        return c
    }

    private fun section(title: String): TextView = ui.tv(title, 11f, Colors.MUTED, bold = true)

    private fun buildUi() {
        val pad = ui.dp(16)
        val scroll = ScrollView(this)
        scroll.isFillViewport = true
        val col = LinearLayout(this)
        col.orientation = LinearLayout.VERTICAL
        col.setPadding(pad, pad, pad, ui.dp(88))
        scroll.addView(col, FrameLayout.LayoutParams(Ui.MATCH, Ui.WRAP))

        col.addView(ui.tv("ClipFloat", 26f, Colors.EMERALD, bold = true), ui.lp(Ui.MATCH, Ui.WRAP))
        col.addView(
            ui.tv("Prompt launcher and floating HUD. 100% offline.", 12f, Colors.MUTED),
            ui.lp(Ui.MATCH, Ui.WRAP, top = 4, bottom = 16)
        )

        // Status: overlay permission
        val overlayCard = card()
        val overlayRow = LinearLayout(this)
        overlayRow.orientation = LinearLayout.HORIZONTAL
        overlayRow.gravity = Gravity.CENTER_VERTICAL
        overlayRow.addView(section("OVERLAY PERMISSION"), ui.lp(0, Ui.WRAP, 1f))
        overlayBadge = ui.tv("", 12f, Colors.EMERALD, bold = true)
        overlayRow.addView(overlayBadge, ui.lp(Ui.WRAP, Ui.WRAP))
        overlayCard.addView(overlayRow, ui.lp(Ui.MATCH, Ui.WRAP))
        overlayBtn = ui.button("GRANT OVERLAY PERMISSION", Colors.EMERALD, Colors.BASE, 13f, radiusDp = 10) {
            openOverlaySettings()
        }
        overlayCard.addView(overlayBtn, ui.lp(Ui.MATCH, ui.dp(44), top = 12))
        col.addView(overlayCard, ui.lp(Ui.MATCH, Ui.WRAP))

        // Status: accessibility (optional)
        val a11yCard = card()
        val a11yRow = LinearLayout(this)
        a11yRow.orientation = LinearLayout.HORIZONTAL
        a11yRow.gravity = Gravity.CENTER_VERTICAL
        a11yRow.addView(section("ACCESSIBILITY AUTO-INJECT (OPTIONAL)"), ui.lp(0, Ui.WRAP, 1f))
        a11yBadge = ui.tv("", 12f, Colors.MUTED, bold = true)
        a11yRow.addView(a11yBadge, ui.lp(Ui.WRAP, Ui.WRAP, left = 8))
        a11yCard.addView(a11yRow, ui.lp(Ui.MATCH, Ui.WRAP))
        a11yCard.addView(
            ui.tv(
                "Inserts each part into the focused input and can tap Send. Without it, ClipFloat copies each part to the clipboard and everything else works the same.",
                11f, Colors.MUTED, mono = false
            ),
            ui.lp(Ui.MATCH, Ui.WRAP, top = 8)
        )
        a11yBtn = ui.button("OPEN ACCESSIBILITY SETTINGS", Colors.ELEVATED, Colors.TEXT, 12f, Colors.BORDER, 1, 10) {
            openAccessibilitySettings()
        }
        a11yCard.addView(a11yBtn, ui.lp(Ui.MATCH, ui.dp(40), top = 10))
        col.addView(a11yCard, ui.lp(Ui.MATCH, Ui.WRAP, top = 10))

        // Start / stop
        toggleBtn = ui.button("START FLOATING OVERLAY", Colors.EMERALD, Colors.BASE, 15f, radiusDp = 14) { onToggle() }
        col.addView(toggleBtn, ui.lp(Ui.MATCH, ui.dp(56), top = 12))
        col.addView(
            ui.tv(
                "Runs as a silent foreground service so Android keeps it alive while you switch apps.",
                11f, Colors.MUTED, mono = false
            ),
            ui.lp(Ui.MATCH, Ui.WRAP, top = 8, bottom = 16)
        )

        col.addView(buildSettingsCard(), ui.lp(Ui.MATCH, Ui.WRAP))

        // Vault
        countLabel = section("VAULT (0)")
        col.addView(countLabel, ui.lp(Ui.MATCH, Ui.WRAP, top = 20, bottom = 8))
        val search = ui.input("Search clips", "")
        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}

            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}

            override fun afterTextChanged(s: Editable?) {
                query = s?.toString() ?: ""
                refreshList()
            }
        })
        col.addView(search, ui.lp(Ui.MATCH, ui.dp(42)))

        val importRow = LinearLayout(this)
        importRow.orientation = LinearLayout.HORIZONTAL
        importRow.addView(
            ui.button("+ IMPORT FILE", Colors.ELEVATED, Colors.TEXT, 12f, Colors.BORDER, 1, 10) { importFile() },
            ui.lp(0, ui.dp(42), 1f, right = 4)
        )
        importRow.addView(
            ui.button("+ CLIPBOARD", Colors.ELEVATED, Colors.TEXT, 12f, Colors.BORDER, 1, 10) { fromClipboard() },
            ui.lp(0, ui.dp(42), 1f, left = 4)
        )
        col.addView(importRow, ui.lp(Ui.MATCH, Ui.WRAP, top = 8, bottom = 12))

        listBox = LinearLayout(this)
        listBox.orientation = LinearLayout.VERTICAL
        col.addView(listBox, ui.lp(Ui.MATCH, Ui.WRAP))

        val frame = FrameLayout(this)
        frame.setBackgroundColor(Colors.BASE)
        frame.addView(scroll, FrameLayout.LayoutParams(Ui.MATCH, Ui.MATCH))
        undoBar = UndoBar(this, ui) { clip -> ClipStore.restore(this, clip) }
        val ulp = FrameLayout.LayoutParams(Ui.MATCH, Ui.WRAP)
        ulp.gravity = Gravity.BOTTOM
        ulp.setMargins(ui.dp(16), 0, ui.dp(16), ui.dp(16))
        frame.addView(undoBar, ulp)
        setContentView(frame)
        renderSettings()
    }

    private fun buildSettingsCard(): View {
        val card = card()
        card.addView(section("QUICK SETTINGS"), ui.lp(Ui.MATCH, Ui.WRAP, bottom = 12))

        // Default chunk size
        card.addView(section("DEFAULT CHUNK SIZE"), ui.lp(Ui.MATCH, Ui.WRAP, bottom = 6))
        val presetScroll = HorizontalScrollView(this)
        presetScroll.isHorizontalScrollBarEnabled = false
        val presetRow = LinearLayout(this)
        presetRow.orientation = LinearLayout.HORIZONTAL
        for (k in Prefs.PRESET_KB.indices) {
            val kb = Prefs.PRESET_KB[k]
            val chip = ui.chip(Prefs.PRESET_LABEL[k]) { setChunkKb(kb) }
            presetChips.add(chip)
            presetRow.addView(chip, ui.lp(Ui.WRAP, ui.dp(32), right = 6))
        }
        presetScroll.addView(presetRow)
        card.addView(presetScroll, ui.lp(Ui.MATCH, Ui.WRAP))
        val sizeRow = LinearLayout(this)
        sizeRow.orientation = LinearLayout.HORIZONTAL
        sizeRow.gravity = Gravity.CENTER_VERTICAL
        sizeSlider = ui.slider(Prefs.MIN_KB, Prefs.MAX_KB, Prefs.chunkKb(this)) { setChunkKb(it) }
        sizeLabel = ui.tv("", 12f, Colors.TEXT, bold = true)
        sizeLabel.gravity = Gravity.END
        sizeLabel.minWidth = ui.dp(86)
        sizeRow.addView(sizeSlider, ui.lp(0, ui.dp(36), 1f))
        sizeRow.addView(sizeLabel, ui.lp(Ui.WRAP, Ui.WRAP))
        card.addView(sizeRow, ui.lp(Ui.MATCH, Ui.WRAP, top = 2))

        // Ghost pill opacity
        opacityLabel = section("")
        card.addView(opacityLabel, ui.lp(Ui.MATCH, Ui.WRAP, top = 12))
        opacitySlider = ui.slider(35, 100, Prefs.ghostOpacity(this)) {
            Prefs.setGhostOpacity(this, it)
            renderSettings()
        }
        card.addView(opacitySlider, ui.lp(Ui.MATCH, ui.dp(36)))

        // Toggles
        card.addView(section("SENDING"), ui.lp(Ui.MATCH, Ui.WRAP, top = 12, bottom = 6))
        val toggles = LinearLayout(this)
        toggles.orientation = LinearLayout.HORIZONTAL
        autoSendChip = ui.chip("AUTO-SEND: OFF") {
            Prefs.setAutoSend(this, !Prefs.autoSend(this))
            renderSettings()
        }
        wrapChip = ui.chip("WRAP: ON") {
            Prefs.setWrapOff(this, !Prefs.wrapOff(this))
            renderSettings()
        }
        toggles.addView(autoSendChip, ui.lp(Ui.WRAP, ui.dp(32), right = 6))
        toggles.addView(wrapChip, ui.lp(Ui.WRAP, ui.dp(32)))
        card.addView(toggles, ui.lp(Ui.MATCH, Ui.WRAP))

        // Burst delay
        card.addView(section("AUTO-FIRE DELAY"), ui.lp(Ui.MATCH, Ui.WRAP, top = 12, bottom = 6))
        val burstRow = LinearLayout(this)
        burstRow.orientation = LinearLayout.HORIZONTAL
        for (k in Prefs.BURST_MS.indices) {
            val ms = Prefs.BURST_MS[k]
            val chip = ui.chip(Prefs.BURST_LABEL[k]) {
                Prefs.setBurstMs(this, ms)
                renderSettings()
            }
            burstChips.add(chip)
            burstRow.addView(chip, ui.lp(Ui.WRAP, ui.dp(32), right = 6))
        }
        card.addView(burstRow, ui.lp(Ui.MATCH, Ui.WRAP))
        return card
    }

    private fun renderSettings() {
        val kb = Prefs.chunkKb(this)
        for (k in presetChips.indices) ui.styleChip(presetChips[k], Prefs.PRESET_KB[k] == kb)
        sizeLabel.text = "$kb KB ~" + ClipUtils.fmt(kb * 1024 / 4) + " tok"
        if (sizeSlider.progress != kb - Prefs.MIN_KB) sizeSlider.progress = kb - Prefs.MIN_KB

        val op = Prefs.ghostOpacity(this)
        opacityLabel.text = "GHOST PILL IDLE OPACITY  $op%"
        if (opacitySlider.progress != op - 35) opacitySlider.progress = op - 35

        val auto = Prefs.autoSend(this)
        autoSendChip.text = if (auto) "AUTO-SEND: ON" else "AUTO-SEND: OFF"
        ui.styleChip(autoSendChip, auto)
        val wrapOn = !Prefs.wrapOff(this)
        wrapChip.text = if (wrapOn) "WRAP: ON" else "WRAP: OFF"
        ui.styleChip(wrapChip, wrapOn)

        val ms = Prefs.burstMs(this)
        for (k in burstChips.indices) ui.styleChip(burstChips[k], Prefs.BURST_MS[k] == ms)
    }

    private fun setChunkKb(kb: Int) {
        Prefs.setChunkKb(this, kb)
        renderSettings()
        refreshList()
    }

    private fun updateStatus() {
        val granted = Settings.canDrawOverlays(this)
        overlayBadge.text = if (granted) "GRANTED" else "NOT GRANTED"
        overlayBadge.setTextColor(if (granted) Colors.EMERALD else Colors.AMBER)
        overlayBtn.visibility = if (granted) View.GONE else View.VISIBLE

        val a11y = ClipFloatAccessibilityService.isEnabled(this)
        a11yBadge.text = if (a11y) "ENABLED" else "OFF"
        a11yBadge.setTextColor(if (a11y) Colors.EMERALD else Colors.MUTED)
        a11yBtn.text = if (a11y) "MANAGE IN ACCESSIBILITY SETTINGS" else "ENABLE IN ACCESSIBILITY SETTINGS"

        renderToggle(OverlayService.running)
        renderSettings()
    }

    private fun renderToggle(running: Boolean) {
        if (running) {
            toggleBtn.text = "STOP OVERLAY"
            ui.style(toggleBtn, Colors.AMBER, Colors.BASE, 0, 0, 14)
        } else {
            toggleBtn.text = "START FLOATING OVERLAY"
            ui.style(toggleBtn, Colors.EMERALD, Colors.BASE, 0, 0, 14)
        }
    }

    private fun refreshList() {
        listBox.removeAllViews()
        val q = query.trim()
        val all = ClipStore.all(this)
        val clips = all.filter { q.isEmpty() || it.title.contains(q, true) || it.text.contains(q, true) }
        countLabel.text = "VAULT (" + all.size + ")"
        if (clips.isEmpty()) {
            val msg = if (all.isEmpty()) {
                "No clips yet. Import a file, use the share sheet, save from the clipboard, or highlight text in any app and tap Save to ClipFloat."
            } else {
                "No clips match your search."
            }
            listBox.addView(ui.tv(msg, 12f, Colors.MUTED, mono = false), ui.lp(Ui.MATCH, Ui.WRAP))
            return
        }
        for (c in clips) listBox.addView(buildRow(c), ui.lp(Ui.MATCH, Ui.WRAP, bottom = 8))
    }

    private fun buildRow(c: Clip): View {
        val card = LinearLayout(this)
        card.orientation = LinearLayout.VERTICAL
        card.background = ui.rect(Colors.SURFACE, 12, if (c.pinned) Colors.EMERALD else Colors.BORDER, 1)
        card.setPadding(ui.dp(12), ui.dp(10), ui.dp(12), ui.dp(10))

        val name = ui.tv(c.title, 14f, Colors.TEXT, bold = true)
        name.maxLines = 1
        name.ellipsize = TextUtils.TruncateAt.END
        card.addView(name, ui.lp(Ui.MATCH, Ui.WRAP))

        val parts = Chunker.bounds(c.id, c.text, Prefs.chunkKb(this)).size
        card.addView(ui.tv(ClipUtils.statLine(c, parts), 11f, Colors.MUTED), ui.lp(Ui.MATCH, Ui.WRAP, top = 4))

        val preview = ui.tv(c.text.take(200), 12f, Colors.PREVIEW)
        preview.maxLines = 3
        preview.ellipsize = TextUtils.TruncateAt.END
        preview.background = ui.rect(Colors.BASE, 8)
        preview.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), ui.dp(6))
        card.addView(preview, ui.lp(Ui.MATCH, Ui.WRAP, top = 8))

        val actions = LinearLayout(this)
        actions.orientation = LinearLayout.HORIZONTAL
        actions.addView(
            ui.button("COPY ALL", Colors.EMERALD, Colors.BASE, 12f, radiusDp = 10) { copyAll(c) },
            ui.lp(0, ui.dp(38), 1f, right = 6)
        )
        actions.addView(
            ui.button(if (c.pinned) "PINNED" else "PIN", if (c.pinned) Colors.EMERALD else Colors.ELEVATED,
                if (c.pinned) Colors.BASE else Colors.TEXT, 11f, Colors.BORDER, 1, 10) {
                ClipStore.setPinned(this, c.id, !c.pinned)
            },
            ui.lp(ui.dp(76), ui.dp(38), right = 6)
        )
        actions.addView(
            ui.button("DELETE", Colors.ELEVATED, Colors.TEXT, 11f, Colors.BORDER, 1, 10) { deleteClip(c) },
            ui.lp(ui.dp(76), ui.dp(38))
        )
        card.addView(actions, ui.lp(Ui.MATCH, Ui.WRAP, top = 8))
        return card
    }

    // ---------------------------------------------------------------- actions

    private fun openOverlaySettings() {
        val i = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
        try {
            startActivity(i)
        } catch (e: Exception) {
            ClipUtils.toast(this, "Open Settings and allow display over other apps for ClipFloat")
        }
    }

    private fun openAccessibilitySettings() {
        try {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        } catch (e: Exception) {
            ClipUtils.toast(this, "Open Settings, Accessibility, then enable ClipFloat Auto-Inject")
        }
    }

    private fun onToggle() {
        if (OverlayService.running) {
            stopService(Intent(this, OverlayService::class.java))
            renderToggle(false)
            return
        }
        if (!Settings.canDrawOverlays(this)) {
            ClipUtils.toast(this, "Grant the overlay permission first")
            return
        }
        try {
            startForegroundService(Intent(this, OverlayService::class.java))
            renderToggle(true)
        } catch (e: Exception) {
            ClipUtils.toast(this, "Could not start the overlay")
        }
    }

    private fun importFile() {
        startActivity(Intent(this, ImportFileActivity::class.java))
    }

    private fun fromClipboard() {
        val text = ClipUtils.readClipboardText(this)
        if (text.isNullOrBlank()) {
            ClipUtils.toast(this, "Clipboard is empty")
            return
        }
        val clip = ClipUtils.save(this, null, text)
        if (clip != null) ClipUtils.toast(this, "Saved " + ClipUtils.displayLine(clip, 24))
    }

    private fun copyAll(c: Clip) {
        if (ClipUtils.copyToClipboard(this, c.text)) {
            ClipUtils.toast(this, "Copied " + ClipUtils.fmt(c.length) + " chars")
        } else {
            ClipUtils.toast(this, "Copy failed. The clip is too large for the clipboard")
        }
    }

    private fun deleteClip(c: Clip) {
        Chunker.forget(c.id)
        ClipStore.delete(this, c.id)
        undoBar.show(c)
    }
}
