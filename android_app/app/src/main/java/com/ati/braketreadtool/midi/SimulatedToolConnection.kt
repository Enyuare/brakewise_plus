package com.ati.braketreadtool.midi

import com.ati.braketreadtool.protocol.MidiPacketParser
import com.ati.braketreadtool.protocol.ToolCommands
import com.ati.braketreadtool.protocol.ToolEvent
import com.ati.braketreadtool.protocol.ToolProtocol
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Hardware-free [ToolEventSource] for developing and demonstrating the app
 * without the tool attached.
 *
 * Fidelity matters here: instead of fabricating [ToolEvent]s directly, the
 * simulator synthesizes the exact ICD wire bytes (`B0 10 VV`, fragmented and
 * with running status, like real USB MIDI traffic) and pushes them through the
 * SAME [MidiPacketParser] + [ToolProtocol] path the real connection uses. The
 * ViewModel/UI cannot tell the difference, and the full pipeline is exercised.
 */
class SimulatedToolConnection(
    private val scope: CoroutineScope,
    private val tickMillis: Long = 400L,
) : ToolEventSource {

    override val sourceName: String get() = "Simulator"

    private val parser = MidiPacketParser()
    private var job: Job? = null

    private val _connectionState = MutableStateFlow<ConnectionState>(ConnectionState.Disconnected)
    override val connectionState = _connectionState.asStateFlow()

    private val _events = MutableSharedFlow<ToolEvent>(extraBufferCapacity = 256)
    override val events = _events.asSharedFlow()

    private val _unexpectedTraffic = MutableSharedFlow<UnexpectedMidi>(extraBufferCapacity = 64)
    override val unexpectedTraffic = _unexpectedTraffic.asSharedFlow()

    override fun start() {
        if (job != null) return
        parser.reset()
        // Must be cleared together with the parser: after reset() the parser has
        // no running status, so the first message must carry its B0 status byte
        // again or every subsequent byte is dropped as stray data.
        sentStatusByte = false
        _connectionState.value = ConnectionState.DeviceDetected(SIMULATED_NAME)
        job = scope.launch {
            delay(tickMillis)
            _connectionState.value = ConnectionState.PortOpen(SIMULATED_NAME, "rx: simulated, tx: simulated")
            while (true) {
                for (vv in SCRIPT) {
                    delay(tickMillis)
                    // Emit as split wire bytes with running status after the
                    // first message, mimicking real unaligned USB MIDI delivery.
                    emitWireBytes(vv)
                }
            }
        }
    }

    override fun stop() {
        job?.cancel()
        job = null
        _connectionState.value = ConnectionState.Disconnected
    }

    /** Last value passed to [setLedBrightness], for tests and UI diagnostics. */
    var lastLedBrightness: Int? = null
        private set

    /** Last value sent with the camera select command, for tests and UI diagnostics. */
    var lastCameraSelect: Int? = null
        private set

    /** Number of lasers-off requests received, for tests and UI diagnostics. */
    var lasersOffRequests: Int = 0
        private set

    override fun sendControlChange(controller: Int, value: Int): Boolean {
        require(controller in 0..127 && value in 0..127) {
            "MIDI data bytes must be 7-bit: controller=$controller value=$value"
        }
        // No tool on the other end, so record what would have gone out on the
        // wire instead of transmitting it.
        if (controller == ToolCommands.LED_BRIGHTNESS_CC) lastLedBrightness = value
        if (controller == ToolCommands.CAMERA_SELECT_CC) lastCameraSelect = value
        if (controller == ToolCommands.LASERS_OFF_CC) {
            lasersOffRequests++
            // A real tool would answer with a Lasers OFF event; mirror that so
            // the simulator exercises the same round trip as hardware.
            emitWireBytes(ToolProtocol.LASERS_OFF)
        }
        _sentCommands.tryEmit(
            "TX B0 %02X %02X".format(controller, value) + when (controller) {
                ToolCommands.LED_BRIGHTNESS_CC -> " (LED $value%)"
                ToolCommands.LASERS_OFF_CC -> " (lasers off)"
                ToolCommands.CAMERA_SELECT_CC -> if (value == 0) " (front camera)" else " (side camera)"
                else -> ""
            }
        )
        return true
    }

    private val _sentCommands = MutableSharedFlow<String>(extraBufferCapacity = 64)

    /** Human-readable log of commands the app tried to send. */
    val sentCommands = _sentCommands.asSharedFlow()

    private var sentStatusByte = false

    private fun emitWireBytes(vv: Int) {
        val bytes = if (sentStatusByte) {
            byteArrayOf(ToolProtocol.TOOL_CC.toByte(), vv.toByte()) // running status
        } else {
            sentStatusByte = true
            byteArrayOf(0xB0.toByte(), ToolProtocol.TOOL_CC.toByte(), vv.toByte())
        }
        // Feed in two fragments to keep the no-alignment path exercised.
        val split = bytes.size / 2
        process(bytes, 0, split)
        process(bytes, split, bytes.size - split)
    }

    private fun process(bytes: ByteArray, offset: Int, count: Int) {
        for (cc in parser.feed(bytes, offset, count)) {
            val event = ToolProtocol.decodeControlChange(cc.channel, cc.controller, cc.value)
            if (event != null) {
                val state = _connectionState.value
                if (state is ConnectionState.PortOpen) {
                    _connectionState.value = ConnectionState.ReceivingData(state.deviceName, state.portInfo)
                }
                _events.tryEmit(event)
            } else {
                _unexpectedTraffic.tryEmit(UnexpectedMidi(cc.channel, cc.controller, cc.value))
            }
        }
    }

    companion object {
        private const val SIMULATED_NAME = "Break Tread Tool (simulated)"

        /**
         * ICD-conformant demo sequence: lasers on, a sweep of valid depths
         * (VV=0..100 => 0.00..25.00 mm), an invalid measurement, a capture
         * event, a reserved value (to exercise the log-and-ignore path), then
         * lasers off.
         */
        private val SCRIPT: List<Int> = buildList {
            add(ToolProtocol.LASERS_ON)
            addAll(listOf(12, 20, 28, 34, 40, 47, 55, 64, 72, 80, 88, 100))
            add(ToolProtocol.INVALID_MEASUREMENT)
            add(31)
            add(ToolProtocol.CAPTURE_IMAGE)
            add(110) // RESERVED under the ICD — must be logged and ignored
            add(ToolProtocol.LASERS_OFF)
        }
    }
}
