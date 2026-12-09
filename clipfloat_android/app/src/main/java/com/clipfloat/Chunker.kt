package com.clipfloat

/**
 * Token-aware, code-block-aware, line-safe chunking.
 *
 * Rules:
 *  1. A line is never split.
 *  2. A fenced code block (``` or ~~~) is never split, unless that single block is larger
 *     than the chunk size. In that case it is cut between lines only.
 *  3. Where a cut is needed, the best place is chosen: before a markdown heading, then after a
 *     blank line or after a closed code block, then any line boundary.
 *  4. A single line larger than the limit stays whole in its own chunk.
 *
 * The limit counts UTF-8 bytes of the content. Wrapper headers are added on top of it.
 */
object Chunker {

    private val cache = HashMap<String, IntArray>()

    /** Estimated tokens: characters divided by 4, rounded up. */
    fun tokens(chars: Int): Int = (chars + 3) / 4

    /** Cached exclusive chunk end offsets for a clip at a chunk size in KB. */
    fun bounds(id: String, text: String, kb: Int): IntArray {
        return synchronized(cache) {
            if (cache.size > 64) cache.clear()
            val key = "$id:$kb"
            val hit = cache[key]
            if (hit != null) {
                hit
            } else {
                val fresh = boundaries(text, kb * 1024)
                cache[key] = fresh
                fresh
            }
        }
    }

    fun forget(id: String) {
        synchronized(cache) {
            val iter = cache.keys.iterator()
            while (iter.hasNext()) {
                if (iter.next().startsWith("$id:")) iter.remove()
            }
        }
    }

    fun boundaries(text: String, limitBytes: Int): IntArray {
        val n = text.length
        if (n == 0) return IntArray(0)

        var count = 0
        for (ch in text) if (ch == '\n') count++
        if (text[n - 1] != '\n') count++

        val start = IntArray(count + 1)
        val bytes = IntArray(count)
        val prio = IntArray(count)

        var pos = 0
        var k = 0
        var inFence = false
        var prevBlank = false
        var prevClosedFence = false
        while (pos < n) {
            val nl = text.indexOf('\n', pos)
            val e = if (nl == -1) n else nl + 1
            start[k] = pos
            bytes[k] = utf8Length(text, pos, e)

            var f = pos
            while (f < e && (text[f] == ' ' || text[f] == '\t')) f++
            val isFence = text.startsWith("```", f) || text.startsWith("~~~", f)
            val level = if (inFence) 0 else headingLevel(text, pos, e)

            prio[k] = when {
                inFence -> 0
                level in 1..3 -> 3
                level in 4..6 -> 2
                prevBlank || prevClosedFence -> 2
                else -> 1
            }

            val closes = inFence && isFence
            if (isFence) inFence = !inFence
            prevClosedFence = closes
            prevBlank = !isFence && isBlank(text, pos, e)
            pos = e
            k++
        }
        start[count] = n

        val cum = IntArray(count + 1)
        for (i in 0 until count) cum[i + 1] = cum[i] + bytes[i]

        val ends = ArrayList<Int>()
        val minFill = limitBytes * 2 / 5
        var s = 0
        while (s < count) {
            var sum = 0
            var j = s
            while (j < count && (j == s || sum + bytes[j] <= limitBytes)) {
                sum += bytes[j]
                j++
            }
            if (j >= count) {
                ends.add(n)
                break
            }
            // j is the first line that does not fit. Choose where to cut in (s, j].
            var best = j
            var bestScore = -1
            var c = j
            while (c > s) {
                val size = cum[c] - cum[s]
                val p = prio[c]
                val score = if (p >= 2 && size >= minFill) 10 + p else if (p >= 1) 1 else 0
                if (score > bestScore) {
                    best = c
                    bestScore = score
                }
                c--
            }
            ends.add(start[best])
            s = best
        }
        return ends.toIntArray()
    }

    fun slice(text: String, ends: IntArray, index: Int): String =
        text.substring(start(ends, index), ends[index])

    fun start(ends: IntArray, index: Int): Int = if (index == 0) 0 else ends[index - 1]

    /**
     * Builds what is sent for one part. With wrap on and more than one part, the AI handshake
     * header is prepended. The append instruction goes at the end of the last part.
     */
    fun payload(text: String, ends: IntArray, index: Int, wrap: Boolean, append: String): String {
        val n = ends.size
        val body = slice(text, ends, index)
        val sb = StringBuilder(body.length + append.length + 128)
        if (wrap && n > 1) {
            if (index < n - 1) {
                sb.append("[PART ").append(index + 1).append('/').append(n)
                    .append(" - HOLD EXECUTION UNTIL PART ").append(n).append('/').append(n).append("]\n\n")
            } else {
                sb.append("[PART ").append(n).append('/').append(n)
                    .append(" - ALL PARTS DELIVERED. EXECUTE NOW]\n\n")
            }
        }
        sb.append(body)
        if (index == n - 1 && append.isNotBlank()) {
            if (!body.endsWith("\n")) sb.append('\n')
            sb.append('\n').append(append.trim())
        }
        return sb.toString()
    }

    /** 0 when the line is not a markdown heading, otherwise the level 1 to 6. */
    private fun headingLevel(s: String, pos: Int, end: Int): Int {
        var i = pos
        var spaces = 0
        while (i < end && s[i] == ' ' && spaces < 4) {
            i++
            spaces++
        }
        if (spaces > 3 || i >= end || s[i] != '#') return 0
        var level = 0
        while (i < end && s[i] == '#') {
            level++
            i++
        }
        if (level > 6) return 0
        if (i >= end) return level
        val c = s[i]
        return if (c == ' ' || c == '\t' || c == '\n' || c == '\r') level else 0
    }

    private fun isBlank(s: String, pos: Int, end: Int): Boolean {
        for (i in pos until end) if (!s[i].isWhitespace()) return false
        return true
    }

    private fun utf8Length(s: String, start: Int, end: Int): Int {
        var bytes = 0
        var i = start
        while (i < end) {
            val c = s[i]
            val code = c.code
            if (code < 0x80) {
                bytes += 1
            } else if (code < 0x800) {
                bytes += 2
            } else if (Character.isHighSurrogate(c) && i + 1 < end && Character.isLowSurrogate(s[i + 1])) {
                bytes += 4
                i++
            } else {
                bytes += 3
            }
            i++
        }
        return bytes
    }
}
