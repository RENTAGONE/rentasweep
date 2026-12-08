package com.clipfloat.curtain

import android.app.Service
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.view.WindowManager

class AmoledRestCurtain : Service() {
    private var windowManager: WindowManager? = null
    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
    }
    override fun onBind(intent: Intent?): IBinder? = null
}
