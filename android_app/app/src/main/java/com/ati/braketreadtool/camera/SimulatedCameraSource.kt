package com.ati.braketreadtool.camera

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream

/**
 * Hardware-free [CameraSource]: reports a streaming state and writes a real
 * JPEG on capture, so the capture pipeline — event to file on disk to UI —
 * can be exercised without the UVC camera or a USB hub attached.
 *
 * It deliberately produces a genuine image file rather than a stub, so failures
 * in the write/permissions path surface here rather than only on hardware.
 */
class SimulatedCameraSource : CameraSource {

    override val sourceName: String get() = "Simulated camera"

    private val _state = MutableStateFlow<CameraState>(CameraState.Disconnected)
    override val state = _state.asStateFlow()

    override fun start() {
        _state.value = CameraState.Streaming(SIMULATED_NAME, WIDTH, HEIGHT)
    }

    override fun stop() {
        _state.value = CameraState.Disconnected
    }

    override suspend fun captureStill(outputPath: String): Result<String> =
        withContext(Dispatchers.IO) {
            if (_state.value !is CameraState.Streaming) {
                return@withContext Result.failure(IllegalStateException("camera not streaming"))
            }
            runCatching {
                val file = File(outputPath)
                file.parentFile?.mkdirs()
                val bitmap = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
                Canvas(bitmap).apply {
                    drawColor(Color.rgb(32, 36, 44))
                    val paint = Paint().apply {
                        color = Color.WHITE
                        textSize = 48f
                        isAntiAlias = true
                    }
                    drawText("SIMULATED CAPTURE", 40f, (HEIGHT / 2).toFloat(), paint)
                    paint.textSize = 32f
                    drawText(File(outputPath).name, 40f, (HEIGHT / 2 + 56).toFloat(), paint)
                }
                FileOutputStream(file).use { out ->
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
                }
                bitmap.recycle()
                file.absolutePath
            }
        }

    private companion object {
        const val SIMULATED_NAME = "OV9734 (simulated)"
        const val WIDTH = 1280
        const val HEIGHT = 720
    }
}
