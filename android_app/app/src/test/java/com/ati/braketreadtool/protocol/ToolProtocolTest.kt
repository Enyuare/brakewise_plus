package com.ati.braketreadtool.protocol

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class ToolProtocolTest {

    // --- Measurements: VV = 0..100, depth_mm = VV * 0.25 ---

    @Test
    fun `zero decodes to zero-depth measurement`() {
        val event = ToolProtocol.decode(0)
        assertEquals(ToolEvent.Measurement(0), event)
        assertEquals(0.0, (event as ToolEvent.Measurement).depthMm, 0.0)
    }

    @Test
    fun `one unit is a quarter millimeter`() {
        val event = ToolProtocol.decode(1) as ToolEvent.Measurement
        assertEquals(1, event.quarterMm)
        assertEquals(0.25, event.depthMm, 0.0)
    }

    @Test
    fun `full-scale 100 decodes to 25 mm`() {
        val event = ToolProtocol.decode(100) as ToolEvent.Measurement
        assertEquals(100, event.quarterMm)
        assertEquals(25.0, event.depthMm, 0.0)
    }

    @Test
    fun `mid-scale value converts exactly`() {
        val event = ToolProtocol.decode(42) as ToolEvent.Measurement
        assertEquals(10.5, event.depthMm, 0.0)
    }

    // --- Defined event values ---

    @Test
    fun `115 is lasers on`() = assertEquals(ToolEvent.LasersOn, ToolProtocol.decode(115))

    @Test
    fun `116 is lasers off`() = assertEquals(ToolEvent.LasersOff, ToolProtocol.decode(116))

    @Test
    fun `120 is capture image`() = assertEquals(ToolEvent.CaptureImage, ToolProtocol.decode(120))

    @Test
    fun `127 is invalid measurement`() =
        assertEquals(ToolEvent.InvalidMeasurement, ToolProtocol.decode(127))

    // --- Reserved: everything else in 0..127, never guessed at ---

    @Test
    fun `all undefined values decode to Reserved carrying the raw value`() {
        val defined = (0..100).toSet() + setOf(115, 116, 120, 121, 127)
        for (vv in 0..127) {
            val event = ToolProtocol.decode(vv)
            if (vv in defined) continue
            assertEquals("VV=$vv", ToolEvent.Reserved(vv), event)
        }
    }

    @Test
    fun `121 is the button menu`() =
        assertEquals(ToolEvent.ButtonMenu, ToolProtocol.decode(121))

    @Test
    fun `101 just above measurement range is reserved`() =
        assertEquals(ToolEvent.Reserved(101), ToolProtocol.decode(101))

    @Test
    fun `114 and 117 adjacent to laser events are reserved`() {
        assertEquals(ToolEvent.Reserved(114), ToolProtocol.decode(114))
        assertEquals(ToolEvent.Reserved(117), ToolProtocol.decode(117))
    }

    @Test
    fun `126 adjacent to invalid-measurement is reserved`() =
        assertEquals(ToolEvent.Reserved(126), ToolProtocol.decode(126))

    // --- Values outside 7-bit range are parser bugs, not protocol values ---

    @Test
    fun `128 throws`() {
        assertThrows(IllegalArgumentException::class.java) { ToolProtocol.decode(128) }
    }

    @Test
    fun `negative value throws`() {
        assertThrows(IllegalArgumentException::class.java) { ToolProtocol.decode(-1) }
    }

    // --- Strict channel/controller gating ---

    @Test
    fun `cc16 on channel 1 decodes`() {
        assertEquals(
            ToolEvent.Measurement(40),
            ToolProtocol.decodeControlChange(channel = 0, controller = 16, value = 40)
        )
    }

    @Test
    fun `cc16 on any other channel is not tool data`() {
        for (channel in 1..15) {
            assertNull("channel $channel", ToolProtocol.decodeControlChange(channel, 16, 40))
        }
    }

    @Test
    fun `other controllers on channel 1 are not tool data`() {
        for (controller in 0..127) {
            if (controller == 16) continue
            assertNull("CC $controller", ToolProtocol.decodeControlChange(0, controller, 40))
        }
    }
}
