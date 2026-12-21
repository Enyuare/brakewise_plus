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
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Camera on the BrakeWise Plus board ("camera bridge", `bcdDevice >= 0x0300`).
 *
 * The camera plugs into the tool, not the tablet. The tool reads it as a USB
 * host and sends it over the USB network function (CDC-NCM) it exposes next
 * to the MIDI ports: the tool is `192.168.7.1` and hands the tablet an address
 * by DHCP. Firmware 3.7.0+ has no HTTP server; the app talks to UDP port 5005
 * (protocol in the firmware's net_app.h):
 *  - `HELLO <key>` every second: the board then sends live JPEG frames
 *    (~20 fps) and `TREAD` readings to this app
 *  - `STILL`: the board pushes the full-resolution picture when taken; `GOT`
 *    acknowledges it, `CAPTURE` asks for it again
 *  - `STATUS` -> `STATUS {json}`; `CAMERA a|b` -> `OK CAMERA`
 *
 * The tool's network has no internet, so Android never makes it the default
 * network: the UDP socket is bound to it explicitly once it shows up with a
 * 192.168.7.x address. Without such a network (emulator, or a device that
 * routes it anyway) the socket uses the default routing.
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

    /** Newest received JPEG waiting to be drawn. CONFLATED: the reader never
     *  waits for the renderer; a frame not drawn yet is replaced by a newer one. */
    private var frames = Channel<ByteArray>(Channel.CONFLATED)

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
        frames = Channel(Channel.CONFLATED)
        s.launch { receiveLoop() }
        s.launch { helloLoop() }
        s.launch(Dispatchers.Default) { renderLoop() }
    }

    override fun stop() {
        send("BYE")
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

    // --- UDP link (fw 3.7.0: the board has no HTTP server) ---

    @Volatile private var socket: DatagramSocket? = null
    @Volatile private var lastLiveFrameAt = 0L
    @Volatile private var stillWaiter: CompletableDeferred<ByteArray>? = null
    @Volatile private var replyWaiter: Pair<(String) -> Boolean, CompletableDeferred<String>>? = null
    private val live = Assembler()
    private val still = Assembler()

    /** Collects the datagrams of one image (24-byte header, see firmware net_app.h). */
    private class Assembler {
        var seq = -1L
        var chunks = 0
        var total = 0
        var received = 0
        var parts: Array<ByteArray?> = emptyArray()
        var lastChunkAt = 0L

        /** Returns the JPEG when [d] completes the image. */
        fun add(d: ByteArray, n: Int, seqIn: Long, chunk: Int, chunksIn: Int, totalIn: Int): ByteArray? {
            if (seqIn != seq || chunksIn != chunks) {
                seq = seqIn; chunks = chunksIn; total = totalIn; received = 0
                parts = arrayOfNulls(chunksIn)
            }
            lastChunkAt = System.currentTimeMillis()
            if (chunk !in 0 until chunks || parts[chunk] != null) return null
            parts[chunk] = d.copyOfRange(HDR, n)
            if (++received < chunks) return null
            val out = ByteArray(total)
            var off = 0
            for (p in parts) { val b = p!!; System.arraycopy(b, 0, out, off, minOf(b.size, total - off)); off += b.size }
            seq = -1L
            return out
        }
    }

    private fun send(msg: String) {
        val s = socket ?: return
        runCatching {
            val b = msg.toByteArray(Charsets.US_ASCII)
            s.send(DatagramPacket(b, b.size, InetAddress.getByName(BOARD_HOST), BOARD_PORT))
        }
    }

    /** Keeps the socket bound to the board's network, receives everything. */
    private suspend fun receiveLoop() {
        val buf = ByteArray(2048)
        while (currentCoroutineContextActive()) {
            val net = boardNetwork
            val s = runCatching {
                DatagramSocket().apply {
                    soTimeout = 500
                    receiveBufferSize = 4 * 1024 * 1024
                    net?.bindSocket(this)
                }
            }.getOrElse { e ->
                Log.w(TAG, "UDP socket failed: ${e.message}")
                delay(RETRY_DELAY_MS); continue
            }
            socket = s
            send("HELLO $APP_KEY")
            try {
                while (currentCoroutineContextActive() && boardNetwork == net) {
                    val pkt = DatagramPacket(buf, buf.size)
                    try {
                        s.receive(pkt)
                    } catch (e: SocketTimeoutException) {
                        checkStale(); continue
                    }
                    handle(pkt.data, pkt.length)
                }
            } catch (e: Exception) {
                if (currentCoroutineContextActive()) Log.i(TAG, "UDP link: ${e.message}")
            } finally {
                socket = null
                runCatching { s.close() }
            }
            if (net == boardNetwork) delay(RETRY_DELAY_MS)
        }
    }

    /** HELLO every second (the board drops an app silent for 3 s); STATUS every 2 s. */
    private suspend fun helloLoop() {
        var n = 0
        while (currentCoroutineContextActive()) {
            send("HELLO $APP_KEY")
            if (n++ % 2 == 0) send("STATUS")
            checkStale()
            delay(HELLO_PERIOD_MS)
        }
    }

    private fun checkStale() {
        if (_state.value is CameraState.Streaming &&
            System.currentTimeMillis() - lastLiveFrameAt > STALE_MS
        ) {
            Log.i(TAG, "No video from the board")
            _state.value = CameraState.Disconnected
            lastFrameSize = null
        }
    }

    private fun handle(d: ByteArray, n: Int) {
        if (n >= HDR && d[0] == 'B'.code.toByte() && d[1] == 'W'.code.toByte()) {
            val bb = ByteBuffer.wrap(d, 0, n).order(ByteOrder.LITTLE_ENDIAN)
            val kind = d[2].toInt()
            val seq = bb.getInt(4).toLong() and 0xFFFFFFFFL
            val chunk = bb.getShort(8).toInt() and 0xFFFF
            val chunks = bb.getShort(10).toInt() and 0xFFFF
            val total = bb.getInt(12)
            if (total <= 0 || total > MAX_FRAME_BYTES) return
            if (kind == KIND_STILL) {
                val jpeg = still.add(d, n, seq, chunk, chunks, total) ?: return
                send("GOT $seq")
                stillWaiter?.complete(jpeg)
            } else {
                val jpeg = live.add(d, n, seq, chunk, chunks, total) ?: return
                if (kind == KIND_LIVE) {
                    latestJpeg = jpeg
                    lastLiveFrameAt = System.currentTimeMillis()
                    frames.trySend(jpeg)
                }
                // KIND_PLACEHOLDER ("NO CAMERA"): board up, no camera -> stay Disconnected.
            }
            return
        }
        val msg = String(d, 0, n, Charsets.UTF_8)
        when {
            msg.startsWith("STATUS ") -> runCatching { onStatus(JSONObject(msg.substring(7))) }
            else -> replyWaiter?.let { (matches, w) -> if (matches(msg)) w.complete(msg) }
        }
    }

    /** Sends [cmd] and waits for the reply to it: "OK|BUSY|ERR <first word of cmd>". */
    private suspend fun request(cmd: String, timeoutMs: Long = REPLY_TIMEOUT_MS): String? {
        val word = cmd.substringBefore(' ')
        val w = CompletableDeferred<String>()
        replyWaiter = { m: String -> m.substringAfter(' ').substringBefore(' ') == word } to w
        send(cmd)
        return withTimeoutOrNull(timeoutMs) { w.await() }.also { replyWaiter = null }
    }

    private suspend fun renderLoop() {
        var count = 0
        var since = System.nanoTime()
        for (jpeg in frames) {
            runCatching { showFrame(jpeg) }.onFailure { Log.w(TAG, "Frame not drawn", it) }
            count++
            val now = System.nanoTime()
            if (now - since >= 5_000_000_000L) {
                Log.i(TAG, "Live view %.1f fps (%d KB/frame)".format(count * 1e9 / (now - since), jpeg.size / 1024))
                count = 0
                since = now
            }
        }
    }

    private fun decode(jpeg: ByteArray): Bitmap? {
        val reuse = reusableBitmap
        val opts = BitmapFactory.Options().apply {
            inMutable = true
            inBitmap = reuse
        }
        val bitmap = try {
            BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, opts)
        } catch (e: IllegalArgumentException) {
            // Size changed and the old bitmap cannot be reused.
            BitmapFactory.decodeByteArray(
                jpeg, 0, jpeg.size,
                BitmapFactory.Options().apply { inMutable = true },
            )
        } ?: return null
        reusableBitmap = bitmap
        return bitmap
    }

    private fun showFrame(jpeg: ByteArray) {
        // One decode per frame (the old bounds pre-pass parsed every JPEG twice).
        val bitmap = decode(jpeg) ?: return
        val w = bitmap.width
        val h = bitmap.height

        if (lastFrameSize != w to h || _state.value !is CameraState.Streaming) {
            if (_state.value !is CameraState.Streaming) Log.i(TAG, "Board video (UDP) ${w}x$h")
            lastFrameSize = w to h
            _state.value = CameraState.Streaming(deviceLabel(), w, h)
        }

        synchronized(surfaceLock) {
            val target = surface?.takeIf { it.isValid } ?: return
            // GPU canvas: the scale to the panel is done by the GPU instead of
            // the CPU (software lockCanvas cost tens of ms per frame).
            val canvas = try {
                if (android.os.Build.VERSION.SDK_INT >= 26) target.lockHardwareCanvas()
                else target.lockCanvas(null)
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
                canvas.drawBitmap(bitmap, null, Rect(left, top, left + dw, top + dh), FILTER_PAINT)
            } finally {
                runCatching { target.unlockCanvasAndPost(canvas) }
            }
        }
    }

    // --- Status (lens, camera state shown in the label) ---

    private fun onStatus(json: JSONObject) {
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

    private fun deviceLabel(): String =
        "BrakeWise board" + (statusText?.let { " · $it" } ?: "")

    // --- Camera select (UDP; the ICD's CC21 is the primary path) ---

    /** Selects the front/side camera (lens A/B). Returns true when the board confirms. */
    suspend fun selectCamera(side: Boolean): Boolean = withContext(Dispatchers.IO) {
        request(if (side) "CAMERA b" else "CAMERA a")?.startsWith("OK") == true
    }

    // --- Stills ---

    /**
     * Takes a full-resolution still: `STILL`, then the board pushes the
     * picture as soon as it is taken (0.5–2 s, 6 s worst case); it is written
     * to [outputPath]. A picture missing datagrams is asked for again
     * (`CAPTURE`). If the board cannot take a still, the latest live frame is
     * saved instead.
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
        val deadline = System.currentTimeMillis() + STILL_TIMEOUT_MS
        val waiter = CompletableDeferred<ByteArray>()
        stillWaiter = waiter
        try {
            // BUSY = a still is already in progress; wait for it and ask again.
            while (true) {
                val r = request("STILL")
                if (r != null && r.startsWith("OK STILL")) break
                if (System.currentTimeMillis() > deadline) throw IOException("STILL -> ${r ?: "no reply"}")
                delay(POLL_MS)
            }
            while (System.currentTimeMillis() < deadline) {
                val jpeg = withTimeoutOrNull(POLL_MS) { waiter.await() }
                if (jpeg != null) return jpeg
                // Part of the picture arrived, then nothing: a datagram was lost.
                if (still.seq >= 0 && System.currentTimeMillis() - still.lastChunkAt > RESEND_AFTER_MS) {
                    still.lastChunkAt = System.currentTimeMillis()
                    send("CAPTURE")
                }
            }
            throw IOException("still timed out")
        } finally {
            stillWaiter = null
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
        private val FILTER_PAINT = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
        const val BOARD_HOST = "192.168.7.1"

        const val BOARD_PORT = 5005

        /** Sent in every HELLO; the tool answers only apps that know it. */
        const val APP_KEY = "bef241eb9bdc4382b2815fabdd5bd23a"
        private const val HDR = 24
        private const val KIND_LIVE = 1
        private const val KIND_STILL = 2
        private const val RETRY_DELAY_MS = 1000L
        private const val HELLO_PERIOD_MS = 1000L
        private const val REPLY_TIMEOUT_MS = 1000L
        private const val STALE_MS = 8000L // live pauses while a still is taken
        private const val RESEND_AFTER_MS = 500L
        private const val POLL_MS = 250L
        private const val STILL_TIMEOUT_MS = 8000L
        private const val MAX_FRAME_BYTES = 2 * 1024 * 1024
    }
}
