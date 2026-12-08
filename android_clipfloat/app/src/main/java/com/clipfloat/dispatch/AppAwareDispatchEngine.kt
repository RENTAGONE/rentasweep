package com.clipfloat.dispatch

/**
 * AppAwareDispatchEngine: per-app character limits and "wait until sent" lock.
 */
object AppAwareDispatchEngine {

    data class AppLimit(val packageName: String, val maxChars: Int)

    val KNOWN_LIMITS = mapOf(
        "com.instagram.android" to 950,
        "com.whatsapp" to 3800,
        "com.whatsapp.w4b" to 3800,
        "com.discord" to 1950,
    )

    fun limitFor(packageName: String?, userLimit: Int): Int {
        if (packageName == null) return userLimit
        return KNOWN_LIMITS[packageName] ?: userLimit
    }

    enum class SendStatus { PENDING, SENT, TIMEOUT, RETRYING }

    data class SendResult(val status: SendStatus, val attempts: Int)

    /**
     * Determine whether the input field has been cleared (message sent).
     */
    fun isSent(fieldText: String?): Boolean = fieldText.isNullOrEmpty()

    /**
     * Humanized pacing jitter in ms (1.8s-4.2s) for social apps.
     */
    fun jitterMs(): Long = (1800 + (Math.random() * 2400).toLong())
}
