package com.clipfloat.watcher

/**
 * FreebuffReplyWatcher: anti-BS shield for AI reply monitoring.
 */
object FreebuffReplyWatcher {

    val FAILURE_TRIGGERS = listOf(
        "rate limit", "1 hour limit", "session expired", "could not", "permission denied",
        "fatal error", "which option do you prefer", "please clarify"
    )

    data class GuardResult(val ok: Boolean, val reason: String)

    fun checkReply(reply: String, minLength: Int = 120, customBlock: List<String> = emptyList()): GuardResult {
        val lower = reply.lowercase()
        for (t in FAILURE_TRIGGERS) {
            if (lower.contains(t)) return GuardResult(false, "failure trigger: $t")
        }
        for (r in customBlock) {
            if (lower.contains(r.lowercase())) return GuardResult(false, "custom block: $r")
        }
        if (reply.length < minLength) return GuardResult(false, "too short (${reply.length} < $minLength)")
        return GuardResult(true, "ok")
    }

    fun isGenerationComplete(stopGeneratingVisible: Boolean, lastLength: Int, currentLength: Int, stableMs: Long, thresholdMs: Long = 4500): Boolean {
        return !stopGeneratingVisible && lastLength == currentLength && stableMs >= thresholdMs
    }

    fun hashReply(reply: String): String {
        val md = java.security.MessageDigest.getInstance("SHA-256")
        return md.digest(reply.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
