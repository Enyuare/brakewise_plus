package com.ati.braketreadtool.camera

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Rect
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.util.Log
import android.view.Surface
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL

/**
 * Camera on the BrakeWise Plus board ("camera bridge", `bcdDevice >= 0x0300`).
 *
 * The camera plugs into the tool, not the tablet. The tool reads it as a USB
 * host and serves it over the USB network function (CDC-NCM) it exposes next
 * to the MIDI ports: the tool is `192.168.7.1`, hands the tablet an address by
 * DHCP, and serves
 *  - `GET /stream`       live MJPEG (`multipart/x-mixed-replace`, Content-Length per part)
 *  - `GET /still`        start a full-resolution still (202 / 503 busy)
 *  - `GET /capture.jpg`  the still once taken (503 while busy, `X-Capture-Id`)
 *  - `GET /status.json`  camera status, resolution, lens
 *  - `GET /camera?front|side`
 * (firmware APP_INTERFACE_BRAKEWISE_PLUS.md §3).
 *
 * The tool's network has no internet, so Android never makes it the default
 * network: requests are bound to it explicitly once it shows up with a
 * 192.168.7.x address. Without such a network (emulator, or a device that
 * routes it anyway) requests fall back to the default routing.
 *
 * Frames are decoded here and drawn onto the preview [Surface] with a Canvas,
 * so the UI keeps the same SurfaceView it uses for the direct UVC camera.
 */
class BoardCameraSource(context: Context) : CameraSource {

    override val sourceName: String get() = "BrakeWise board camera"

    private val appContext = context.applicationContext
    private val connectivity =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _state = MutableStateFlow<CameraState>(CameraState.Disconnected)
    override val state = _state.asStateFlow()

    private var scope: CoroutineScope? = null

    @Volatile private var boardNetwork: Network? = null
    @Volatile private var statusText: String? = null
    @Volatile private var lastFrameSize: Pair<Int, Int>? = null

    /** Last complete JPEG from the stream: the capture fallback. */
    @Volatile private var latestJpeg: ByteArray? = null

    private val surfaceLock = Any()
    private var surface: Surface? = null
    private var reusableBitmap: Bitmap? = null

    private val callbacks = mutableListOf<ConnectivityManager.NetworkCallback>()

    private fun boardTransports(): List<Int> =
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            listOf(NetworkCapabilities.TRANSPORT_ETHERNET, NetworkCapabilities.TRANSPORT_USB)
        } else {
            listOf(NetworkCapabilities.TRANSPORT_ETHERNET)
        }

    private inner class BoardNetworkCallback(val transport: Int) : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            Log.i(TAG, "Network available (transport $transport): $network")
        }

        override fun onLinkPropertiesChanged(network: Network, lp: LinkProperties) {
            if (lp.isBoardLink()) {
                if (boardNetwork != network) Log.i(TAG, "Board network ${lp.interfaceName}")
                boardNetwork = network
            } else if (boardNetwork == network) {
                boardNetwork = null
            }
        }

        override fun onLost(network: Network) {
            if (boardNetwork == network) boardNetwork = null
        }
    }

    /** True while frames are arriving from the board. */
    val isStreaming: Boolean get() = _state.value is CameraState.Streaming

    override fun start() {
        if (scope != null) return
        val s = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        scope = s
        runCatching {
            // A *request* (not just a listen): Android only starts DHCP on a USB
            // Ethernet link (usb0) when an app asks for an Ethernet network.
            // The tool's link has no internet, so don't require it.
            // Ethernet on most devices; newer connectivity modules (e.g. the
            // onn 11" tablet, Android 14) offer USB NCM links as TRANSPORT_USB.
            for (transport in boardTransports()) {
                val request = NetworkRequest.Builder()
                    .addTransportType(transport)
                    .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()
                val cb = BoardNetworkCallback(transport)
                runCatching { connectivity.requestNetwork(request, cb) }
                    .onSuccess { callbacks += cb }
                    .onFailure { Log.w(TAG, "requestNetwork transport=$transport failed", it) }
            }
        }.onFailure { Log.w(TAG, "Network callback not registered", it) }
        s.launch { streamLoop() }
        s.launch { statusLoop() }
    }

    override fun stop() {
        scope?.cancel()
        scope = null
        callbacks.forEach { cb -> runCatching { connectivity.unregisterNetworkCallback(cb) } }
        callbacks.clear()
        boardNetwork = null
        latestJpeg = null
        statusText = null
        _state.value = CameraState.Disconnected
    }

    /** Attaches the preview surface; safe to call at any time. */
    fun setPreviewSurface(surface: Any?) {
        synchronized(surfaceLock) {
            this.surface = (surface as? Surface)?.takeIf { it.isValid }
        }
    }

    // --- Live stream ---

    private suspend fun streamLoop() {
        while (currentCoroutineContextActive()) {
            try {
                val conn = open("/stream", readTimeoutMs = STREAM_READ_TIMEOUT_MS)
                try {
                    if (conn.responseCode != 200) throw IOException("HTTP ${conn.responseCode}")
                    val boundary = conn.contentType
                        ?.substringAfter("boundary=", "")
                        ?.trim('"', ' ')
                        ?.ifEmpty { null }
                        ?: DEFAULT_BOUNDARY
                    readParts(BufferedInputStream(conn.inputStream, 64 * 1024), boundary)
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                if (!currentCoroutineContextActive()) break
                if (_state.value is CameraState.Streaming) Log.i(TAG, "Stream ended: ${e.message}")
                // No board plugged in is the normal case: show "no camera", not an error.
                _state.value = CameraState.Disconnected
                lastFrameSize = null
            }
            delay(RETRY_DELAY_MS)
        }
    }

    private suspend fun readParts(input: InputStream, boundary: String) {
        val marker = "--$boundary"
        while (currentCoroutineContextActive()) {
            // Skip to the boundary line, then read the part headers.
            var line = readLine(input) ?: return
            while (!line.startsWith(marker)) line = readLine(input) ?: return
            var length = -1
            while (true) {
                val header = readLine(input) ?: return
                if (header.isEmpty()) break
                val colon = header.indexOf(':')
                if (colon > 0 && header.substring(0, colon).trim().equals("Content-Length", true)) {
                    length = header.substring(colon + 1).trim().toIntOrNull() ?: -1
                }
            }
            if (length <= 0 || length > MAX_FRAME_BYTES) {
                throw IOException("stream part without a usable Content-Length")
            }
            val jpeg = ByteArray(length)
            readFully(input, jpeg)
            latestJpeg = jpeg
            showFrame(jpeg)
        }
    }

    private fun showFrame(jpeg: ByteArray) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, bounds)
        val w = bounds.outWidth
        val h = bounds.outHeight
        if (w <= 0 || h <= 0) return

        if (lastFrameSize != w to h || _state.value !is CameraState.Streaming) {
            lastFrameSize = w to h
            _state.value = CameraState.Streaming(deviceLabel(), w, h)
        }

        synchronized(surfaceLock) {
            val target = surface?.takeIf { it.isValid } ?: return
            val reuse = reusableBitmap?.takeIf { it.width == w && it.height == h }
            val bitmap = BitmapFactory.decodeByteArray(
                jpeg, 0, jpeg.size,
                BitmapFactory.Options().apply {
                    inMutable = true
                    inBitmap = reuse
                },
            ) ?: return
            reusableBitmap = bitmap
            val canvas = try {
                target.lockCanvas(null)
            } catch (e: Exception) {
                return
            }
            try {
                canvas.drawColor(Color.BLACK)
                // Centre-crop: fill the panel like a viewfinder, keeping the
                // camera's aspect ratio (the overflow is cut off).
                val scale = maxOf(canvas.width.toFloat() / w, canvas.height.toFloat() / h)
                val dw = (w * scale).toInt()
                val dh = (h * scale).toInt()
                val left = (canvas.width - dw) / 2
                val top = (canvas.height - dh) / 2
                canvas.drawBitmap(bitmap, null, Rect(left, top, left + dw, top + dh), null)
            } finally {
                runCatching { target.unlockCanvasAndPost(canvas) }
            }
        }
    }

    // --- Status (lens, camera state shown in the label) ---

    private suspend fun statusLoop() {
        while (currentCoroutineContextActive()) {
            runCatching { fetchStatus() }.onSuccess { json ->
                val camera = json.optString("camera")
                val lens = json.optString("lens")
                val camStatus = json.optString("camera_status")
                // Dual-lens head (fw 3.4+): the board stays on camera 1 and the
                // Front/Side buttons pick lens A/B, so the lens is what matters.
                val text = buildString {
                    if (lens.isNotEmpty()) append("Lens ").append(lens)
                    else append(camera.ifEmpty { "?" })
                    if (camStatus.isNotEmpty() && camStatus != "streaming") {
                        append(" – ").append(camStatus)
                    }
                }
                if (text != statusText) {
                    statusText = text
                    val s = _state.value
                    if (s is CameraState.Streaming) {
                        _state.value = s.copy(deviceName = deviceLabel())
                    }
                }
            }
            delay(STATUS_PERIOD_MS)
        }
    }

    private fun fetchStatus(): JSONObject {
        val conn = open("/status.json")
        try {
            if (conn.responseCode != 200) throw IOException("HTTP ${conn.responseCode}")
            return JSONObject(conn.inputStream.use { it.readBytes() }.decodeToString())
        } finally {
            conn.disconnect()
        }
    }

    private fun deviceLabel(): String =
        "BrakeWise board" + (statusText?.let { " · $it" } ?: "")

    // --- Camera select (HTTP; the ICD's CC21 is the primary path) ---

    /** Selects the front/side camera (lens A/B) over HTTP. Returns true on 200. */
    suspend fun selectCamera(side: Boolean): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            val conn = open(if (side) "/camera?side" else "/camera?front")
            try {
                conn.responseCode == 200
            } finally {
                conn.disconnect()
            }
        }.getOrDefault(false)
    }

    // --- Stills ---

    /**
     * Takes a full-resolution still: `GET /still`, then waits for
     * `/capture.jpg` to serve the new image (0.5–2 s, 6 s worst case) and
     * writes it to [outputPath]. If the board cannot take a still, the latest
     * live frame is saved instead.
     */
    override suspend fun captureStill(outputPath: String): Result<String> =
        withContext(Dispatchers.IO) {
            if (_state.value !is CameraState.Streaming) {
                return@withContext Result.failure(IllegalStateException("board camera not streaming"))
            }
            val file = File(outputPath)
            file.parentFile?.mkdirs()
            runCatching {
                val jpeg = runCatching { takeStill() }.getOrElse { e ->
                    Log.w(TAG, "Full-res still failed, saving live frame", e)
                    latestJpeg ?: throw IOException("still failed (${e.message}) and no live frame")
                }
                file.writeBytes(jpeg)
                file.absolutePath
            }
        }

    private suspend fun takeStill(): ByteArray {
        val previousId = runCatching { fetchStatus().optInt("capture_id", -1) }.getOrDefault(-1)

        // 503 = a still is already in progress; wait for it and ask again.
        val deadline = System.currentTimeMillis() + STILL_TIMEOUT_MS
        while (true) {
            val conn = open("/still")
            val code = try { conn.responseCode } finally { conn.disconnect() }
            if (code == 202) break
            if (code != 503 || System.currentTimeMillis() > deadline) {
                throw IOException("GET /still -> HTTP $code")
            }
            delay(POLL_MS)
        }

        while (System.currentTimeMillis() < deadline) {
            delay(POLL_MS)
            val conn = open("/capture.jpg")
            try {
                when (conn.responseCode) {
                    200 -> {
                        val id = conn.getHeaderField("X-Capture-Id")?.toIntOrNull()
                        if (id == null || id != previousId) {
                            return conn.inputStream.use { it.readBytes() }
                        }
                    }
                    503, 404 -> Unit // still being taken
                    else -> throw IOException("GET /capture.jpg -> HTTP ${conn.responseCode}")
                }
            } finally {
                conn.disconnect()
            }
        }
        throw IOException("still timed out")
    }

    // --- HTTP plumbing ---

    private fun open(path: String, readTimeoutMs: Int = READ_TIMEOUT_MS): HttpURLConnection {
        val url = URL("http://$BOARD_HOST$path")
        val conn = (boardNetwork?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
        conn.connectTimeout = CONNECT_TIMEOUT_MS
        conn.readTimeout = readTimeoutMs
        conn.useCaches = false
        conn.setRequestProperty("Connection", "close")
        // Firmware 3.6.0+ answers only requests that carry the app key.
        conn.setRequestProperty(APP_KEY_HEADER, APP_KEY)
        return conn
    }

    private fun readLine(input: InputStream): String? {
        val out = ByteArrayOutputStream(64)
        while (true) {
            val b = input.read()
            if (b < 0) return if (out.size() == 0) null else out.toString(Charsets.ISO_8859_1.name())
            if (b == '\n'.code) break
            if (b != '\r'.code) out.write(b)
            if (out.size() > 1024) throw IOException("header line too long")
        }
        return out.toString(Charsets.ISO_8859_1.name())
    }

    private fun readFully(input: InputStream, buf: ByteArray) {
        var off = 0
        while (off < buf.size) {
            val n = input.read(buf, off, buf.size - off)
            if (n < 0) throw IOException("stream closed mid-frame")
            off += n
        }
    }

    private suspend fun currentCoroutineContextActive(): Boolean =
        kotlin.coroutines.coroutineContext.isActive

    private fun LinkProperties.isBoardLink(): Boolean =
        linkAddresses.any { la ->
            val a = la.address
            a is Inet4Address && a.address.let {
                (it[0].toInt() and 0xFF) == 192 && (it[1].toInt() and 0xFF) == 168 &&
                    (it[2].toInt() and 0xFF) == 7
            }
        }

    companion object {
        private const val TAG = "BoardCameraSource"
        const val BOARD_HOST = "192.168.7.1"

        /** Sent on every request; the tool (fw 3.6.0+) refuses requests
         *  without it, so the tool can only be used from the apps. */
        const val APP_KEY_HEADER = "X-BrakeWise-Key"
        const val APP_KEY = "bef241eb9bdc4382b2815fabdd5bd23a"
        private const val DEFAULT_BOUNDARY = "brakewiseframe"
        private const val CONNECT_TIMEOUT_MS = 1500
        private const val READ_TIMEOUT_MS = 3000
        private const val STREAM_READ_TIMEOUT_MS = 8000 // the stream holds during a still
        private const val RETRY_DELAY_MS = 1000L
        private const val STATUS_PERIOD_MS = 2000L
        private const val POLL_MS = 250L
        private const val STILL_TIMEOUT_MS = 8000L
        private const val MAX_FRAME_BYTES = 2 * 1024 * 1024
    }
}
