package com.ati.braketreadtool.midi

import com.ati.braketreadtool.protocol.ButtonMenuChoice
import com.ati.braketreadtool.protocol.ToolCamera
import com.ati.braketreadtool.protocol.ToolCommands
import com.ati.braketreadtool.protocol.ToolEvent
import com.ati.braketreadtool.protocol.ToolTelemetry
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Connection state, modeled in deliberately separate stages because the ICD
 * defines no heartbeat: Android enumerating the device, opening its ports, and
 * actually observing tool traffic are three different facts, and none of them
 * proves the next. "ReceivingData" only means at least one decoded tool event
 * has arrived since the ports opened — it is NOT a liveness guarantee.
 */
sealed interface ConnectionState {
    /**
     * This device can never connect to the tool (missing android.software.midi
     * or android.hardware.usb.host). Distinct from [Disconnected] so the UI
     * doesn't send a technician cable-swapping on an unsupported tablet.
     */
    data class Unsupported(val reason: String) : ConnectionState

    /** No matching MIDI device enumerated. */
    data object Disconnected : ConnectionState

    /** A matching device is enumerated but its ports are not open (yet). */
    data class DeviceDetected(val deviceName: String) : ConnectionState

    /** Ports opened successfully; no tool traffic observed yet. */
    data class PortOpen(val deviceName: String, val portInfo: String) : ConnectionState

    /** At least one decoded tool event has been received since ports opened. */
    data class ReceivingData(val deviceName: String, val portInfo: String) : ConnectionState
}

/**
 * MIDI traffic that reached us but is not tool data under the ICD's strict rule
 * (only CC 16 on channel 1 is tool data). Surfaced for firmware bring-up
 * diagnostics, never decoded into events.
 */
data class UnexpectedMidi(val channel: Int, val controller: Int, val value: Int) {
    override fun toString(): String =
        "CC ch=${channel + 1} ctrl=$controller val=$value (not tool data)"
}

/**
 * Source of decoded tool events. The ViewModel/UI depend only on this interface,
 * so the real MIDI connection and the simulator are interchangeable.
 */
interface ToolEventSource {

    /**
     * Live telemetry (tread depth) from BrakeWise Plus tools, SysEx `0x60`.
     * Tools without it simply never emit.
     */
    val telemetry: Flow<ToolTelemetry> get() = emptyFlow()

    /** Human-readable label for diagnostics ("USB MIDI" vs "Simulator"). */
    val sourceName: String

    val connectionState: StateFlow<ConnectionState>

    /** Decoded ICD events, including Reserved values (for logging). */
    val events: SharedFlow<ToolEvent>

    /** Non-tool CC traffic seen on the wire, for diagnostics only. */
    val unexpectedTraffic: SharedFlow<UnexpectedMidi>

    fun start()

    fun stop()

    /**
     * App -> Tool transmit path. Callers should prefer the named commands below;
     * this stays available for commands the ICD adds later.
     *
     * @return true if the message was handed to the transport.
     */
    fun sendControlChange(controller: Int, value: Int): Boolean

    /**
     * Sets the tool's illumination LED brightness (ICD: `B0 11 VV`, VV = percent).
     * [percent] is clamped to the ICD's 0..100 range, so reserved values 101..127
     * are never transmitted.
     *
     * @return true if the message was handed to the transport.
     */
    fun setLedBrightness(percent: Int): Boolean =
        sendControlChange(
            ToolCommands.LED_BRIGHTNESS_CC,
            ToolCommands.clampLedBrightness(percent),
        )

    /**
     * Asks the tool to turn its lasers off (ICD: `B0 12 VV`, stateless trigger).
     *
     * The tool reports the resulting state change as a Tool -> App Lasers OFF
     * event; the ICD defines no acknowledgement, so a `true` return means only
     * that the request was handed to the transport.
     */
    fun requestLasersOff(): Boolean =
        sendControlChange(ToolCommands.LASERS_OFF_CC, ToolCommands.LASERS_OFF_VALUE)

    /**
     * Selects which of the tool's cameras is shown (ICD: `B0 15 VV`,
     * 0 = front, 1 = side). No acknowledgement; single-camera tools ignore it.
     *
     * @return true if the message was handed to the transport.
     */
    fun selectCamera(camera: ToolCamera): Boolean =
        sendControlChange(ToolCommands.CAMERA_SELECT_CC, camera.wireValue)

    /**
     * Answers the button menu (`B0 17 VV`, CC 23). For [ButtonMenuChoice.RECORD_DEPTH]
     * the tool replies with SysEx `0x62` and a CC 16 measurement, using the
     * depth at the button press.
     *
     * @return true if the message was handed to the transport.
     */
    fun sendButtonAction(choice: ButtonMenuChoice): Boolean =
        sendControlChange(ToolCommands.BUTTON_ACTION_CC, choice.wireValue)
}
