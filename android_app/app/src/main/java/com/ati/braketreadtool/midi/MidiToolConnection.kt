package com.ati.braketreadtool.midi

import android.content.Context
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiInputPort
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.ati.braketreadtool.protocol.MidiPacketParser
import com.ati.braketreadtool.protocol.ToolTelemetry
import com.ati.braketreadtool.protocol.ToolProtocol
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Real USB MIDI implementation of [ToolEventSource] using android.media.midi.
 *
 * Port naming is from the DEVICE's perspective: we receive tool data on the
 * device's OUTPUT port and transmit on its INPUT port.
 *
 * Device matching: product-string match is used during prototyping because the
 * firmware's USB VID/PID are not final (see docs/ICD.md open questions). Both
 * the current firmware spelling "Break Tread Tool" and the corrected "Brake
 * Tread Tool" are recognized so a firmware-side spelling fix cannot silently
 * break the app. Once VID/PID are finalized, identification should move to the
 * most stable identifiers available.
 */
class MidiToolConnection(context: Context) : ToolEventSource {

    override val sourceName: String get() = "USB MIDI"

    private val midiManager =
        context.applicationContext.getSystemService(Context.MIDI_SERVICE) as MidiManager?

    private val hasUsbHost = context.packageManager
        .hasSystemFeature(android.content.pm.PackageManager.FEATURE_USB_HOST)

    private val handler = Handler(Looper.getMainLooper())

    // feed() runs on the MIDI transport thread while reset() runs on the main
    // looper (open/close paths); the lock gives reset() a happens-before edge
    // so stale running-status state can't survive a reconnect.
    private val parserLock = Any()
    private val parser = MidiPacketParser(onSysEx = ::onSysEx)

    private val _telemetry = MutableSharedFlow<ToolTelemetry>(
        extraBufferCapacity = EVENT_BUFFER,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )
    override val telemetry = _telemetry.asSharedFlow()

    /** Runs on the MIDI transport thread, inside parser.feed(). */
    private fun onSysEx(body: ByteArray) {
        val t = ToolTelemetry.fromSysEx(body) ?: return
        markReceiving()
        _telemetry.tryEmit(t)
    }

    private val _connectionState = MutableStateFlow<ConnectionState>(ConnectionState.Disconnected)
    override val connectionState = _connectionState.asStateFlow()

    private val _events = MutableSharedFlow<com.ati.braketreadtool.protocol.ToolEvent>(
        extraBufferCapacity = EVENT_BUFFER,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )
    override val events = _events.asSharedFlow()

    private val _unexpectedTraffic = MutableSharedFlow<UnexpectedMidi>(
        extraBufferCapacity = EVENT_BUFFER,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )
    override val unexpectedTraffic = _unexpectedTraffic.asSharedFlow()

    private var started = false
    private var currentInfo: MidiDeviceInfo? = null
    private var device: MidiDevice? = null
    private var receivePort: MidiOutputPort? = null // device's OUTPUT -> we receive
    private var sendPort: MidiInputPort? = null // device's INPUT -> we send

    private val deviceCallback = object : MidiManager.DeviceCallback() {
        override fun onDeviceAdded(info: MidiDeviceInfo) {
            if (currentInfo == null && matchesTool(info)) connectTo(info)
        }

        override fun onDeviceRemoved(info: MidiDeviceInfo) {
            if (info.id == currentInfo?.id) {
                Log.i(TAG, "Tool device removed")
                closeDevice()
                // The tool may reappear immediately (cable bounce) or another
                // matching device may already be present.
                scanForTool()
            }
        }
    }

    override fun start() {
        val manager = midiManager
        if (manager == null) {
            Log.w(TAG, "No MidiManager — device lacks android.software.midi")
            _connectionState.value =
                ConnectionState.Unsupported("Device lacks android.software.midi")
            return
        }
        if (!hasUsbHost) {
            // A MIDI service without USB host still can't reach the USB-C tool.
            Log.w(TAG, "Device lacks android.hardware.usb.host — tool cannot attach")
            _connectionState.value =
                ConnectionState.Unsupported("Device lacks android.hardware.usb.host")
            return
        }
        if (started) return
        started = true
        // The (callback, handler) overload is deprecated in API 33 in favor of an
        // Executor variant, but it is the only one available at minSdk 24.
        @Suppress("DEPRECATION")
        manager.registerDeviceCallback(deviceCallback, handler)
        scanForTool()
    }

    override fun stop() {
        if (!started) return
        started = false
        midiManager?.unregisterDeviceCallback(deviceCallback)
        closeDevice()
    }

    override fun sendControlChange(controller: Int, value: Int): Boolean {
        require(controller in 0..127 && value in 0..127) {
            "MIDI data bytes must be 7-bit: controller=$controller value=$value"
        }
        val port = sendPort ?: return false
        return try {
            val msg = byteArrayOf(
                (0xB0 or ToolProtocol.TOOL_CHANNEL).toByte(),
                controller.toByte(),
                value.toByte(),
            )
            port.send(msg, 0, msg.size)
            true
        } catch (e: java.io.IOException) {
            Log.w(TAG, "sendControlChange failed", e)
            false
        }
    }

    private fun scanForTool() {
        val manager = midiManager ?: return
        @Suppress("DEPRECATION")
        val match = manager.devices.firstOrNull(::matchesTool)
        if (match != null) connectTo(match) else _connectionState.value = ConnectionState.Disconnected
    }

    private fun connectTo(info: MidiDeviceInfo) {
        val manager = midiManager ?: return
        currentInfo = info
        val name = displayName(info)
        _connectionState.value = ConnectionState.DeviceDetected(name)
        Log.i(TAG, "Opening tool device: $name (ports out=${info.outputPortCount} in=${info.inputPortCount})")
        manager.openDevice(info, { opened ->
            if (opened == null) {
                Log.w(TAG, "openDevice returned null for $name")
                currentInfo = null
                _connectionState.value = ConnectionState.Disconnected
                return@openDevice
            }
            if (currentInfo?.id != info.id) { // stop() or removal raced the open
                opened.close()
                return@openDevice
            }
            device = opened
            openPorts(opened, info, name)
        }, handler)
    }

    private fun openPorts(opened: MidiDevice, info: MidiDeviceInfo, name: String) {
        if (info.outputPortCount == 0) {
            Log.w(TAG, "Tool device has no OUTPUT port — cannot receive; check firmware descriptors")
            _connectionState.value = ConnectionState.DeviceDetected(name)
            return
        }
        synchronized(parserLock) { parser.reset() }
        val rx = opened.openOutputPort(0)
        if (rx == null) {
            Log.w(TAG, "openOutputPort(0) failed for $name")
            _connectionState.value = ConnectionState.DeviceDetected(name)
            return
        }
        rx.connect(receiver)
        receivePort = rx

        // Send path is best-effort: reception must not depend on it.
        if (info.inputPortCount > 0) {
            sendPort = opened.openInputPort(0)
            if (sendPort == null) Log.w(TAG, "openInputPort(0) failed — App->Tool path unavailable")
        } else {
            Log.i(TAG, "Device exposes no INPUT port; App->Tool path unavailable")
        }

        val portInfo = "rx: output[0]" + if (sendPort != null) ", tx: input[0]" else ", tx: none"
        _connectionState.value = ConnectionState.PortOpen(name, portInfo)
    }

    private val receiver = object : MidiReceiver() {
        override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
            // Called on a MIDI transport thread; tryEmit is thread-safe and the
            // flows drop-oldest rather than block the transport.
            val ccs = synchronized(parserLock) { parser.feed(msg, offset, count) }
            for (cc in ccs) {
                val event = ToolProtocol.decodeControlChange(cc.channel, cc.controller, cc.value)
                if (event != null) {
                    markReceiving()
                    _events.tryEmit(event)
                } else {
                    _unexpectedTraffic.tryEmit(UnexpectedMidi(cc.channel, cc.controller, cc.value))
                }
            }
        }
    }

    private fun markReceiving() {
        val state = _connectionState.value
        if (state is ConnectionState.PortOpen) {
            _connectionState.value = ConnectionState.ReceivingData(state.deviceName, state.portInfo)
        }
    }

    private fun closeDevice() {
        try {
            receivePort?.close()
            sendPort?.close()
            device?.close()
        } catch (e: java.io.IOException) {
            Log.w(TAG, "Error closing MIDI device", e)
        }
        receivePort = null
        sendPort = null
        device = null
        currentInfo = null
        synchronized(parserLock) { parser.reset() }
        _connectionState.value = ConnectionState.Disconnected
    }

    private fun matchesTool(info: MidiDeviceInfo): Boolean {
        val props = info.properties
        val candidates = listOfNotNull(
            props.getString(MidiDeviceInfo.PROPERTY_PRODUCT),
            props.getString(MidiDeviceInfo.PROPERTY_NAME),
        )
        return candidates.any { name ->
            KNOWN_PRODUCT_STRINGS.any { it.equals(name.trim(), ignoreCase = true) }
        }
    }

    private fun displayName(info: MidiDeviceInfo): String =
        info.properties.getString(MidiDeviceInfo.PROPERTY_PRODUCT)
            ?: info.properties.getString(MidiDeviceInfo.PROPERTY_NAME)
            ?: "MIDI device #${info.id}"

    companion object {
        private const val TAG = "MidiToolConnection"
        private const val EVENT_BUFFER = 256

        /**
         * Current firmware reports "Break Tread Tool" (sic). The corrected
         * spelling is also accepted so a firmware fix cannot strand the app.
         * TODO(ICD-open-question #6/#7): switch to VID/PID once finalized.
         */
        val KNOWN_PRODUCT_STRINGS = listOf("BrakeWise Plus Tool", "Break Tread Tool", "Brake Tread Tool")
    }
}
