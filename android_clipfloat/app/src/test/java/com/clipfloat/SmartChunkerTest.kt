package com.clipfloat

import com.clipfloat.chunker.SmartChunker
import com.clipfloat.watcher.FreebuffReplyWatcher
import com.clipfloat.dispatch.AppAwareDispatchEngine
import org.junit.Assert.*
import org.junit.Test

class SmartChunkerTest {
    @Test
    fun codeBlockPreserved() {
        val text = "Intro\n```\ncode line 1\ncode line 2\n```\nOutro"
        val chunks = SmartChunker.split(text, 1024, false)
        assertEquals(1, chunks.size)
        assertTrue(chunks[0].text.contains("```"))
    }

    @Test
    fun placeholdersDetected() {
        val text = "Hello {NAME} in {ZONE}"
        val ph = SmartChunker.detectPlaceholders(text)
        assertEquals(listOf("{NAME}", "{ZONE}"), ph)
    }

    @Test
    fun substitutionWorks() {
        val text = "Hi {NAME}"
        assertEquals("Hi Buffy", SmartChunker.substitute(text, mapOf("{NAME}" to "Buffy")))
    }

    @Test
    fun appLimitSwitching() {
        assertEquals(950, AppAwareDispatchEngine.limitFor("com.instagram.android", 4096))
        assertEquals(3800, AppAwareDispatchEngine.limitFor("com.whatsapp", 4096))
        assertEquals(4096, AppAwareDispatchEngine.limitFor("com.unknown.app", 4096))
    }

    @Test
    fun guardBlocksRateLimit() {
        val r = FreebuffReplyWatcher.checkReply("Sorry, rate limit reached. Please try later.", 10)
        assertFalse(r.ok)
    }

    @Test
    fun guardAcceptsGoodReply() {
        val r = FreebuffReplyWatcher.checkReply("a".repeat(150), 120)
        assertTrue(r.ok)
    }

    @Test
    fun hashDeterministic() {
        assertEquals(FreebuffReplyWatcher.hashReply("hello"), FreebuffReplyWatcher.hashReply("hello"))
    }
}
