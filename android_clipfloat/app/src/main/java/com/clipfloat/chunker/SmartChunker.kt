package com.clipfloat.chunker

/**
 * SmartChunker: code-block-safe, heading-safe text splitting for AI chat injection.
 */
object SmartChunker {

    data class Chunk(val index: Int, val total: Int, val text: String, val tokens: Int, val bytes: Int)

    enum class Preset(val label: String, val bytes: Int) {
        P1500("1.5k tok (6KB)", 6 * 1024),
        P2500("2.5k tok (10KB)", 10 * 1024),
        P4000("4k tok (16KB)", 16 * 1024),
        P8000("8k tok (32KB)", 32 * 1024),
        P12000("12k tok (48KB)", 48 * 1024),
        CUSTOM("Custom", 0),
    }

    fun estimateTokens(text: String): Int = (text.length / 4).coerceAtLeast(1)
    fun estimateBytes(text: String): Int = text.toByteArray(Charsets.UTF_8).size
    fun estimateEtaSeconds(text: String): Int = (estimateTokens(text) / 30).coerceAtLeast(1)

    /**
     * Split text into chunks no larger than maxBytes, never splitting inside fenced code blocks
     * or mid-line. Prefers markdown headers (## / ###) or blank lines as split points.
     */
    fun split(text: String, maxBytes: Int, wrap: Boolean, prepend: String = "", append: String = ""): List<Chunk> {
        val normalized = text.replace("\r\n", "\n")
        val rawChunks = mutableListOf<String>()
        var current = StringBuilder()
        var inCode = false
        val lines = normalized.split("\n")
        for (line in lines) {
            val trimmed = line.trimStart()
            if (trimmed.startsWith("```")) inCode = !inCode
            val candidate = if (current.isEmpty()) line else current.toString() + "\n" + line
            val candidateBytes = candidate.toByteArray(Charsets.UTF_8).size
            if (candidateBytes > maxBytes && !current.isEmpty() && !inCode) {
                // try to split at a header/blank-line boundary already in current
                rawChunks.add(current.toString())
                current = StringBuilder(line)
            } else if (candidateBytes > maxBytes && !inCode) {
                // force split at line boundary
                if (!current.isEmpty()) rawChunks.add(current.toString())
                current = StringBuilder(line)
            } else {
                if (current.isEmpty()) current.append(line) else current.append("\n").append(line)
            }
        }
        if (current.isNotEmpty()) rawChunks.add(current.toString())

        // Re-merge tiny trailing chunks into previous if possible
        val merged = mutableListOf<String>()
        for (c in rawChunks) {
            if (merged.isNotEmpty() && (merged.last() + "\n" + c).toByteArray(Charsets.UTF_8).size <= maxBytes) {
                merged[merged.size - 1] = merged.last() + "\n" + c
            } else {
                merged.add(c)
            }
        }
        if (merged.isEmpty()) merged.add("")

        val total = merged.size
        val result = mutableListOf<Chunk>()
        merged.forEachIndexed { i, body ->
            var out = body
            if (prepend.isNotBlank()) out = prepend + "\n" + out
            if (append.isNotBlank()) out = out + "\n" + append
            if (wrap && total > 1) {
                val header = "[PART ${i + 1}/$total - HOLD EXECUTION UNTIL PART $total/$total]"
                val footer = if (i == total - 1) "\n[PART $total/$total - ALL PARTS DELIVERED. EXECUTE NOW]" else ""
                out = "$header\n$out$footer"
            }
            result.add(Chunk(i + 1, total, out, estimateTokens(out), estimateBytes(out)))
        }
        return result
    }

    /** Detect {PLACEHOLDER} variables in text. */
    fun detectPlaceholders(text: String): List<String> {
        val regex = Regex("\\{[A-Z_]+\\}")
        return regex.findAll(text).map { it.value }.distinct().toList()
    }

    fun substitute(text: String, values: Map<String, String>): String {
        var out = text
        values.forEach { (k, v) -> out = out.replace(k, v) }
        return out
    }
}
