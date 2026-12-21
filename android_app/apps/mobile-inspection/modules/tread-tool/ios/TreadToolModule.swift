import ExpoModulesCore

/// iOS bridge for the ATI tread tool. Exposes the same surface as the Android
/// `TreadDepthMidiModule` so `services/treadTool.ts` treats both alike.
public class TreadToolModule: Module {
  private var connection: TreadToolConnection?

  public func definition() -> ModuleDefinition {
    Name("TreadToolModule")

    Events(TreadToolConnection.eventName)

    OnCreate {
      connection = TreadToolConnection { [weak self] body in
        self?.sendEvent(TreadToolConnection.eventName, body)
      }
      // Start Core MIDI as soon as the module loads (app start). iOS lists USB
      // MIDI devices asynchronously once a client exists, so starting only on
      // the Tread Depth screen made its first `canMeasureTreads` miss the tool.
      connection?.start()
    }

    // Also started by subscribing, as on Android (no-op once running).
    OnStartObserving {
      connection?.start()
    }

    OnDestroy {
      connection?.stop()
    }

    AsyncFunction("canMeasureTreads") { () -> Bool in
      connection?.isToolPresent() ?? false
    }

    Function("setIlluminationBrightness") { (percent: Double) in
      connection?.setIlluminationBrightness(percent)
    }

    Function("requestLasersOff") {
      connection?.requestLasersOff()
    }
  }
}
