package com.clipfloat.main

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.app.Activity
import android.content.Context
import android.os.PowerManager
import androidx.appcompat.app.AppCompatActivity
import com.clipfloat.R
import com.clipfloat.hud.FloatingHudService

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        // Permission onboarding handled in layout buttons (overlay, accessibility, battery)
    }

    fun requestOverlayPermission() {
        if (!Settings.canDrawOverlays(this)) {
            val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
            startActivity(intent)
        }
    }

    fun requestBatteryExemption() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        }
    }

    fun openAccessibilitySettings() {
        startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
    }

    fun startHud() {
        startForegroundService(Intent(this, FloatingHudService::class.java))
    }
}
