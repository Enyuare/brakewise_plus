package com.ati.braketreadtool.camera

import android.content.Context
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.util.Log
import com.herohan.uvcapp.CameraException
import com.herohan.uvcapp.CameraHelper
import com.herohan.uvcapp.ICameraHelper
import com.herohan.uvcapp.IImageCapture
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import kotlin.coroutines.resume

/**
 * UVC camera over the Android USB Host API.
 *
 * This tablet ships no external-camera HAL — the camera service exposes only
 * the `internal/0-0` provider and does not declare
 * `android.hardware.camera.external` — so CameraX/Camera2 can never enumerate
 * the USB webcam. A libuvc/libusb-backed library is the only way to stream it,
 * because UVC video arrives on isochronous endpoints that Android's Java USB
 * API cannot read.
 *
 * The tool and the camera both want the tablet's single USB-C port, so in
 * practice both hang off a powered OTG hub.
 */
class UvcCameraSource(context: Context) : CameraSource {

    override val sourceName: String get() = "UVC camera"

    private val appContext = context.applicationContext

    private val _state = MutableStateFlow<CameraState>(CameraState.Disconnected)
    override val state = _state.asStateFlow()

    private var helper: ICameraHelper? = null
    private var device: UsbDevice? = null
    private var pendingSurface: Any? = null

    private val stateCallback = object : ICameraHelper.StateCallback {
        override fun onAttach(usbDevice: UsbDevice) {
            // First matching camera wins; the tool is a MIDI device and never
            // appears here.
            if (device != null) return
            // Only real video devices: the BrakeWise board (MIDI + network)
            // also enumerates here and must not be opened as a camera.
            if (!usbDevice.hasVideoInterface()) return
            device = usbDevice
            _state.value = CameraState.NeedsPermission(usbDevice.describe())
            // Triggers the system USB permission prompt if not already granted.
            helper?.selectDevice(usbDevice)
        }

        override fun onDeviceOpen(usbDevice: UsbDevice, isFirstOpen: Boolean) {
            _state.value = CameraState.Opening(usbDevice.describe())
            helper?.openCamera()
        }

        override fun onCameraOpen(usbDevice: UsbDevice) {
            val h = helper ?: return
            h.startPreview()
            pendingSurface?.let { h.addSurface(it, false) }
            val size = runCatching { h.previewSize }.getOrNull()
            _state.value = CameraState.Streaming(
                deviceName = usbDevice.describe(),
                width = size?.width ?: 0,
                height = size?.height ?: 0,
            )
        }

        override fun onCameraClose(usbDevice: UsbDevice) {
            pendingSurface?.let { runCatching { helper?.removeSurface(it) } }
            if (_state.value is CameraState.Streaming) {
                _state.value = CameraState.Opening(usbDevice.describe())
            }
        }

        override fun onDeviceClose(usbDevice: UsbDevice) = Unit

        override fun onDetach(usbDevice: UsbDevice) {
            if (usbDevice == device) {
                device = null
                _state.value = CameraState.Disconnected
            }
        }

        override fun onCancel(usbDevice: UsbDevice) {
            // User declined the USB permission prompt.
            _state.value = CameraState.Failed("USB permission denied for ${usbDevice.describe()}")
        }

        override fun onError(usbDevice: UsbDevice, e: CameraException) {
            Log.w(TAG, "Camera error", e)
            _state.value = CameraState.Failed(e.message ?: "camera error")
        }
    }

    override fun start() {
        if (helper != null) return
        helper = CameraHelper().apply { setStateCallback(stateCallback) }
        // Cameras already plugged in do not produce onAttach, so sweep once.
        helper?.deviceList?.firstOrNull { it.hasVideoInterface() }?.let(stateCallback::onAttach)
    }

    override fun stop() {
        runCatching {
            helper?.closeCamera()
            helper?.release()
        }.onFailure { Log.w(TAG, "Error releasing camera", it) }
        helper = null
        device = null
        _state.value = CameraState.Disconnected
    }

    /** Attaches the preview surface; safe to call before the camera opens. */
    fun setPreviewSurface(surface: Any?) {
        val previous = pendingSurface
        if (previous != null && previous != surface) {
            runCatching { helper?.removeSurface(previous) }
        }
        pendingSurface = surface
        if (surface != null && _state.value is CameraState.Streaming) {
            runCatching { helper?.addSurface(surface, false) }
        }
    }

    override suspend fun captureStill(outputPath: String): Result<String> {
        val h = helper
        if (h == null || _state.value !is CameraState.Streaming) {
            return Result.failure(IllegalStateException("camera not streaming"))
        }
        val file = File(outputPath)
        file.parentFile?.mkdirs()
        return suspendCancellableCoroutine { cont ->
            val options = IImageCapture.OutputFileOptions.Builder(file).build()
            runCatching {
                h.takePicture(options, object : IImageCapture.OnImageCaptureCallback {
                    override fun onImageSaved(results: IImageCapture.OutputFileResults) {
                        if (cont.isActive) cont.resume(Result.success(file.absolutePath))
                    }

                    override fun onError(code: Int, message: String, cause: Throwable?) {
                        if (cont.isActive) {
                            cont.resume(
                                Result.failure(
                                    IllegalStateException(
                                        message.ifBlank { "capture failed ($code)" },
                                        cause,
                                    )
                                )
                            )
                        }
                    }
                })
            }.onFailure { if (cont.isActive) cont.resume(Result.failure(it)) }
        }
    }

    private fun UsbDevice.hasVideoInterface(): Boolean =
        (0 until interfaceCount).any { getInterface(it).interfaceClass == UsbConstants.USB_CLASS_VIDEO }

    private fun UsbDevice.describe(): String =
        productName ?: deviceName ?: "USB camera %04X:%04X".format(vendorId, productId)

    companion object {
        private const val TAG = "UvcCameraSource"
    }
}
