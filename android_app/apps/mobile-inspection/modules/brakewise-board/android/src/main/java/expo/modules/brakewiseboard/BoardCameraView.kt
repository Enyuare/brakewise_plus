package expo.modules.brakewiseboard

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Rect
import android.graphics.SurfaceTexture
import android.util.Log
import android.view.Surface
import android.view.TextureView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicInteger

/**
 * Live preview of the tool's camera: JPEG frames from the shared UDP link
 * (`BoardUdp`), about 20 per second. Frames are decoded here and drawn onto a
 * TextureView, filling it at the frame's aspect ratio and cropping the
 * overflow, like the UVC preview. Streams while attached to a window. Ported
 * from the BrakeWise Plus prototype's `BoardCameraSource.kt`; keep in step
 * with `ios/BoardCameraView.swift`.
 */
class BoardCameraView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), TextureView.SurfaceTextureListener {

  private val onFirstFrame by EventDispatcher()
  private val onStreamError by EventDispatcher()

  private val textureView = TextureView(context)
  private var scope: CoroutineScope? = null
  @Volatile private var lastFrameAt = 0L
  @Volatile private var reportedSilence = false
  @Volatile private var surfaceReady = false
  private var hasFrame = false
  private val drawLock = Any()
  /** The texture's surface, drawn on the GPU (lockHardwareCanvas). */
  private var surface: Surface? = null
  /** Two bitmaps in turn, so a frame is never decoded into the one just drawn. */
  private val bitmaps = arrayOfNulls<Bitmap>(2)
  private var nextBitmap = 0

  // Video counters, logged every few seconds (tag BrakeWiseBoard): frames
  // received, drawn, skipped because drawing had not finished, and draw time.
  private val received = AtomicInteger()
  private var drawn = 0
  private var drawNanos = 0L
  private var statsSince = 0L

  init {
    setBackgroundColor(Color.BLACK)
    textureView.surfaceTextureListener = this
    addView(textureView)
  }

  // React Native lays out this view but not its native child.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    val width = right - left
    val height = bottom - top
    textureView.measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
    )
    textureView.layout(0, 0, width, height)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    start()
  }

  override fun onDetachedFromWindow() {
    stop()
    super.onDetachedFromWindow()
  }

  override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
    synchronized(drawLock) {
      this.surface = Surface(surface)
      surfaceReady = true
    }
  }

  override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) = Unit

  override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
    synchronized(drawLock) {
      surfaceReady = false
      this.surface?.release()
      this.surface = null
    }
    return true
  }

  override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = Unit

  private val onFrame: (ByteArray) -> Unit = { jpeg ->
    received.incrementAndGet()
    frames.trySend(jpeg)
  }

  /** Newest frame waiting to be drawn: the receive thread never waits for drawing. */
  private var frames = Channel<ByteArray>(Channel.CONFLATED)

  private fun start() {
    if (scope != null) return
    val newScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    scope = newScope
    frames = Channel(Channel.CONFLATED)
    BoardUdp.liveListeners += onFrame
    BoardUdp.acquire()
    newScope.launch { drawLoop() }
    newScope.launch { watchLoop() }
  }

  private fun stop() {
    val current = scope ?: return
    scope = null
    BoardUdp.liveListeners -= onFrame
    BoardUdp.release()
    current.cancel()
    frames.close()
  }

  private suspend fun drawLoop() {
    statsSince = System.currentTimeMillis()
    for (jpeg in frames) {
      lastFrameAt = System.currentTimeMillis()
      reportedSilence = false
      val started = System.nanoTime()
      try {
        showFrame(jpeg)
        drawn++
        drawNanos += System.nanoTime() - started
      } catch (error: IllegalArgumentException) {
        Log.d(TAG, "Board frame not drawn: ${error.message}")
      } catch (error: IllegalStateException) {
        Log.d(TAG, "Board frame not drawn: ${error.message}")
      }
      logStats()
    }
  }

  private fun logStats() {
    val now = System.currentTimeMillis()
    val seconds = (now - statsSince) / 1000.0
    if (seconds < STATS_SECONDS) return
    val got = received.getAndSet(0)
    val lost = BoardUdp.takeIncompleteLiveFrames()
    Log.i(
      TAG,
      "video %.1f s: received %d (%.1f fps), drawn %d (%.1f fps), skipped %d, lost in transit %d, draw %.1f ms/frame".format(
        seconds, got, got / seconds, drawn, drawn / seconds, maxOf(0, got - drawn), lost,
        if (drawn > 0) drawNanos / 1e6 / drawn else 0.0,
      ),
    )
    drawn = 0
    drawNanos = 0L
    statsSince = now
  }

  /** Tells JS when video stops (no frame for a while), once per silence. */
  private suspend fun watchLoop() {
    lastFrameAt = System.currentTimeMillis()
    while (currentCoroutineContext().isActive) {
      delay(1000)
      if (!reportedSilence && System.currentTimeMillis() - lastFrameAt > SILENCE_MS) {
        reportedSilence = true
        withContext(Dispatchers.Main) {
          onStreamError(mapOf("message" to "No video from the BrakeWise Plus tool"))
        }
      }
    }
  }

  private suspend fun showFrame(jpeg: ByteArray) {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, bounds)
    val frameWidth = bounds.outWidth
    val frameHeight = bounds.outHeight
    if (frameWidth <= 0 || frameHeight <= 0) return

    // Decoded outside the lock, into the bitmap not drawn last.
    val slot = nextBitmap
    nextBitmap = 1 - slot
    val reuse = bitmaps[slot]?.takeIf { it.width == frameWidth && it.height == frameHeight }
    val bitmap = BitmapFactory.decodeByteArray(
      jpeg, 0, jpeg.size,
      BitmapFactory.Options().apply {
        inMutable = true
        inBitmap = reuse
      },
    ) ?: return
    bitmaps[slot] = bitmap

    synchronized(drawLock) {
      val target = surface
      if (!surfaceReady || target == null || !target.isValid) return@synchronized
      // GPU canvas: the scaling to the screen is done by the GPU, not the CPU,
      // which a software canvas could not keep up with at 20 fps.
      val canvas = target.lockHardwareCanvas()
      try {
        canvas.drawColor(Color.BLACK)
        val scale = maxOf(canvas.width.toFloat() / frameWidth, canvas.height.toFloat() / frameHeight)
        val drawWidth = (frameWidth * scale).toInt()
        val drawHeight = (frameHeight * scale).toInt()
        val left = (canvas.width - drawWidth) / 2
        val top = (canvas.height - drawHeight) / 2
        canvas.drawBitmap(bitmap, null, Rect(left, top, left + drawWidth, top + drawHeight), null)
      } finally {
        target.unlockCanvasAndPost(canvas)
      }
    }

    if (!hasFrame) {
      hasFrame = true
      withContext(Dispatchers.Main) {
        onFirstFrame(mapOf("width" to frameWidth, "height" to frameHeight))
      }
    }
  }

  private companion object {
    const val TAG = "BrakeWiseBoard"
    /** Live video pauses for up to ~6 s while a still is taken. */
    const val SILENCE_MS = 8000L
    const val STATS_SECONDS = 5.0
  }
}
