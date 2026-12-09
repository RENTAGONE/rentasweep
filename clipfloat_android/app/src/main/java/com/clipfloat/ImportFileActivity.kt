package com.clipfloat

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/**
 * Opens the system file picker (Storage Access Framework, ACTION_OPEN_DOCUMENT) so any text
 * file such as .txt .gs .js .py .ts .json .md can be loaded without storage permissions.
 */
class ImportFileActivity : Activity() {

    private val pickCode = 4201

    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT)
        pick.addCategory(Intent.CATEGORY_OPENABLE)
        pick.type = "*/*"
        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        try {
            startActivityForResult(pick, pickCode)
        } catch (e: Exception) {
            ClipUtils.toast(this, "No file picker available")
            finish()
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == pickCode && resultCode == RESULT_OK && data != null) {
            val uris = ArrayList<Uri>()
            val multi = data.clipData
            if (multi != null) {
                for (i in 0 until multi.itemCount) uris.add(multi.getItemAt(i).uri)
            } else {
                val single = data.data
                if (single != null) uris.add(single)
            }
            for (uri in uris) FileImport.importUri(this, uri)
        }
        finish()
        overridePendingTransition(0, 0)
    }
}
