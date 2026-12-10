package com.ati.braketreadtool.protocol

/**
 * Application-level events defined by the ICD (Tool -> App, CC 16 on MIDI channel 1).
 *
 * Depth is carried in quarter-millimeter units exactly as it appears on the wire,
 * so no floating-point conversion happens until display time.
 */
sealed interface ToolEvent {
    data class Measurement(val quarterMm: Int) : ToolEvent {
        val depthMm: Double get() = quarterMm * MM_PER_UNIT

        companion object {
            const val MM_PER_UNIT = 0.25
        }
    }

    data object LasersOn : ToolEvent
    data object LasersOff : ToolEvent
    data object CaptureImage : ToolEvent

    /**
     * BrakeWise firmware 3.5.0+: the tool's button was pressed. The app asks
     * the user what to do ([ButtonMenuChoice]) and answers with CC 23.
     */
    data object ButtonMenu : ToolEvent
    data object InvalidMeasurement : ToolEvent

    /** A value the ICD marks RESERVED: log and ignore, never guess a meaning. */
    data class Reserved(val value: Int) : ToolEvent
}

object ToolProtocol {

    /**
     * The ICD specifies raw status byte B0: Control Change, MIDI channel 1.
     * Channel numbering here is zero-based (status nibble), so "channel 1" == 0.
     */
    const val TOOL_CHANNEL = 0
    const val TOOL_CC = 16

    const val MEASUREMENT_MAX = 100
    const val LASERS_ON = 115
    const val LASERS_OFF = 116
    const val CAPTURE_IMAGE = 120
    const val BUTTON_MENU = 121
    const val INVALID_MEASUREMENT = 127

    /**
     * Decodes a CC 16 / channel 1 data value into a [ToolEvent].
     *
     * MIDI data bytes are 7-bit; a value outside 0..127 can only come from a
     * parsing bug upstream, so it fails fast rather than being mapped to an event.
     *
     * Internal on purpose: it throws, and production code must enter through
     * [decodeControlChange] (which inherits the parser's 0..127 guarantee) so a
     * future caller can't crash the MIDI transport thread with an unmasked byte.
     */
    internal fun decode(value: Int): ToolEvent {
        require(value in 0..127) {
            "MIDI data byte out of range: $value — indicates a parsing bug, not a protocol value"
        }
        return when (value) {
            in 0..MEASUREMENT_MAX -> ToolEvent.Measurement(value)
            LASERS_ON -> ToolEvent.LasersOn
            LASERS_OFF -> ToolEvent.LasersOff
            CAPTURE_IMAGE -> ToolEvent.CaptureImage
            BUTTON_MENU -> ToolEvent.ButtonMenu
            INVALID_MEASUREMENT -> ToolEvent.InvalidMeasurement
            else -> ToolEvent.Reserved(value)
        }
    }

    /**
     * Strict entry point for arbitrary Control Change traffic: only CC 16 on
     * channel 1 becomes a [ToolEvent]; everything else returns null and should
     * at most be surfaced as unexpected-traffic diagnostics.
     */
    fun decodeControlChange(channel: Int, controller: Int, value: Int): ToolEvent? {
        if (channel != TOOL_CHANNEL || controller != TOOL_CC) return null
        return decode(value)
    }
}

/**
 * App -> Tool reverse channel. Only commands defined in the ICD may appear here;
 * anything not yet specified stays absent rather than guessed at.
 */
object ToolCommands {

    /**
     * Illumination LED brightness: `B0 11 VV`, where `VV` is the brightness
     * percentage directly (`brightness_percent = VV`).
     *
     * 0 = off, 1..99 = that PWM duty percentage, 100 = full on.
     * 101..127 are RESERVED — the tool ignores them, and this app never sends them.
     */
    const val LED_BRIGHTNESS_CC = 0x11

    const val LED_BRIGHTNESS_MIN = 0
    const val LED_BRIGHTNESS_MAX = 100

    /** Coerces a caller-supplied percentage into the ICD's 0..100 wire range. */
    fun clampLedBrightness(percent: Int): Int =
        percent.coerceIn(LED_BRIGHTNESS_MIN, LED_BRIGHTNESS_MAX)

    /**
     * Lasers off request: `B0 12 VV`.
     *
     * A stateless trigger — the tool ignores the data byte entirely, so the app
     * sends [LASERS_OFF_VALUE]. There is no "lasers on" command: the tool turns
     * its own lasers on, and reports both transitions as Tool -> App events.
     */
    const val LASERS_OFF_CC = 0x12

    /** Value sent with [LASERS_OFF_CC]; the tool does not read it. */
    const val LASERS_OFF_VALUE = 0

    /**
     * Camera select: `B0 15 VV` (CC 21). `00` = front camera, `01` = side
     * camera; `02..7F` are RESERVED and never sent. BrakeWise Minus tools only;
     * single-camera tools ignore it. No acknowledgement.
     */
    const val CAMERA_SELECT_CC = 0x15

    /**
     * Button menu answer: `B0 17 VV` (CC 23, BrakeWise firmware 3.5.0+), sent
     * after a [ToolEvent.ButtonMenu]. See [ButtonMenuChoice] for the values.
     */
    const val BUTTON_ACTION_CC = 0x17

    // Other App -> Tool commands remain undefined in the ICD; do not invent them.
}

/** What the user picked in the prompt a button press opens (CC 23 values). */
enum class ButtonMenuChoice(val wireValue: Int, val label: String) {
    SWITCH_CAMERA(1, "Switch camera"),
    TAKE_PICTURE(2, "Take picture"),
    RECORD_DEPTH(3, "Record tread depth"),
}

/** Camera perspective on a two-camera tool (ICD `B0 15 VV`). */
enum class ToolCamera(val wireValue: Int, val label: String) {
    FRONT(0, "Front camera"),
    SIDE(1, "Side camera"),
}

/**
 * BrakeWise Plus SysEx `0x60` TELEMETRY (firmware APP_INTERFACE §5), sent about
 * 20 times a second. [depthUm] is the tread depth in micrometres: how far the
 * probe is pushed in, 0 at rest.
 */
data class ToolTelemetry(
    val timestampMs: Long,
    val depthCounts: Int,
    val depthUm: Int,
    val camera: Int,
    val flags: Int,
) {
    val depthMm: Double get() = depthUm / 1000.0

    companion object {
        private const val MANUFACTURER = 0x7D
        private const val DEVICE = 0x42
        const val ID_TELEMETRY = 0x60
        private const val BODY_LENGTH = 35

        /**
         * Decodes the bytes between F0 and F7. Returns null for any other
         * SysEx (identify/storage replies, capture or measurement events).
         */
        fun fromSysEx(body: ByteArray): ToolTelemetry? {
            if (body.size < 3 + BODY_LENGTH) return null // 7D 42 60 + body
            if (body[0].toInt() != MANUFACTURER || body[1].toInt() != DEVICE) return null
            if (body[2].toInt() != ID_TELEMETRY) return null
            var pos = 3
            fun septets(n: Int): Long {
                var v = 0L
                for (i in 0 until n) v = v or ((body[pos + i].toLong() and 0x7F) shl (7 * i))
                pos += n
                return v
            }
            val ts = septets(5) and 0xFFFFFFFFL
            val counts = septets(5).toInt() // i32: low 32 bits, two's complement
            val um = septets(5).toInt()
            pos += 9 + 9 // accel, gyro
            val camera = body[pos].toInt() and 0x7F
            val flags = body[pos + 1].toInt() and 0x7F
            return ToolTelemetry(ts, counts, um, camera, flags)
        }
    }
}
