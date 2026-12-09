package com.clipfloat

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Appears as "Save to ClipFloat" in the text selection menu of other apps.
 * Saves the highlighted text, shows a toast and finishes at once, so the user stays in the app.
 */
class ProcessTextActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val text = intent?.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
        if (text.isNullOrBlank()) {
            ClipUtils.toast(this, "Nothing to save")
        } else {
            val clip = ClipUtils.save(this, null, text)
            if (clip != null) {
                ClipUtils.toast(this, "Saved to ClipFloat (" + ClipUtils.fmt(clip.length) + " chars, " + ClipUtils.tokStr(clip.length) + ")")
            }
        }
        finish()
        overridePendingTransition(0, 0)
    }
}
