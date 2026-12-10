package com.ati.braketreadtool.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ati.braketreadtool.camera.BoardCameraSource
import com.ati.braketreadtool.camera.CameraSource
import com.ati.braketreadtool.camera.CameraState
import com.ati.braketreadtool.camera.CaptureRecord
import com.ati.braketreadtool.camera.SimulatedCameraSource
import com.ati.braketreadtool.camera.UvcCameraSource
import com.ati.braketreadtool.midi.ConnectionState
import com.ati.braketreadtool.midi.MidiToolConnection
import com.ati.braketreadtool.midi.SimulatedToolConnection
import com.ati.braketreadtool.midi.ToolEventSource
import com.ati.braketreadtool.protocol.ButtonMenuChoice
import com.ati.braketreadtool.protocol.ToolCamera
import com.ati.braketreadtool.protocol.ToolCommands
import com.ati.braketreadtool.protocol.ToolEvent
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import java.io.File
import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Latest tread reading shown on the big display. */
sealed interface LatestReading {
    data object None : LatestReading
    data class Valid(val quarterMm: Int) : LatestReading {
        val depthMm: Double get() = quarterMm * ToolEvent.Measurement.MM_PER_UNIT
    }
    data object Invalid : LatestReading
}

/** One row of the rolling event log, newest first in [ToolViewModel.eventLog]. */
data class LogEntry(val timeMillis: Long, val kind: Kind, val text: String) {
    enum class Kind { EVENT, RESERVED, UNEXPECTED, CONNECTION, COMMAND, CAMERA }
}

/**
 * Holds connection state, the latest measurement, laser state and a rolling
 * event log. Depends only on [ToolEventSource], so the USB connection and the
 * simulator are interchangeable at runtime via [setSimulatorEnabled].
 */
class ToolViewModel(application: Application) : AndroidViewModel(application) {

    private val realSource: ToolEventSource = MidiToolConnection(application)
    private val simSource: ToolEventSource = SimulatedToolConnection(viewModelScope)

    private val _simulatorEnabled = MutableStateFlow(false)
    val simulatorEnabled: StateFlow<Boolean> = _simulatorEnabled.asStateFlow()

    private val _connectionState = MutableStateFlow<ConnectionState>(ConnectionState.Disconnected)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    private val _sourceName = MutableStateFlow("")
    val sourceName: StateFlow<String> = _sourceName.asStateFlow()

    private val _latestReading = MutableStateFlow<LatestReading>(LatestReading.None)
    val latestReading: StateFlow<LatestReading> = _latestReading.asStateFlow()

    /** null = unknown: no laser event observed yet (the ICD has no state query). */
    private val _lasersOn = MutableStateFlow<Boolean?>(null)
    val lasersOn: StateFlow<Boolean?> = _lasersOn.asStateFlow()

    /**
     * Live tread depth in mm from the tool's telemetry (BrakeWise Plus, ~20 Hz),
     * or null when none has arrived in the last second.
     */
    private val _liveDepthMm = MutableStateFlow<Double?>(null)
    val liveDepthMm: StateFlow<Double?> = _liveDepthMm.asStateFlow()

    private val prefs = application.getSharedPreferences("tool_ui", android.content.Context.MODE_PRIVATE)

    /** Unit the depth is shown in (mm or 32nds of an inch); remembered. */
    private val _depthUnit = MutableStateFlow(DepthUnit.fromName(prefs.getString(KEY_DEPTH_UNIT, null)))
    val depthUnit: StateFlow<DepthUnit> = _depthUnit.asStateFlow()

    fun setDepthUnit(unit: DepthUnit) {
        _depthUnit.value = unit
        prefs.edit().putString(KEY_DEPTH_UNIT, unit.name).apply()
    }

    private val _captureCount = MutableStateFlow(0)
    val captureCount: StateFlow<Int> = _captureCount.asStateFlow()

    private val _eventLog = MutableStateFlow<List<LogEntry>>(emptyList())
    val eventLog: StateFlow<List<LogEntry>> = _eventLog.asStateFlow()

    /**
     * Last brightness the app requested. The ICD defines no acknowledgement and
     * no way to query the tool, so this is what we asked for, not a reading back
     * from the hardware.
     */
    private val _ledBrightness = MutableStateFlow(0)
    val ledBrightness: StateFlow<Int> = _ledBrightness.asStateFlow()

    /**
     * Camera the app last asked the tool to show (ICD `B0 15 VV`). Like the LED,
     * there is no acknowledgement or query: this is the request, not a reading.
     */
    /** True while the prompt opened by the tool's button is on screen. */
    private val _buttonMenuVisible = MutableStateFlow(false)
    val buttonMenuVisible: StateFlow<Boolean> = _buttonMenuVisible.asStateFlow()

    private val _selectedCamera = MutableStateFlow(ToolCamera.FRONT)
    val selectedCamera: StateFlow<ToolCamera> = _selectedCamera.asStateFlow()

    // --- Camera ---

    /** Camera on the BrakeWise Plus board, streamed over its USB network. */
    private val boardCamera = BoardCameraSource(application)
    /** UVC camera plugged straight into the tablet (Break Tread Tool setup). */
    private val uvcCamera = UvcCameraSource(application)
    private val simCamera = SimulatedCameraSource()
    private var simCameraActive = false

    /**
     * The camera a capture goes to: in real mode the board camera whenever it
     * is streaming, otherwise a UVC camera attached directly to the tablet.
     */
    private val activeCamera: CameraSource
        get() = when {
            simCameraActive -> simCamera
            boardCamera.isStreaming -> boardCamera
            else -> uvcCamera
        }

    private val _cameraState = MutableStateFlow<CameraState>(CameraState.Disconnected)
    val cameraState: StateFlow<CameraState> = _cameraState.asStateFlow()

    private val _captures = MutableStateFlow<List<CaptureRecord>>(emptyList())
    val captures: StateFlow<List<CaptureRecord>> = _captures.asStateFlow()

    private val captureDir: File =
        File(application.getExternalFilesDir(null) ?: application.filesDir, "captures")

    private val captureFileFormat = SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US)

    /** Surface the UI hands over for live preview; ignored by the simulator. */
    fun setPreviewSurface(surface: Any?) {
        // Only one source may draw into the surface: the board camera when it
        // streams, the direct UVC camera otherwise.
        boardCamera.setPreviewSurface(surface)
        uvcCamera.setPreviewSurface(if (boardCamera.isStreaming) null else surface)
    }

    /** True while the board camera is the one being shown (enables "Take picture"). */
    private val _boardCameraActive = MutableStateFlow(false)
    val boardCameraActive: StateFlow<Boolean> = _boardCameraActive.asStateFlow()

    private var activeSource: ToolEventSource? = null
    private val collectJobs = mutableListOf<Job>()

    init {
        activate(realSource)
    }

    fun setSimulatorEnabled(enabled: Boolean) {
        if (enabled == _simulatorEnabled.value) return
        _simulatorEnabled.value = enabled
        activate(if (enabled) simSource else realSource)
    }

    private fun activate(source: ToolEventSource) {
        activeSource?.stop()
        collectJobs.forEach(Job::cancel)
        collectJobs.clear()

        // Laser/reading state came from the previous source; don't present it
        // as current for the new one.
        _latestReading.value = LatestReading.None
        _lasersOn.value = null
        _liveDepthMm.value = null
        _captureCount.value = 0
        // Firmware powers up with the illumination LED off and the ICD defines
        // no way to query it, so a fresh connection starts at 0 here too.
        _ledBrightness.value = 0
        // The tool powers up on the front camera.
        _selectedCamera.value = ToolCamera.FRONT

        activeSource = source
        _sourceName.value = source.sourceName
        log(LogEntry.Kind.CONNECTION, "Source: ${source.sourceName}")

        // The camera follows the same toggle: simulator mode means the whole
        // pipeline is hardware-free, including capture.
        simCameraActive = source === simSource
        val cameras = if (simCameraActive) listOf(simCamera) else listOf(boardCamera, uvcCamera)
        listOf(simCamera, boardCamera, uvcCamera).filter { it !in cameras }.forEach { it.stop() }
        collectJobs += viewModelScope.launch {
            if (simCameraActive) {
                simCamera.state.collect(::onCameraState)
            } else {
                // The board camera wins whenever the tool serves one.
                combine(boardCamera.state, uvcCamera.state) { board, uvc ->
                    if (board is CameraState.Disconnected) uvc else board
                }.collect(::onCameraState)
            }
        }
        cameras.forEach(CameraSource::start)

        collectJobs += viewModelScope.launch {
            source.connectionState.collect { state ->
                _connectionState.value = state
                log(LogEntry.Kind.CONNECTION, describe(state))
            }
        }
        collectJobs += viewModelScope.launch {
            source.events.collect(::onEvent)
        }
        collectJobs += viewModelScope.launch {
            source.telemetry.collectLatest { t ->
                _liveDepthMm.value = t.depthMm
                // collectLatest cancels this wait when the next sample arrives.
                delay(TELEMETRY_STALE_MS)
                _liveDepthMm.value = null
            }
        }
        collectJobs += viewModelScope.launch {
            source.unexpectedTraffic.collect { log(LogEntry.Kind.UNEXPECTED, it.toString()) }
        }
        source.start()
    }

    private fun onCameraState(cameraState: CameraState) {
        val previous = _cameraState.value
        _cameraState.value = cameraState
        _boardCameraActive.value = !simCameraActive && boardCamera.isStreaming
        // Streaming label updates (lens, status) are not worth a log line each.
        if (previous is CameraState.Streaming && cameraState is CameraState.Streaming) return
        log(LogEntry.Kind.CAMERA, "Camera: ${describeCamera(cameraState)}")
    }

    private fun onEvent(event: ToolEvent) {
        when (event) {
            is ToolEvent.Measurement -> {
                _latestReading.value = LatestReading.Valid(event.quarterMm)
                log(LogEntry.Kind.EVENT, "Depth %.2f mm (VV=%d)".format(event.depthMm, event.quarterMm))
            }
            ToolEvent.InvalidMeasurement -> {
                _latestReading.value = LatestReading.Invalid
                log(LogEntry.Kind.EVENT, "INVALID measurement (VV=127)")
            }
            ToolEvent.LasersOn -> {
                _lasersOn.value = true
                log(LogEntry.Kind.EVENT, "Lasers ON")
            }
            ToolEvent.LasersOff -> {
                _lasersOn.value = false
                log(LogEntry.Kind.EVENT, "Lasers OFF")
            }
            ToolEvent.CaptureImage -> {
                _captureCount.value++
                log(LogEntry.Kind.EVENT, "CAPTURE IMAGE event")
                // With the board camera the app asked for this still itself
                // (GET /still) and is already downloading it.
                if (activeCamera !== boardCamera) captureStill()
            }
            ToolEvent.ButtonMenu -> {
                _buttonMenuVisible.value = true
                log(LogEntry.Kind.EVENT, "Button pressed — choose an action")
            }
            is ToolEvent.Reserved -> {
                // ICD: log and ignore, never guess a meaning.
                log(LogEntry.Kind.RESERVED, "RESERVED value ${event.value} — ignored")
            }
        }
    }

    /**
     * Requests an illumination LED brightness (ICD `B0 11 VV`, VV = percent).
     *
     * The slider reports every pixel of a drag, so a message only goes out when
     * the whole-percent value actually changes — the UI stays smooth without
     * flooding the MIDI link with duplicates.
     */
    fun setLedBrightness(percent: Int) {
        val clamped = ToolCommands.clampLedBrightness(percent)
        if (clamped == _ledBrightness.value) return
        _ledBrightness.value = clamped
        val sent = activeSource?.setLedBrightness(clamped) ?: false
        log(
            LogEntry.Kind.COMMAND,
            "TX LED brightness $clamped%%".format() +
                if (sent) "" else " (not sent — no transport)",
        )
    }

    /**
     * Captures a still in response to an ICD Capture Image event.
     *
     * The tool context (depth, laser state) is sampled *now*, before the
     * suspend, so the record reflects the moment of the event rather than
     * whenever the file finished writing. A capture failure is logged and
     * recorded but never propagates — it must not disturb MIDI reception.
     */
    /** "Take picture" button: full-resolution still from the active camera. */
    fun takePicture() {
        log(LogEntry.Kind.COMMAND, "Take picture (${activeCamera.sourceName})")
        captureStill()
    }

    private fun captureStill() {
        val depth = (_latestReading.value as? LatestReading.Valid)?.quarterMm
        val lasers = _lasersOn.value
        val timeMillis = System.currentTimeMillis()
        val name = "capture_${captureFileFormat.format(Date(timeMillis))}.jpg"
        val path = File(captureDir, name).absolutePath

        viewModelScope.launch {
            val result = activeCamera.captureStill(path)
            val record = result.fold(
                onSuccess = { CaptureRecord(timeMillis, it, depth, lasers) },
                onFailure = {
                    CaptureRecord(timeMillis, null, depth, lasers, it.message ?: "capture failed")
                },
            )
            _captures.value = (listOf(record) + _captures.value).take(CAPTURE_LIMIT)
            if (record.succeeded) {
                val inGallery = copyToGallery(File(record.filePath!!), name, timeMillis)
                log(
                    LogEntry.Kind.CAMERA,
                    "Saved $name" + if (inGallery) " (Gallery › BrakeWise)" else " (app folder only)",
                )
            } else {
                log(LogEntry.Kind.UNEXPECTED, "Capture FAILED: ${record.failureReason}")
            }
        }
    }

    /**
     * The user's answer to the button prompt; null = dismissed. Switching
     * cameras and taking a picture go through the same paths as the on-screen
     * buttons; recording the depth asks the tool (CC 23 = 3), which answers
     * with the depth sampled at the press.
     */
    fun onButtonMenuChoice(choice: ButtonMenuChoice?) {
        _buttonMenuVisible.value = false
        when (choice) {
            null -> log(LogEntry.Kind.COMMAND, "Button prompt dismissed")
            ButtonMenuChoice.SWITCH_CAMERA -> selectCamera(
                if (_selectedCamera.value == ToolCamera.FRONT) ToolCamera.SIDE else ToolCamera.FRONT,
            )
            ButtonMenuChoice.TAKE_PICTURE -> takePicture()
            ButtonMenuChoice.RECORD_DEPTH -> {
                val sent = activeSource?.sendButtonAction(choice) ?: false
                log(
                    LogEntry.Kind.COMMAND,
                    "TX record tread depth" + if (sent) "" else " (not sent — no transport)",
                )
            }
        }
    }

    /**
     * Also puts the picture in the shared Pictures/BrakeWise album so Google
     * Photos and the Gallery show it (the app's own folder is private).
     * Android 10+ needs no permission for this; older versions are skipped.
     */
    private suspend fun copyToGallery(file: File, name: String, timeMillis: Long): Boolean =
        withContext(Dispatchers.IO) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@withContext false
            val resolver = getApplication<Application>().contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, name)
                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                put(MediaStore.Images.Media.DATE_TAKEN, timeMillis)
                put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/BrakeWise")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return@withContext false
            runCatching {
                resolver.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }.onFailure { resolver.delete(uri, null, null) }.isSuccess
        }

    /** Asks the tool to show [camera] (front or side). */
    fun selectCamera(camera: ToolCamera) {
        if (camera == _selectedCamera.value) return
        val sentMidi = activeSource?.selectCamera(camera) ?: false
        if (sentMidi) {
            _selectedCamera.value = camera
            log(LogEntry.Kind.COMMAND, "TX ${camera.label.lowercase()}")
            return
        }
        if (!simCameraActive && boardCamera.isStreaming) {
            // No MIDI link, but the board answers on its network: same switch.
            viewModelScope.launch {
                val ok = boardCamera.selectCamera(side = camera == ToolCamera.SIDE)
                if (ok) _selectedCamera.value = camera
                log(
                    LogEntry.Kind.COMMAND,
                    "HTTP ${camera.label.lowercase()}" + if (ok) "" else " (FAILED)",
                )
            }
            return
        }
        log(LogEntry.Kind.COMMAND, "TX ${camera.label.lowercase()} (not sent — no transport)")
    }

    /**
     * Asks the tool to turn its lasers off (ICD `B0 12 VV`, stateless trigger).
     *
     * Laser state is not updated optimistically: the tool reports the actual
     * transition as a Tool -> App event, and the ICD defines no acknowledgement,
     * so the indicator keeps showing what the tool last reported.
     */
    fun requestLasersOff() {
        val sent = activeSource?.requestLasersOff() ?: false
        log(
            LogEntry.Kind.COMMAND,
            "TX lasers off request" + if (sent) "" else " (not sent — no transport)",
        )
    }

    /**
     * Empties the log. Only the log is cleared — connection state, the latest
     * reading, laser state and the capture count still reflect the tool, so
     * clearing to get a clean trace never hides the tool's current condition.
     */
    fun clearEventLog() {
        _eventLog.value = emptyList()
    }

    private fun describe(state: ConnectionState): String = when (state) {
        is ConnectionState.Unsupported -> "UNSUPPORTED DEVICE: ${state.reason}"
        ConnectionState.Disconnected -> "Disconnected"
        is ConnectionState.DeviceDetected -> "Device detected: ${state.deviceName}"
        is ConnectionState.PortOpen -> "Ports open: ${state.deviceName} (${state.portInfo})"
        is ConnectionState.ReceivingData -> "Receiving data: ${state.deviceName}"
    }

    private fun log(kind: LogEntry.Kind, text: String) {
        _eventLog.value =
            (listOf(LogEntry(System.currentTimeMillis(), kind, text)) + _eventLog.value)
                .take(LOG_LIMIT)
    }

    private fun describeCamera(state: CameraState): String = when (state) {
        CameraState.Disconnected -> "no camera attached"
        is CameraState.NeedsPermission -> "awaiting USB permission (${state.deviceName})"
        is CameraState.Opening -> "opening ${state.deviceName}"
        is CameraState.Streaming -> "streaming ${state.deviceName}"
        is CameraState.Failed -> "FAILED — ${state.reason}"
    }

    override fun onCleared() {
        activeSource?.stop()
        listOf(simCamera, boardCamera, uvcCamera).forEach(CameraSource::stop)
    }

    companion object {
        private const val LOG_LIMIT = 200
        private const val CAPTURE_LIMIT = 50
        private const val TELEMETRY_STALE_MS = 1000L
        private const val KEY_DEPTH_UNIT = "depth_unit"
    }
}
