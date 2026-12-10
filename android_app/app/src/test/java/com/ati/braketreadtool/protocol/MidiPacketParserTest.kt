package com.ati.braketreadtool.protocol

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class MidiPacketParserTest {

    private lateinit var parser: MidiPacketParser

    @Before
    fun setUp() {
        parser = MidiPacketParser()
    }

    private fun feed(vararg bytes: Int): List<ControlChange> =
        parser.feed(bytes.map { it.toByte() }.toByteArray())

    private val toolCc = { value: Int -> ControlChange(channel = 0, controller = 0x10, value = value) }

    // --- Whole messages ---

    @Test
    fun `complete cc in one call`() {
        assertEquals(listOf(toolCc(0x28)), feed(0xB0, 0x10, 0x28))
    }

    @Test
    fun `two complete ccs in one call`() {
        assertEquals(listOf(toolCc(10), toolCc(11)), feed(0xB0, 0x10, 10, 0xB0, 0x10, 11))
    }

    @Test
    fun `cc on another channel is reported with its channel`() {
        assertEquals(
            listOf(ControlChange(channel = 5, controller = 7, value = 99)),
            feed(0xB5, 0x07, 99)
        )
    }

    // --- Fragmentation: no boundary alignment guarantee ---

    @Test
    fun `cc split one byte then two`() {
        assertTrue(feed(0xB0).isEmpty())
        assertEquals(listOf(toolCc(0x40)), feed(0x10, 0x40))
    }

    @Test
    fun `cc split two bytes then one`() {
        assertTrue(feed(0xB0, 0x10).isEmpty())
        assertEquals(listOf(toolCc(0x40)), feed(0x40))
    }

    @Test
    fun `cc delivered byte by byte`() {
        assertTrue(feed(0xB0).isEmpty())
        assertTrue(feed(0x10).isEmpty())
        assertEquals(listOf(toolCc(0x40)), feed(0x40))
    }

    @Test
    fun `split point mid-way through a running-status message`() {
        assertEquals(listOf(toolCc(1)), feed(0xB0, 0x10, 1, 0x10))
        assertEquals(listOf(toolCc(2)), feed(2))
    }

    // --- Running status ---

    @Test
    fun `running status carries the status byte forward`() {
        assertEquals(
            listOf(toolCc(1), toolCc(2), toolCc(3)),
            feed(0xB0, 0x10, 1, 0x10, 2, 0x10, 3)
        )
    }

    @Test
    fun `running status survives a feed boundary`() {
        assertEquals(listOf(toolCc(1)), feed(0xB0, 0x10, 1))
        assertEquals(listOf(toolCc(2)), feed(0x10, 2))
    }

    // --- System Realtime bytes may appear anywhere ---

    @Test
    fun `realtime byte between messages is ignored`() {
        assertEquals(listOf(toolCc(1), toolCc(2)), feed(0xB0, 0x10, 1, 0xF8, 0x10, 2))
    }

    @Test
    fun `realtime byte inside a message does not corrupt it`() {
        assertEquals(listOf(toolCc(0x40)), feed(0xB0, 0xFE, 0x10, 0xF8, 0x40))
    }

    @Test
    fun `system reset FF cancels running status`() {
        assertEquals(listOf(toolCc(1)), feed(0xB0, 0x10, 1))
        // After FF the 0x10, 2 bytes are stray data, not a running-status CC.
        assertTrue(feed(0xFF, 0x10, 2).isEmpty())
    }

    @Test
    fun `system reset FF aborts a partial message`() {
        assertTrue(feed(0xB0, 0x10).isEmpty())
        assertTrue(feed(0xFF, 0x40).isEmpty())
        assertEquals(listOf(toolCc(5)), feed(0xB0, 0x10, 5))
    }

    @Test
    fun `system reset FF ends an open sysex`() {
        assertTrue(feed(0xF0, 1, 2, 0xFF).isEmpty())
        assertEquals(listOf(toolCc(5)), feed(0xB0, 0x10, 5))
    }

    @Test
    fun `realtime byte does not cancel running status`() {
        assertEquals(listOf(toolCc(1)), feed(0xB0, 0x10, 1))
        assertEquals(listOf(toolCc(2)), feed(0xF8, 0x10, 2))
    }

    // --- Unrelated valid MIDI traffic is skipped, not misparsed ---

    @Test
    fun `note on and note off are not reported`() {
        assertEquals(listOf(toolCc(5)), feed(0x90, 60, 100, 0x80, 60, 0, 0xB0, 0x10, 5))
    }

    @Test
    fun `one-data-byte messages do not desync the parser`() {
        // Program Change (Cx) and Channel Pressure (Dx) carry a single data byte.
        assertEquals(listOf(toolCc(5)), feed(0xC0, 42, 0xD0, 42, 0xB0, 0x10, 5))
    }

    @Test
    fun `sysex payload is skipped`() {
        assertEquals(listOf(toolCc(5)), feed(0xF0, 1, 2, 3, 0xF7, 0xB0, 0x10, 5))
    }

    @Test
    fun `sysex spanning feed calls is skipped`() {
        assertTrue(feed(0xF0, 1, 2).isEmpty())
        assertTrue(feed(3, 4).isEmpty())
        assertEquals(listOf(toolCc(5)), feed(0xF7, 0xB0, 0x10, 5))
    }

    @Test
    fun `unterminated sysex is ended by the next status byte`() {
        assertEquals(listOf(toolCc(5)), feed(0xF0, 1, 2, 0xB0, 0x10, 5))
    }

    @Test
    fun `system common cancels running status`() {
        assertEquals(listOf(toolCc(1)), feed(0xB0, 0x10, 1))
        // F3 (Song Select) cancels running status; the following data bytes are stray.
        assertTrue(feed(0xF3, 0x01, 0x10, 2).isEmpty())
    }

    @Test
    fun `stray data bytes with no status are ignored`() {
        assertTrue(feed(0x10, 0x40, 0x22).isEmpty())
        assertEquals(listOf(toolCc(5)), feed(0xB0, 0x10, 5))
    }

    // --- offset/count handling ---

    @Test
    fun `feed honors offset and count`() {
        val buffer = byteArrayOf(0x00, 0x00, 0xB0.toByte(), 0x10, 0x30, 0x7F)
        assertEquals(listOf(toolCc(0x30)), parser.feed(buffer, offset = 2, count = 3))
    }

    // --- reset ---

    @Test
    fun `reset drops partial message and running status`() {
        assertTrue(feed(0xB0, 0x10).isEmpty())
        parser.reset()
        // Without reset this 0x40 would have completed the partial CC; with reset
        // it is a stray data byte, and running status is gone too.
        assertTrue(feed(0x40, 0x10, 0x41).isEmpty())
    }

    // --- ICD end-to-end sanity: parser output feeds ToolProtocol ---

    @Test
    fun `parsed tool traffic decodes through ToolProtocol`() {
        val events = feed(0xB0, 0x10, 115, 0x10, 40, 0x10, 116, 0x10, 127)
            .mapNotNull { ToolProtocol.decodeControlChange(it.channel, it.controller, it.value) }
        assertEquals(
            listOf(
                ToolEvent.LasersOn,
                ToolEvent.Measurement(40),
                ToolEvent.LasersOff,
                ToolEvent.InvalidMeasurement,
            ),
            events
        )
    }
}
