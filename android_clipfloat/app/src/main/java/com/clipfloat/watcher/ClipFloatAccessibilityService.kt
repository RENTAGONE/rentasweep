package com.clipfloat.watcher

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

class ClipFloatAccessibilityService : AccessibilityService() {
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
}
