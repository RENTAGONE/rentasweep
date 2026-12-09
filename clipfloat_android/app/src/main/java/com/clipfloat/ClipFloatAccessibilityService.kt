package com.clipfloat

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Optional. When enabled it can put text into the focused input of the foreground app with
 * ACTION_SET_TEXT and tap the on-screen Send button. It never reads, stores or sends screen
 * content anywhere, and the app has no internet permission. If it is off, ClipFloat works
 * through the clipboard.
 */
class ClipFloatAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: ClipFloatAccessibilityService? = null

        /** True when the service is connected or listed as enabled in system settings. */
        fun isEnabled(ctx: Context): Boolean {
            if (instance != null) return true
            val flat = Settings.Secure.getString(
                ctx.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: return false
            val cn = ComponentName(ctx, ClipFloatAccessibilityService::class.java)
            for (entry in flat.split(':')) {
                if (entry.equals(cn.flattenToString(), true) || entry.equals(cn.flattenToShortString(), true)) {
                    return true
                }
            }
            return false
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onUnbind(intent: android.content.Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Nothing to observe. The service only acts when ClipFloat asks it to.
    }

    override fun onInterrupt() {}

    /**
     * Replaces the text of the focused (or primary visible) input field with [text].
     * Returns false if no usable field was found. If [autoSend] is true, a Send or Submit
     * button is tapped shortly after, and [onSend] receives whether one was found.
     */
    fun inject(text: String, autoSend: Boolean, onSend: ((Boolean) -> Unit)? = null): Boolean {
        val root = rootInActiveWindow ?: return false
        if (root.packageName?.toString() == packageName) return false
        val target = findInput(root) ?: return false
        if (!target.isFocused) target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle()
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        val ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        if (!ok) return false
        if (autoSend) {
            mainHandler.postDelayed({
                val sent = clickSend()
                if (onSend != null) onSend(sent)
            }, 300)
        }
        return true
    }

    private fun findInput(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (focused != null && focused.isEditable) return focused

        var best: AccessibilityNodeInfo? = null
        var bestBottom = Int.MIN_VALUE
        val rect = Rect()

        fun walk(n: AccessibilityNodeInfo?, depth: Int) {
            if (n == null || depth > 60) return
            if (n.isEditable && n.isEnabled && n.isVisibleToUser) {
                n.getBoundsInScreen(rect)
                if (rect.bottom > bestBottom) {
                    bestBottom = rect.bottom
                    best = n
                }
            }
            for (i in 0 until n.childCount) walk(n.getChild(i), depth + 1)
        }

        walk(root, 0)
        return best
    }

    private fun clickSend(): Boolean {
        val root = rootInActiveWindow ?: return false
        if (root.packageName?.toString() == packageName) return false

        var best: AccessibilityNodeInfo? = null
        var bestBottom = Int.MIN_VALUE
        var bestRight = Int.MIN_VALUE
        val rect = Rect()

        fun matches(n: AccessibilityNodeInfo): Boolean {
            val parts = arrayOf(
                n.contentDescription?.toString(),
                n.text?.toString(),
                n.viewIdResourceName
            )
            for (p in parts) {
                if (p == null) continue
                val l = p.lowercase()
                if (l.contains("send") || l.contains("submit")) return true
            }
            return false
        }

        fun walk(n: AccessibilityNodeInfo?, depth: Int) {
            if (n == null || depth > 60) return
            if (!n.isEditable && n.isEnabled && n.isVisibleToUser && matches(n)) {
                n.getBoundsInScreen(rect)
                if (rect.bottom > bestBottom || (rect.bottom == bestBottom && rect.right > bestRight)) {
                    bestBottom = rect.bottom
                    bestRight = rect.right
                    best = n
                }
            }
            for (i in 0 until n.childCount) walk(n.getChild(i), depth + 1)
        }

        walk(root, 0)

        var node: AccessibilityNodeInfo? = best
        var hops = 0
        while (node != null && hops < 5) {
            if (node.isClickable && node.isEnabled) {
                return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            node = node.parent
            hops++
        }
        return false
    }
}
