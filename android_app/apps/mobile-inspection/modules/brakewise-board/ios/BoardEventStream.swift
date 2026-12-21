import Foundation

/// The tool's button and connection, from the UDP link's `TREAD` readings
/// (20 per second, `{"mm":…,"button":N,…}`; `button` counts the presses since
/// the tool started, each rise is one press).
///
/// While this runs, the app's HELLO carries ` E`, so the tool leaves the press
/// to the app instead of switching the lens. It runs only while JS observes the
/// module's events, i.e. while the capture or tread depth screen is open. Keep
/// in step with `android/.../BoardEventStream.kt`.
final class BoardEventStream: @unchecked Sendable {
  static let eventName = "onBoardEvent"

  private let emit: @Sendable ([String: Any]) -> Void
  private let lock = NSLock()
  private var running = false

  init(emit: @escaping @Sendable ([String: Any]) -> Void) {
    self.emit = emit
  }

  func start() {
    lock.lock()
    defer { lock.unlock() }
    guard !running else { return }
    running = true
    BoardUdp.shared.setEventSink(emit)
    BoardUdp.shared.acquire(events: true)
  }

  func stop() {
    lock.lock()
    defer { lock.unlock() }
    guard running else { return }
    running = false
    BoardUdp.shared.release(events: true)
  }
}
