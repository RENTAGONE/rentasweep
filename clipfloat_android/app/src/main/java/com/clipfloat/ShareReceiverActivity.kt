package com.clipfloat

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle

/**
 * Receives ACTION_SEND and ACTION_SEND_MULTIPLE from the Android share sheet, for example
 * from Xed-Editor, Termux or Chrome. Shared text and shared files (.md .txt .py .js .ts .json)
 * go straight into the vault. The activity has no UI and finishes immediately.
 */
class ShareReceiverActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handle(intent)
        finish()
        overridePendingTransition(0, 0)
    }

    private fun handle(i: Intent?) {
        if (i == null) return
        val uris = ArrayList<Uri>()
        if (i.action == Intent.ACTION_SEND_MULTIPLE) {
            uris.addAll(streamList(i))
        } else {
            val one = streamOne(i)
            if (one != null) uris.add(one)
        }
        if (uris.isEmpty()) {
            val cd = i.clipData
            if (cd != null) {
                for (k in 0 until cd.itemCount) {
                    val u = cd.getItemAt(k).uri
                    if (u != null) uris.add(u)
                }
            }
        }
        if (uris.isNotEmpty()) {
            for (u in uris) FileImport.importUri(this, u)
            return
        }
        val text = i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        if (text.isNullOrBlank()) {
            ClipUtils.toast(this, "Nothing to import")
            return
        }
        val subject = i.getStringExtra(Intent.EXTRA_SUBJECT) ?: i.getStringExtra(Intent.EXTRA_TITLE)
        val clip = ClipUtils.save(this, subject, text)
        if (clip != null) ClipUtils.toast(this, "Saved " + ClipUtils.displayLine(clip, 24))
    }

    @Suppress("DEPRECATION")
    private fun streamOne(i: Intent): Uri? {
        return if (Build.VERSION.SDK_INT >= 33) {
            i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        }
    }

    @Suppress("DEPRECATION")
    private fun streamList(i: Intent): ArrayList<Uri> {
        val list: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33) {
            i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
        }
        return list ?: ArrayList()
    }
}
