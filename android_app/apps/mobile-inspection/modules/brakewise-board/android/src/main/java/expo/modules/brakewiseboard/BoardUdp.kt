package expo.modules.brakewiseboard

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketException
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/**
 * The one UDP link to the tool (firmware 3.7.0+, port 5005). The tool serves
 * one app address at a time, so the preview, the button events and the
 * commands all share this socket.
 *
 * It runs while anything holds it ([acquire]/[release]): it sends
 * `HELLO <key>` every second (with ` E` while JS listens for the button), and
 * receives live JPEG frames, pushed pictures, `TREAD` readings and command
 * replies. Protocol: docs/BRAKEWISE_PLUS_INTERFACE.md. Keep in step with
 * `ios/BoardUdp.swift`.
 */
internal object BoardUdp {
  private const val TAG = "BrakeWiseBoard"
  private const val HOST = "192.168.7.1"
  private const val PORT = 5005

  /** Sent in every HELLO: the tool answers only apps that know it. Not a secret. */
  private const val APP_KEY = "bef241eb9bdc4382b2815fabdd5bd23a"

  private const val HDR = 24
  /** Commands the tool handles the same way if they arrive twice. */
  private val REPEATABLE_COMMANDS = setOf("STATUS", "LED", "CAMERA", "GROUP", "DEBUG")
  private const val COMMAND_RESEND_MS = 300L
  private const val KIND_LIVE = 1
  private const val KIND_STILL = 2
  private const val MAX_IMAGE_BYTES = 2 * 1024 * 1024
  private const val HELLO_PERIOD_MS = 1000L
  /** The tool sends 20 readings a second while it serves us; 3 s of silence = gone. */
  private const val SILENT_MS = 3000L
  private const val PICTURE_RESEND_MS = 500L
  private const val STILL_RETRY_MS = 250L

  private val lock = Object()
  private var users = 0
  private var eventUsers = 0
  private var runner: Thread? = null
  /** Each receive thread's number: an older thread still winding down stops at once. */
  private var generation = 0
  @Volatile private var socket: DatagramSocket? = null

  /** Live frames for the preview views. Called on the receive thread. */
  val liveListeners = CopyOnWriteArraySet<(ByteArray) -> Unit>()

  /** connected / disconnected / buttonPressed, while events are wanted. */
  @Volatile var eventSink: ((Map<String, Any>) -> Unit)? = null

  @Volatile private var lastReceived = 0L
  private var connected = false
  private var lastButton: Long? = null

  private class Waiter(val matches: (String) -> Boolean, val reply: CompletableDeferred<String>)
  private val waiters = CopyOnWriteArraySet<Waiter>()

  private class Picture(val jpeg: ByteArray, val width: Int, val height: Int, val captureId: Int, val seq: Long)
  @Volatile private var pictureWaiter: CompletableDeferred<Picture>? = null

  /** Collects the datagrams of one image. */
  private class Assembler {
    var seq = -1L
    var chunks = 0
    var total = 0
    var received = 0
    var parts: Array<ByteArray?> = emptyArray()
    @Volatile var lastChunkAt = 0L
    /** Images given up because the next one began before all their datagrams came. */
    val incomplete = java.util.concurrent.atomic.AtomicInteger()

    fun add(data: ByteArray, length: Int, seqIn: Long, chunk: Int, chunksIn: Int, totalIn: Int): ByteArray? {
      if (seqIn != seq || chunksIn != chunks) {
        if (seq >= 0 && received < chunks) incomplete.incrementAndGet()
        seq = seqIn; chunks = chunksIn; total = totalIn; received = 0
        parts = arrayOfNulls(chunksIn)
      }
      lastChunkAt = System.currentTimeMillis()
      if (chunk !in 0 until chunks || parts[chunk] != null) return null
      parts[chunk] = data.copyOfRange(HDR, length)
      if (++received < chunks) return null
      val out = ByteArray(total)
      var offset = 0
      for (part in parts) {
        val bytes = part ?: return null
        val n = minOf(bytes.size, total - offset)
        System.arraycopy(bytes, 0, out, offset, n)
        offset += n
      }
      seq = -1L
      return out
    }
  }

  private val live = Assembler()

  /** Live frames lost to missing datagrams since the last call (for the video log). */
  fun takeIncompleteLiveFrames(): Int = live.incomplete.getAndSet(0)
  private val still = Assembler()

  // --- Holding the link ---

  fun acquire(events: Boolean = false) {
    synchronized(lock) {
      users++
      if (events) eventUsers++
      if (runner == null) {
        val gen = ++generation
        runner = Thread({ run(gen) }, "BrakeWiseBoard-UDP").apply { isDaemon = true; start() }
      }
    }
    if (events) sendHello()
  }

  fun release(events: Boolean = false) {
    var stopping: Thread? = null
    var closing: DatagramSocket? = null
    synchronized(lock) {
      users = maxOf(0, users - 1)
      if (events) eventUsers = maxOf(0, eventUsers - 1)
      if (users == 0 && runner != null) {
        stopping = runner
        runner = null
        generation++
        // Forget the socket now: a command right after this (a new screen)
        // must wait for the next runner's socket, not go out on this one.
        closing = socket
        socket = null
      }
    }
    if (stopping != null) {
      // On the send thread, so BYE goes out before the socket closes, and never
      // on the main thread (release() runs there when the preview detaches).
      val s = closing
      if (s != null) {
        sender.execute {
          sendNow(s, "BYE")
          s.close()
        }
      }
    } else if (events) {
      sendHello()   // drop the E flag: the tool handles its button again
    }
  }

  // --- Commands ---

  /**
   * Sends [command] and returns the tool's reply to it: `OK|BUSY|ERR <WORD>`,
   * `STATUS {json}` or, for `BUTTON 3`, `MEASUREMENT {json}`.
   */
  suspend fun command(command: String, timeoutMs: Long): String {
    val word = command.substringBefore(' ')
    val waiter = Waiter({ reply ->
      val first = reply.substringBefore(' ')
      val second = reply.substringAfter(' ', "").substringBefore(' ')
      first == word || second == word || (word == "BUTTON" && first == "MEASUREMENT")
    }, CompletableDeferred())
    acquire()
    try {
      waiters += waiter
      waitForSocket(timeoutMs)
      send(command)
      // UDP drops a datagram now and then: repeat commands that are safe to
      // repeat until the tool answers. STILL, CAPTURE and BUTTON go once.
      val repeat = word in REPEATABLE_COMMANDS && !command.endsWith(" toggle")
      var sends = 1
      val reply = withTimeoutOrNull(timeoutMs) {
        while (repeat) {
          if (withTimeoutOrNull(COMMAND_RESEND_MS) { waiter.reply.await() } != null) break
          sends++
          send(command)
        }
        waiter.reply.await()
      }
      if (reply == null) {
        Log.w(TAG, "No answer to $word after $sends send(s)")
        throw IOException("The BrakeWise Plus tool did not answer $word")
      }
      return reply
    } finally {
      waiters -= waiter
      release()
    }
  }

  /**
   * Takes a full-resolution picture and writes it to [fileUri]: `STILL`
   * (asked again while the tool answers BUSY), then the picture the tool
   * pushes once taken. A picture missing datagrams is asked for again.
   * With [crop], the picture is cut to it and enlarged before it is written.
   */
  suspend fun takePicture(fileUri: String, timeoutMs: Long, crop: PictureCrop?): Map<String, Any> {
    val deadline = System.currentTimeMillis() + timeoutMs
    val waiter = CompletableDeferred<Picture>()
    acquire()
    pictureWaiter = waiter
    try {
      while (true) {
        val left = deadline - System.currentTimeMillis()
        if (left <= 0) throw IOException("The BrakeWise Plus tool took too long to take the picture")
        val reply = command("STILL", minOf(left, 1500L))
        if (reply.startsWith("OK")) break
        if (!reply.startsWith("BUSY")) throw IOException("The BrakeWise Plus tool answered: $reply")
        delay(STILL_RETRY_MS)
      }
      var picture: Picture? = null
      while (picture == null) {
        if (System.currentTimeMillis() > deadline) {
          throw IOException("The BrakeWise Plus tool took too long to take the picture")
        }
        picture = withTimeoutOrNull(STILL_RETRY_MS) { waiter.await() }
        // Part of the picture came, then nothing: a datagram was lost.
        if (picture == null && still.seq >= 0 &&
          System.currentTimeMillis() - still.lastChunkAt > PICTURE_RESEND_MS
        ) {
          still.lastChunkAt = System.currentTimeMillis()
          send("CAPTURE")
        }
      }
      val file = File(Uri.parse(fileUri).path ?: throw IOException("Not a file location: $fileUri"))
      file.parentFile?.mkdirs()
      val cropped = crop?.let { cropPicture(picture, it) }
      val jpeg = cropped?.jpeg ?: picture.jpeg
      file.writeBytes(jpeg)
      return mapOf(
        "width" to (cropped?.width ?: picture.width),
        "height" to (cropped?.height ?: picture.height),
        "captureId" to picture.captureId,
        "bytes" to jpeg.size,
      )
    } finally {
      pictureWaiter = null
      release()
    }
  }

  // --- Socket ---

  /**
   * All sends run on this one thread, in order: callers include the main thread
   * (view attach/detach), where Android forbids network calls
   * (NetworkOnMainThreadException crashed the app on taking a picture).
   */
  private val sender = Executors.newSingleThreadExecutor { task ->
    Thread(task, "BrakeWiseBoard-send").apply { isDaemon = true }
  }

  private fun send(message: String) {
    val s = socket ?: return
    sender.execute { sendNow(s, message) }
  }

  private fun sendNow(s: DatagramSocket, message: String) {
    try {
      val bytes = message.toByteArray(Charsets.US_ASCII)
      s.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(HOST), PORT))
    } catch (error: IOException) {
      Log.d(TAG, "Send failed: ${error.message}")
    }
  }

  private fun sendHello() {
    val events = synchronized(lock) { eventUsers > 0 }
    send(if (events) "HELLO $APP_KEY E" else "HELLO $APP_KEY")
  }

  private suspend fun waitForSocket(timeoutMs: Long) {
    val end = System.currentTimeMillis() + timeoutMs
    while (socket == null && System.currentTimeMillis() < end) delay(20)
    if (socket == null) throw IOException("No BrakeWise Plus tool is plugged in")
  }

  /** Receive thread: (re)opens the socket on the tool's network while held. */
  private fun isCurrent(gen: Int) = synchronized(lock) { generation == gen && runner != null }

  private fun run(gen: Int) {
    val buffer = ByteArray(2048)
    while (isCurrent(gen)) {
      if (!BoardLink.isLinkUp()) {
        setConnected(false)
        Thread.sleep(HELLO_PERIOD_MS)
        continue
      }
      val network = BoardLink.network()
      val s = try {
        DatagramSocket().apply {
          soTimeout = 250
          receiveBufferSize = 4 * 1024 * 1024
          network?.bindSocket(this)
        }
      } catch (error: IOException) {
        Log.w(TAG, "UDP socket failed: ${error.message}")
        Thread.sleep(HELLO_PERIOD_MS)
        continue
      }
      synchronized(lock) {
        if (!isCurrent(gen)) { s.close(); return }
        socket = s
      }
      lastButton = null
      var lastHello = 0L
      try {
        while (isCurrent(gen) && BoardLink.network() == network) {
          val now = System.currentTimeMillis()
          if (now - lastHello >= HELLO_PERIOD_MS) {
            lastHello = now
            sendHello()
            setConnected(now - lastReceived < SILENT_MS)
          }
          val packet = DatagramPacket(buffer, buffer.size)
          try {
            s.receive(packet)
          } catch (timeout: SocketTimeoutException) {
            continue
          }
          lastReceived = System.currentTimeMillis()
          handle(packet.data, packet.length)
        }
      } catch (error: SocketException) {
        if (isCurrent(gen)) Log.d(TAG, "UDP link: ${error.message}")
      } finally {
        synchronized(lock) { if (socket === s) socket = null }
        s.close()
      }
    }
    if (synchronized(lock) { runner == null }) setConnected(false)
  }

  private fun handle(data: ByteArray, length: Int) {
    if (length >= HDR && data[0] == 'B'.code.toByte() && data[1] == 'W'.code.toByte()) {
      val header = ByteBuffer.wrap(data, 0, length).order(ByteOrder.LITTLE_ENDIAN)
      val kind = data[2].toInt()
      val seq = header.getInt(4).toLong() and 0xFFFFFFFFL
      val chunk = header.getShort(8).toInt() and 0xFFFF
      val chunks = header.getShort(10).toInt() and 0xFFFF
      val total = header.getInt(12)
      if (total <= 0 || total > MAX_IMAGE_BYTES) return
      if (kind == KIND_STILL) {
        val jpeg = still.add(data, length, seq, chunk, chunks, total) ?: return
        // Acknowledge every picture, asked for or not, so the tool stops resending.
        send("GOT $seq")
        val width = header.getShort(16).toInt() and 0xFFFF
        val height = header.getShort(18).toInt() and 0xFFFF
        val captureId = header.getShort(20).toInt() and 0xFFFF
        pictureWaiter?.complete(Picture(jpeg, width, height, captureId, seq))
      } else if (kind == KIND_LIVE) {
        val jpeg = live.add(data, length, seq, chunk, chunks, total) ?: return
        for (listener in liveListeners) listener(jpeg)
      }
      // Kind 3 ("NO CAMERA" placeholder): the tool is up, its camera is not.
      return
    }

    val message = String(data, 0, length, Charsets.UTF_8)
    if (message.startsWith("TREAD ")) {
      onTread(message.substring(6))
      return
    }
    for (waiter in waiters) {
      if (waiter.matches(message)) waiter.reply.complete(message)
    }
  }

  /** `button` counts presses since the tool started; each rise is one press. */
  private fun onTread(json: String) {
    val count = try {
      JSONObject(json).optLong("button", -1L)
    } catch (error: JSONException) {
      return
    }
    if (count < 0) return
    val last = lastButton
    if (last != null && count > last) emit(mapOf("type" to "buttonPressed", "count" to count))
    // The first reading sets the baseline; a lower count means the tool restarted.
    lastButton = count
  }

  private fun setConnected(value: Boolean) {
    if (connected == value) return
    connected = value
    emit(mapOf("type" to if (value) "connected" else "disconnected"))
  }

  private fun emit(event: Map<String, Any>) {
    val wanted = synchronized(lock) { eventUsers > 0 }
    if (wanted) eventSink?.invoke(event)
  }

  private class CroppedPicture(val jpeg: ByteArray, val width: Int, val height: Int)

  /**
   * Cuts [picture] to [crop] and enlarges it, or null (the picture is kept
   * as it came) when its size does not fit the crop or it cannot be decoded.
   */
  private fun cropPicture(picture: Picture, crop: PictureCrop): CroppedPicture? {
    // A narrower picture of the same height is the middle of the full frame.
    val x = crop.x - (crop.frameWidth - picture.width) / 2
    if (picture.height != crop.frameHeight || picture.width > crop.frameWidth ||
      x < 0 || x + crop.width > picture.width || crop.y < 0 || crop.y + crop.height > picture.height
    ) {
      Log.w(TAG, "Picture ${picture.width}x${picture.height} does not fit the lens crop; kept whole")
      return null
    }
    val source = BitmapFactory.decodeByteArray(picture.jpeg, 0, picture.jpeg.size)
    if (source == null) {
      Log.w(TAG, "Picture could not be decoded for the lens crop; kept whole")
      return null
    }
    val part = Bitmap.createBitmap(source, x, crop.y, crop.width, crop.height)
    val output = Bitmap.createScaledBitmap(part, crop.outputWidth, crop.outputHeight, true)
    val stream = ByteArrayOutputStream()
    output.compress(Bitmap.CompressFormat.JPEG, CROP_JPEG_QUALITY, stream)
    listOf(source, part, output).distinct().forEach { it.recycle() }
    return CroppedPicture(stream.toByteArray(), crop.outputWidth, crop.outputHeight)
  }

  private const val CROP_JPEG_QUALITY = 92
}

/** Part of a picture to keep, then enlarge (see `BoardPictureCrop` in index.ts). */
internal data class PictureCrop(
  val frameWidth: Int,
  val frameHeight: Int,
  val x: Int,
  val y: Int,
  val width: Int,
  val height: Int,
  val outputWidth: Int,
  val outputHeight: Int,
) {
  companion object {
    fun from(map: Map<String, Any?>): PictureCrop {
      fun value(key: String): Int =
        (map[key] as? Number)?.toInt() ?: throw IllegalArgumentException("Picture crop is missing $key")
      return PictureCrop(
        value("frameWidth"), value("frameHeight"), value("x"), value("y"),
        value("width"), value("height"), value("outputWidth"), value("outputHeight"),
      )
    }
  }
}
