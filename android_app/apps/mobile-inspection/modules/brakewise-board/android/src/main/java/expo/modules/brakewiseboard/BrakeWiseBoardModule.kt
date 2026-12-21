package expo.modules.brakewiseboard

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Android side of the BrakeWise Plus board: transport only. What to ask the
 * tool and when lives in `services/brakeWiseBoard.ts`. Same surface as the
 * iOS `BrakeWiseBoardModule.swift`; keep the two in step.
 */
class BrakeWiseBoardModule : Module() {
  private var events: BoardEventStream? = null

  override fun definition() = ModuleDefinition {
    Name("BrakeWiseBoard")

    Events(EVENT_NAME)

    OnCreate {
      appContext.reactContext?.let { BoardLink.start(it) }
      events = BoardEventStream { body -> sendEvent(EVENT_NAME, body) }
    }

    // While a screen listens, the tool leaves button presses to the app.
    OnStartObserving {
      events?.start()
    }

    OnStopObserving {
      events?.stop()
    }

    OnDestroy {
      events?.stop()
      BoardLink.stop()
    }

    Function("isLinkUp") {
      BoardLink.isLinkUp()
    }

    AsyncFunction("command") Coroutine { command: String, timeoutMs: Int ->
      withContext(Dispatchers.IO) { BoardUdp.command(command, timeoutMs.toLong()) }
    }

    AsyncFunction("takePicture") Coroutine { fileUri: String, timeoutMs: Int, crop: Map<String, Any?>? ->
      withContext(Dispatchers.IO) {
        BoardUdp.takePicture(fileUri, timeoutMs.toLong(), crop?.let { PictureCrop.from(it) })
      }
    }

    View(BoardCameraView::class) {
      Events("onFirstFrame", "onStreamError")
    }
  }

  private companion object {
    const val EVENT_NAME = "onBoardEvent"
  }
}
