package com.ati.braketreadtool.protocol

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TelemetryTest {

    private fun septets(value: Long, n: Int) = (0 until n).map { ((value shr (7 * it)) and 0x7F).toInt() }

    /** Builds F0 7D 42 60 <35 bytes> F7 the way the firmware does. */
    private fun telemetryFrame(ts: Long, counts: Int, um: Int, camera: Int, flags: Int): ByteArray {
        val body = mutableListOf(0xF0, 0x7D, 0x42, 0x60)
        body += septets(ts, 5)
        body += septets(counts.toLong() and 0xFFFFFFFFL, 5)
        body += septets(um.toLong() and 0xFFFFFFFFL, 5)
        repeat(6) { body += septets(0, 3) } // accel + gyro
        body += camera
        body += flags
        body += 0xF7
        return ByteArray(body.size) { body[it].toByte() }
    }

    @Test
    fun decodesDepthFromSplitStream() {
        val got = mutableListOf<ToolTelemetry>()
        val parser = MidiPacketParser { ToolTelemetry.fromSysEx(it)?.let(got::add) }
        val frame = telemetryFrame(ts = 123456, counts = 515, um = 13310, camera = 1, flags = 0x0D)
        // Android may split a message anywhere; also interleave a CC and a clock tick.
        val ccs = parser.feed(frame, 0, 10) +
            parser.feed(byteArrayOf(0xF8.toByte()), 0, 1) +
            parser.feed(frame, 10, frame.size - 10) +
            parser.feed(byteArrayOf(0xB0.toByte(), 16, 120))
        assertEquals(1, got.size)
        assertEquals(13310, got[0].depthUm)
        assertEquals(13.31, got[0].depthMm, 1e-9)
        assertEquals(515, got[0].depthCounts)
        assertEquals(123456L, got[0].timestampMs)
        assertEquals(1, got[0].camera)
        assertEquals(0x0D, got[0].flags)
        assertEquals(listOf(ControlChange(0, 16, 120)), ccs)
    }

    @Test
    fun negativeDepthSignExtends() {
        val got = mutableListOf<ToolTelemetry>()
        val parser = MidiPacketParser { ToolTelemetry.fromSysEx(it)?.let(got::add) }
        parser.feed(telemetryFrame(ts = 1, counts = -3, um = -78, camera = 0, flags = 0))
        assertEquals(-78, got.single().depthUm)
        assertEquals(-3, got.single().depthCounts)
    }

    @Test
    fun ignoresOtherSysEx() {
        assertNull(ToolTelemetry.fromSysEx(byteArrayOf(0x7D, 0x42, 0x61) + ByteArray(40)))
        assertNull(ToolTelemetry.fromSysEx(byteArrayOf(0x7D, 0x42, 0x60, 1, 2)))
    }
}
