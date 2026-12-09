package com.clipfloat

import android.app.Activity

/**
 * Invisible helper. Since Android 10 an app may only read the clipboard while it has window
 * focus, so the floating drawer starts this transparent screen, reads the clipboard the moment
 * focus arrives, saves it and finishes.
 */
class ClipboardImportActivity : Activity() {

    private var handled = false

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus || handled) return
        handled = true
        val text = ClipUtils.readClipboardText(this)
        if (text.isNullOrBlank()) {
            ClipUtils.toast(this, "Clipboard is empty")
        } else {
            val clip = ClipUtils.save(this, null, text)
            if (clip != null) ClipUtils.toast(this, "Saved " + ClipUtils.displayLine(clip, 24))
        }
        finish()
        overridePendingTransition(0, 0)
    }
}
