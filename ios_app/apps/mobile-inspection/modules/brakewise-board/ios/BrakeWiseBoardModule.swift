import ExpoModulesCore

/// iOS side of the BrakeWise Plus board: transport only. What to ask the tool
/// and when lives in `services/brakeWiseBoard.ts`. Same surface as the Android
/// `BrakeWiseBoardModule.kt`; keep the two in step.
public class BrakeWiseBoardModule: Module {
  private var events: BoardEventStream?

  public func definition() -> ModuleDefinition {
    Name("BrakeWiseBoard")

    Events(BoardEventStream.eventName)

    OnCreate { [weak self] in
      self?.events = BoardEventStream { [weak self] body in
        self?.sendEvent(BoardEventStream.eventName, body)
      }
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
    }

    Function("isLinkUp") { () -> Bool in
      Board.isLinkUp()
    }

    AsyncFunction("command") { (command: String, timeoutMs: Double) async throws -> String in
      try await BoardUdp.shared.command(command, timeoutMs: timeoutMs)
    }

    AsyncFunction("takePicture") { (fileUri: String, timeoutMs: Double, crop: [String: Any]?) async throws -> [String: Any] in
      try await BoardUdp.shared.takePicture(
        fileUri: fileUri,
        timeoutMs: timeoutMs,
        crop: try crop.map(PictureCrop.init(from:))
      )
    }

    View(BoardCameraView.self) {
      Events("onFirstFrame", "onStreamError")
    }
  }
}
