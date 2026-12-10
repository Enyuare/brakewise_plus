package com.ati.braketreadtool.camera

import kotlinx.coroutines.flow.StateFlow

/**
 * Camera availability, reported as separate observed facts for the same reason
 * the MIDI connection is: enumerated, permitted, and actually streaming are
 * three different things and none implies the next.
 */
sealed interface CameraState {
    /** No UVC camera attached. */
    data object Disconnected : CameraState

    /** Camera attached but the user has not granted USB permission yet. */
    data class NeedsPermission(val deviceName: String) : CameraState

    /** Permission granted; opening the device / negotiating a format. */
    data class Opening(val deviceName: String) : CameraState

    /** Frames are arriving. */
    data class Streaming(val deviceName: String, val width: Int, val height: Int) : CameraState

    /** Attached but unusable, with the reason for the diagnostics log. */
    data class Failed(val reason: String) : CameraState
}

/**
 * A still captured in response to an ICD Capture Image event (`B0 10 78`).
 *
 * Carries the tool context alongside the file so an image is interpretable on
 * its own later: the ICD gives no way to query the tool, so whatever the app
 * knew at capture time is the only record there will be.
 */
data class CaptureRecord(
    val timeMillis: Long,
    val filePath: String?,
    val depthQuarterMm: Int?,
    val lasersOn: Boolean?,
    val failureReason: String? = null,
) {
    val succeeded: Boolean get() = filePath != null
}

/**
 * Source of camera frames. The ViewModel and UI depend only on this, so the
 * real UVC camera and the fake are interchangeable — same pattern as
 * [com.ati.braketreadtool.midi.ToolEventSource].
 */
interface CameraSource {
    val sourceName: String

    val state: StateFlow<CameraState>

    fun start()

    fun stop()

    /**
     * Captures a still from the live stream.
     *
     * @return the absolute path of the written file, or null with a reason if
     *   no frame was available. Never throws — a capture failure must not take
     *   down the MIDI pipeline that triggered it.
     */
    suspend fun captureStill(outputPath: String): Result<String>
}
