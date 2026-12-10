package com.ati.braketreadtool.protocol

/**
 * A Control Change message extracted from the raw MIDI byte stream.
 * [channel] is zero-based (status-byte nibble): the ICD's "channel 1" is 0.
 */
data class ControlChange(val channel: Int, val controller: Int, val value: Int)

/**
 * Stateful MIDI 1.0 byte-stream parser, scoped to this app's needs: it reliably
 * extracts Control Change messages and safely skips all other valid MIDI traffic.
 * It is NOT a general-purpose MIDI stack — Android's MIDI API is the transport.
 *
 * Android delivers MIDI bytes with no message-boundary alignment guarantee, so a
 * three-byte CC may arrive split across any number of [feed] calls. This parser
 * therefore:
 *  - buffers partial messages across calls,
 *  - handles running status (status byte omitted on repeat messages),
 *  - tolerates System Realtime bytes (F8..FF) interleaved anywhere, even inside
 *    a message, without disturbing parser state,
 *  - skips SysEx (F0..F7) and other System Common messages, which also cancel
 *    running status per the MIDI spec,
 *  - ignores stray data bytes that arrive with no active status.
 *
 * Complete SysEx messages (F0 … F7) are additionally handed to [onSysEx], if
 * given, as the bytes between F0 and F7 — that is how BrakeWise Plus tools send
 * telemetry (live tread depth). An unterminated SysEx is dropped.
 *
 * Pure Kotlin, no Android dependencies.
 */
class MidiPacketParser(private val onSysEx: ((ByteArray) -> Unit)? = null) {

    private var runningStatus = 0 // 0 = none
    private var data1 = -1
    private var inSysEx = false
    private val sysEx = java.io.ByteArrayOutputStream(64)
    private var sysExOverflow = false

    /**
     * Consumes [count] bytes of [data] starting at [offset] and returns every
     * complete Control Change message they finish. Non-CC messages are parsed
     * past but never returned.
     */
    fun feed(data: ByteArray, offset: Int = 0, count: Int = data.size - offset): List<ControlChange> {
        val out = ArrayList<ControlChange>(0)
        for (i in offset until offset + count) {
            val b = data[i].toInt() and 0xFF
            when {
                b >= 0xF8 -> {
                    // System Realtime: may appear anywhere, including mid-message,
                    // and must not disturb running status or a partial message —
                    // EXCEPT System Reset (FF), which per MIDI 1.0 returns the
                    // receiver to power-up state: running status, any partial
                    // message and any open SysEx are discarded.
                    if (b == 0xFF) reset()
                }
                b >= 0xF0 -> {
                    // System Common (incl. SysEx start F0 and EOX F7): cancels
                    // running status; any partial channel message is abandoned.
                    if (b == 0xF7 && inSysEx && !sysExOverflow) {
                        onSysEx?.invoke(sysEx.toByteArray())
                    }
                    inSysEx = b == 0xF0
                    sysEx.reset()
                    sysExOverflow = false
                    runningStatus = 0
                    data1 = -1
                }
                b >= 0x80 -> {
                    // Channel status byte: starts a new message, ends any SysEx
                    // (a new status implicitly terminates an unterminated SysEx).
                    inSysEx = false
                    runningStatus = b
                    data1 = -1
                }
                else -> {
                    // Data byte (0..127)
                    if (inSysEx) {
                        if (onSysEx != null && !sysExOverflow) {
                            if (sysEx.size() < MAX_SYSEX) sysEx.write(b) else sysExOverflow = true
                        }
                    } else if (runningStatus == 0) {
                        // Stray data with no active status: skip.
                    } else if (twoDataBytes(runningStatus)) {
                        if (data1 < 0) {
                            data1 = b
                        } else {
                            emitIfControlChange(runningStatus, data1, b, out)
                            data1 = -1 // running status stays active for the next message
                        }
                    } else {
                        // One-data-byte message (Program Change / Channel Pressure):
                        // complete here; nothing to emit since it is never a CC.
                    }
                }
            }
        }
        return out
    }

    /** Drops any partial message and running status, e.g. on port reconnect. */
    fun reset() {
        runningStatus = 0
        data1 = -1
        inSysEx = false
        sysEx.reset()
        sysExOverflow = false
    }

    private companion object {
        const val MAX_SYSEX = 512
    }

    private fun twoDataBytes(status: Int): Boolean {
        // Program Change (Cx) and Channel Pressure (Dx) carry one data byte;
        // all other channel messages carry two.
        val type = status and 0xF0
        return type != 0xC0 && type != 0xD0
    }

    private fun emitIfControlChange(status: Int, d1: Int, d2: Int, out: MutableList<ControlChange>) {
        if (status and 0xF0 == 0xB0) {
            out.add(ControlChange(channel = status and 0x0F, controller = d1, value = d2))
        }
    }
}
