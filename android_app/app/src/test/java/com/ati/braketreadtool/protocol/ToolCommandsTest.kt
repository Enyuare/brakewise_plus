package com.ati.braketreadtool.protocol

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * ICD App -> Tool: illumination LED brightness, `B0 11 VV`, `brightness_percent = VV`.
 *
 * These build the wire bytes the same way the transport does, so the encoding is
 * pinned to the ICD independently of any Android class.
 */
class ToolCommandsTest {

    private fun wireBytes(percent: Int): String {
        val vv = ToolCommands.clampLedBrightness(percent)
        val status = 0xB0 or ToolProtocol.TOOL_CHANNEL
        return "%02X %02X %02X".format(status, ToolCommands.LED_BRIGHTNESS_CC, vv)
    }

    @Test
    fun `cc number is 17`() {
        assertEquals(0x11, ToolCommands.LED_BRIGHTNESS_CC)
        assertEquals(17, ToolCommands.LED_BRIGHTNESS_CC)
    }

    // --- Exact encodings named in the ICD ---

    @Test
    fun `zero percent encodes as B0 11 00`() = assertEquals("B0 11 00", wireBytes(0))

    @Test
    fun `25 percent encodes as B0 11 19`() = assertEquals("B0 11 19", wireBytes(25))

    @Test
    fun `50 percent encodes as B0 11 32`() = assertEquals("B0 11 32", wireBytes(50))

    @Test
    fun `100 percent encodes as B0 11 64`() = assertEquals("B0 11 64", wireBytes(100))

    @Test
    fun `percent maps directly to the data byte across the whole range`() {
        for (percent in 0..100) {
            assertEquals("percent $percent", percent, ToolCommands.clampLedBrightness(percent))
        }
    }

    // --- Out-of-range callers are clamped, never sent as reserved values ---

    @Test
    fun `above 100 clamps to 100`() {
        assertEquals(100, ToolCommands.clampLedBrightness(101))
        assertEquals(100, ToolCommands.clampLedBrightness(127))
        assertEquals(100, ToolCommands.clampLedBrightness(128))
        assertEquals(100, ToolCommands.clampLedBrightness(Int.MAX_VALUE))
    }

    @Test
    fun `below zero clamps to zero`() {
        assertEquals(0, ToolCommands.clampLedBrightness(-1))
        assertEquals(0, ToolCommands.clampLedBrightness(Int.MIN_VALUE))
    }

    @Test
    fun `reserved values 101 to 127 are never transmitted`() {
        for (percent in 101..127) {
            assertEquals("percent $percent", "B0 11 64", wireBytes(percent))
        }
    }

    @Test
    fun `clamped value always fits a 7-bit MIDI data byte`() {
        for (percent in -50..200) {
            val vv = ToolCommands.clampLedBrightness(percent)
            assert(vv in 0..127) { "percent $percent produced non-7-bit value $vv" }
        }
    }

    // --- Lasers off: B0 12 VV, stateless trigger, VV unused by the tool ---

    @Test
    fun `lasers off cc is 18`() {
        assertEquals(0x12, ToolCommands.LASERS_OFF_CC)
        assertEquals(18, ToolCommands.LASERS_OFF_CC)
    }

    @Test
    fun `lasers off encodes as B0 12 00`() {
        val status = 0xB0 or ToolProtocol.TOOL_CHANNEL
        assertEquals(
            "B0 12 00",
            "%02X %02X %02X".format(
                status,
                ToolCommands.LASERS_OFF_CC,
                ToolCommands.LASERS_OFF_VALUE,
            )
        )
    }

    @Test
    fun `lasers off value is a legal 7-bit data byte`() {
        assert(ToolCommands.LASERS_OFF_VALUE in 0..127)
    }

    @Test
    fun `lasers off cc is distinct from the other commands`() {
        assert(ToolCommands.LASERS_OFF_CC != ToolCommands.LED_BRIGHTNESS_CC)
        assert(ToolCommands.LASERS_OFF_CC != ToolProtocol.TOOL_CC)
    }

    @Test
    fun `cc18 traffic is not decoded as a tool event`() {
        assertEquals(
            null,
            ToolProtocol.decodeControlChange(
                channel = ToolProtocol.TOOL_CHANNEL,
                controller = ToolCommands.LASERS_OFF_CC,
                value = ToolCommands.LASERS_OFF_VALUE,
            )
        )
    }

    // --- The reverse channel must not disturb the Tool -> App protocol ---

    @Test
    fun `led brightness cc is not the measurement cc`() {
        assertEquals(0x10, ToolProtocol.TOOL_CC)
        assert(ToolCommands.LED_BRIGHTNESS_CC != ToolProtocol.TOOL_CC)
    }

    @Test
    fun `cc17 traffic is not decoded as a tool event`() {
        // Both directions ride CC on channel 1; the receive path must still only
        // accept CC 16, so a looped-back brightness command is never a Measurement.
        assertEquals(
            null,
            ToolProtocol.decodeControlChange(
                channel = ToolProtocol.TOOL_CHANNEL,
                controller = ToolCommands.LED_BRIGHTNESS_CC,
                value = 50,
            )
        )
    }
}
