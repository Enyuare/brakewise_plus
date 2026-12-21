import ExpoModulesCore
import UIKit

/// Live preview of the tool's camera (UDP live frames). Fills its bounds at
/// the frame's aspect ratio (cropping the overflow), like the UVC preview.
/// Streams while it is in a window. Keep in step with
/// `android/.../BoardCameraView.kt`.
final class BoardCameraView: ExpoView {
  let onFirstFrame = EventDispatcher()
  let onStreamError = EventDispatcher()

  private let imageView = UIImageView()
  private let stream = BoardFrameFeed()
  private var hasFrame = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    imageView.contentMode = .scaleAspectFill
    imageView.frame = bounds
    imageView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(imageView)

    stream.onFrame = { [weak self] image in
      self?.show(image)
    }
    stream.onDisconnect = { [weak self] reason in
      self?.onStreamError(["message": reason])
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      stream.start()
    } else {
      stream.stop()
    }
  }

  private func show(_ image: UIImage) {
    imageView.image = image
    guard !hasFrame else { return }
    hasFrame = true
    onFirstFrame([
      "width": Int(image.size.width * image.scale),
      "height": Int(image.size.height * image.scale),
    ])
  }
}

/// Live JPEG frames from the shared UDP link (`BoardUdp`), about 20 a second,
/// decoded off the main thread. Tells the view when video stops for a while.
final class BoardFrameFeed: @unchecked Sendable {
  /// Called on the main queue with each decoded frame.
  var onFrame: ((UIImage) -> Void)?
  /// Called on the main queue, once per silence, when video stops.
  var onDisconnect: ((String) -> Void)?

  /// Live video pauses for up to ~6 s while a still is taken.
  private static let silence: TimeInterval = 8

  private let decodeQueue = DispatchQueue(label: "BrakeWiseBoard.frames", qos: .userInitiated)
  private let lock = NSLock()
  private var listener: UUID?
  private var watchdog: Timer?
  private var lastFrameAt = Date()
  private var reportedSilence = false
  /// One frame decodes at a time; newer ones replace a waiting one.
  private var decoding = false
  private var pending: Data?

  /// Main thread only.
  func start() {
    guard listener == nil else { return }
    lastFrameAt = Date()
    reportedSilence = false
    listener = BoardUdp.shared.addLiveListener { [weak self] jpeg in self?.received(jpeg) }
    BoardUdp.shared.acquire()
    watchdog = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
      self?.checkSilence()
    }
  }

  /// Main thread only.
  func stop() {
    guard let id = listener else { return }
    listener = nil
    watchdog?.invalidate()
    watchdog = nil
    BoardUdp.shared.removeLiveListener(id)
    BoardUdp.shared.release()
  }

  private func received(_ jpeg: Data) {
    lock.lock()
    lastFrameAt = Date()
    reportedSilence = false
    if decoding {
      pending = jpeg
      lock.unlock()
      return
    }
    decoding = true
    lock.unlock()
    decodeQueue.async { self.decode(jpeg) }
  }

  private func decode(_ jpeg: Data) {
    var next: Data? = jpeg
    while let data = next {
      if let image = UIImage(data: data) {
        let ready = image.preparingForDisplay() ?? image
        DispatchQueue.main.async {
          guard self.listener != nil else { return }
          self.onFrame?(ready)
        }
      }
      lock.lock()
      next = pending
      pending = nil
      if next == nil { decoding = false }
      lock.unlock()
    }
  }

  private func checkSilence() {
    lock.lock()
    let silent = !reportedSilence && Date().timeIntervalSince(lastFrameAt) > Self.silence
    if silent { reportedSilence = true }
    lock.unlock()
    if silent { onDisconnect?("No video from the BrakeWise Plus tool") }
  }
}
