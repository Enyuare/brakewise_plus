import CoreGraphics
import Darwin
import Foundation
import ImageIO

/// The one UDP link to the tool (firmware 3.7.0+, port 5005). The tool serves
/// one app address at a time, so the preview, the button events and the
/// commands all share this socket.
///
/// It runs while anything holds it (`acquire`/`release`): it sends
/// `HELLO <key>` every second (with ` E` while JS listens for the button), and
/// receives live JPEG frames, pushed pictures, `TREAD` readings and command
/// replies. Protocol: docs/BRAKEWISE_PLUS_INTERFACE.md. Keep in step with
/// `android/.../BoardUdp.kt`.
final class BoardUdp: @unchecked Sendable {
  static let shared = BoardUdp()

  private static let port: UInt16 = 5005
  /// Sent in every HELLO: the tool answers only apps that know it. Not a secret.
  private static let appKey = "bef241eb9bdc4382b2815fabdd5bd23a"

  private static let headerSize = 24
  private static let kindLive: UInt8 = 1
  private static let kindStill: UInt8 = 2
  private static let maxImageBytes = 2 * 1024 * 1024
  private static let helloPeriod: TimeInterval = 1
  /// The tool sends 20 readings a second while it serves us; 3 s of silence = gone.
  private static let silentAfter: TimeInterval = 3
  private static let pictureResendAfter: TimeInterval = 0.5
  private static let stillRetryNs: UInt64 = 250_000_000
  /// Commands the tool handles the same way if they arrive twice.
  private static let repeatableCommands: Set<String> = ["STATUS", "LED", "CAMERA", "GROUP", "DEBUG"]
  private static let commandResendAfter: TimeInterval = 0.3

  enum Failure: LocalizedError {
    case notPluggedIn
    case noAnswer(String)
    case answered(String)
    case pictureTimeout
    case badFileUri(String)

    var errorDescription: String? {
      switch self {
      case .notPluggedIn: return "No BrakeWise Plus tool is plugged in"
      case let .noAnswer(word): return "The BrakeWise Plus tool did not answer \(word)"
      case let .answered(reply): return "The BrakeWise Plus tool answered: \(reply)"
      case .pictureTimeout: return "The BrakeWise Plus tool took too long to take the picture"
      case let .badFileUri(uri): return "Not a file location: \(uri)"
      }
    }
  }

  private struct Picture {
    let jpeg: Data
    let width: Int
    let height: Int
    let captureId: Int
  }

  /// Collects the datagrams of one image.
  private final class Assembler {
    var seq: Int64 = -1
    var chunks = 0
    var total = 0
    var received = 0
    var parts: [Data?] = []
    var lastChunkAt = Date.distantPast

    func add(_ payload: Data, seq newSeq: Int64, chunk: Int, chunks newChunks: Int, total newTotal: Int) -> Data? {
      if newSeq != seq || newChunks != chunks {
        seq = newSeq; chunks = newChunks; total = newTotal; received = 0
        parts = Array(repeating: nil, count: newChunks)
      }
      lastChunkAt = Date()
      guard chunk >= 0, chunk < chunks, parts[chunk] == nil else { return nil }
      parts[chunk] = payload
      received += 1
      guard received == chunks else { return nil }
      var out = Data(capacity: total)
      for part in parts {
        guard let part else { return nil }
        out.append(part)
      }
      seq = -1
      return out.prefix(total)
    }
  }

  private let lock = NSLock()
  private var users = 0
  private var eventUsers = 0
  private var running = false
  /// Each receive thread's number: an older thread still winding down stops at once.
  private var generation = 0
  private var fd: Int32 = -1
  private var connected = false
  private var lastButton: Int?
  private var lastReceived = Date.distantPast

  private var liveListeners: [UUID: (Data) -> Void] = [:]
  private var eventSink: (([String: Any]) -> Void)?
  private var waiters: [UUID: (matches: (String) -> Bool, done: (String) -> Void)] = [:]
  private var pictureWaiter: ((Picture) -> Void)?

  private let live = Assembler()
  private let still = Assembler()

  // MARK: Holding the link

  func acquire(events: Bool = false) {
    lock.lock()
    users += 1
    if events { eventUsers += 1 }
    let startThread = !running
    if startThread { running = true; generation += 1 }
    let gen = generation
    lock.unlock()
    if startThread {
      let thread = Thread { [weak self] in self?.run(gen) }
      thread.name = "BrakeWiseBoard-UDP"
      thread.qualityOfService = .userInitiated
      thread.start()
    }
    if events { sendHello() }
  }

  func release(events: Bool = false) {
    lock.lock()
    users = max(0, users - 1)
    if events { eventUsers = max(0, eventUsers - 1) }
    let stopping = users == 0 && running
    var closing: Int32 = -1
    if stopping {
      running = false
      generation += 1
      // Forget the socket now: a command right after this (a new screen) must
      // wait for the next socket, not go out on this one after its BYE.
      closing = fd
      fd = -1
    }
    lock.unlock()
    if stopping {
      if closing >= 0 { send("BYE", on: closing) } // the receive thread closes it
    } else if events {
      sendHello() // drop the E flag: the tool handles its button again
    }
  }

  func addLiveListener(_ listener: @escaping (Data) -> Void) -> UUID {
    let id = UUID()
    lock.lock(); liveListeners[id] = listener; lock.unlock()
    return id
  }

  func removeLiveListener(_ id: UUID) {
    lock.lock(); liveListeners[id] = nil; lock.unlock()
  }

  func setEventSink(_ sink: (([String: Any]) -> Void)?) {
    lock.lock(); eventSink = sink; lock.unlock()
  }

  // MARK: Commands

  /// Sends `command` and returns the tool's reply to it: `OK|BUSY|ERR <WORD>`,
  /// `STATUS {json}` or, for `BUTTON 3`, `MEASUREMENT {json}`.
  func command(_ command: String, timeoutMs: Double) async throws -> String {
    let word = String(command.split(separator: " ").first ?? "")
    acquire()
    defer { release() }
    try await waitForSocket(timeoutMs: timeoutMs)

    let id = UUID()
    let reply: String? = await withCheckedContinuation { continuation in
      let finish = OnceBox(continuation)
      lock.lock()
      waiters[id] = (
        matches: { reply in
          let words = reply.split(separator: " ", maxSplits: 2).map(String.init)
          return words.first == word || (words.count > 1 && words[1] == word)
            || (word == "BUTTON" && words.first == "MEASUREMENT")
        },
        done: { finish.resume($0) }
      )
      lock.unlock()
      send(command)
      // UDP drops a datagram now and then: repeat commands that are safe to
      // repeat until the tool answers. STILL, CAPTURE and BUTTON go once.
      if Self.repeatableCommands.contains(word), !command.hasSuffix(" toggle") {
        resend(command, whileWaiting: id)
      }
      DispatchQueue.global().asyncAfter(deadline: .now() + timeoutMs / 1000) {
        finish.resume(nil)
      }
    }
    lock.lock(); waiters[id] = nil; lock.unlock()
    guard let reply else { throw Failure.noAnswer(word) }
    return reply
  }

  /// Takes a full-resolution picture and writes it to `fileUri`: `STILL`
  /// (asked again while the tool answers BUSY), then the picture the tool
  /// pushes once taken. A picture missing datagrams is asked for again.
  /// With `crop`, the picture is cut to it and enlarged before it is written.
  func takePicture(fileUri: String, timeoutMs: Double, crop: PictureCrop?) async throws -> [String: Any] {
    let deadline = Date().addingTimeInterval(timeoutMs / 1000)
    var picture: Picture?
    lock.lock()
    pictureWaiter = { received in picture = received }
    lock.unlock()
    acquire()
    defer {
      lock.lock(); pictureWaiter = nil; lock.unlock()
      release()
    }

    while true {
      let left = deadline.timeIntervalSinceNow * 1000
      guard left > 0 else { throw Failure.pictureTimeout }
      let reply = try await command("STILL", timeoutMs: min(left, 1500))
      if reply.hasPrefix("OK") { break }
      guard reply.hasPrefix("BUSY") else { throw Failure.answered(reply) }
      try await Task.sleep(nanoseconds: Self.stillRetryNs)
    }

    while true {
      lock.lock()
      let got = picture
      let partial = still.seq >= 0 && Date().timeIntervalSince(still.lastChunkAt) > Self.pictureResendAfter
      if partial { still.lastChunkAt = Date() }
      lock.unlock()
      if let got {
        guard let file = Self.fileURL(fileUri) else { throw Failure.badFileUri(fileUri) }
        try FileManager.default.createDirectory(
          at: file.deletingLastPathComponent(),
          withIntermediateDirectories: true
        )
        let cropped = crop.flatMap { Self.cropPicture(got, to: $0) }
        let jpeg = cropped?.jpeg ?? got.jpeg
        try jpeg.write(to: file, options: .atomic)
        return [
          "width": cropped?.width ?? got.width,
          "height": cropped?.height ?? got.height,
          "captureId": got.captureId,
          "bytes": jpeg.count,
        ]
      }
      guard deadline.timeIntervalSinceNow > 0 else { throw Failure.pictureTimeout }
      // Part of the picture came, then nothing: a datagram was lost.
      if partial { send("CAPTURE") }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
  }

  /// Sends `command` again every `commandResendAfter` while its waiter is registered.
  private func resend(_ command: String, whileWaiting id: UUID) {
    DispatchQueue.global().asyncAfter(deadline: .now() + Self.commandResendAfter) { [weak self] in
      guard let self else { return }
      self.lock.lock()
      let waiting = self.waiters[id] != nil
      self.lock.unlock()
      guard waiting else { return }
      self.send(command)
      self.resend(command, whileWaiting: id)
    }
  }

  // MARK: Socket

  private func send(_ message: String) {
    lock.lock()
    let socket = fd
    lock.unlock()
    send(message, on: socket)
  }

  private func send(_ message: String, on socket: Int32) {
    guard socket >= 0 else { return }
    var address = Self.toolAddress()
    let bytes = Array(message.utf8)
    _ = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        sendto(socket, bytes, bytes.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
  }

  private func sendHello() {
    lock.lock()
    let events = eventUsers > 0
    lock.unlock()
    send(events ? "HELLO \(Self.appKey) E" : "HELLO \(Self.appKey)")
  }

  private func waitForSocket(timeoutMs: Double) async throws {
    let end = Date().addingTimeInterval(timeoutMs / 1000)
    while Date() < end {
      lock.lock()
      let ready = fd >= 0
      lock.unlock()
      if ready { return }
      try await Task.sleep(nanoseconds: 20_000_000)
    }
    throw Failure.notPluggedIn
  }

  private static func toolAddress() -> sockaddr_in {
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = port.bigEndian
    inet_pton(AF_INET, Board.host, &address.sin_addr)
    return address
  }

  private func isCurrent(_ gen: Int) -> Bool {
    lock.lock(); defer { lock.unlock() }
    return running && generation == gen
  }

  /// Receive thread: opens the socket while the tool's link is up.
  private func run(_ gen: Int) {
    var buffer = [UInt8](repeating: 0, count: 2048)
    while isCurrent(gen) {
      guard Board.isLinkUp() else {
        setConnected(false)
        Thread.sleep(forTimeInterval: Self.helloPeriod)
        continue
      }
      let socket = Darwin.socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
      guard socket >= 0 else {
        Board.logger.error("UDP socket failed: \(errno, privacy: .public)")
        Thread.sleep(forTimeInterval: Self.helloPeriod)
        continue
      }
      var timeout = timeval(tv_sec: 0, tv_usec: 250_000)
      setsockopt(socket, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
      var size: Int32 = 4 * 1024 * 1024
      setsockopt(socket, SOL_SOCKET, SO_RCVBUF, &size, socklen_t(MemoryLayout<Int32>.size))

      lock.lock()
      guard running, generation == gen else {
        lock.unlock()
        close(socket)
        return
      }
      fd = socket
      lastButton = nil
      lock.unlock()

      var lastHello = Date.distantPast
      while isCurrent(gen), Board.isLinkUp() {
        if Date().timeIntervalSince(lastHello) >= Self.helloPeriod {
          lastHello = Date()
          sendHello()
          lock.lock()
          let alive = Date().timeIntervalSince(lastReceived) < Self.silentAfter
          lock.unlock()
          setConnected(alive)
        }
        let count = recv(socket, &buffer, buffer.count, 0)
        guard count > 0 else { continue } // timeout
        lock.lock(); lastReceived = Date(); lock.unlock()
        handle(Data(buffer[0..<count]))
      }

      lock.lock()
      if fd == socket { fd = -1 }
      let stillHeld = running
      lock.unlock()
      close(socket)
      if !stillHeld { break }
    }
    lock.lock()
    let held = running
    lock.unlock()
    if !held { setConnected(false) }
  }

  private func handle(_ data: Data) {
    let bytes = [UInt8](data)
    if bytes.count >= Self.headerSize, bytes[0] == UInt8(ascii: "B"), bytes[1] == UInt8(ascii: "W") {
      func u16(_ at: Int) -> Int { Int(bytes[at]) | Int(bytes[at + 1]) << 8 }
      func u32(_ at: Int) -> Int64 { Int64(u16(at)) | Int64(u16(at + 2)) << 16 }
      let kind = bytes[2]
      let seq = u32(4)
      let chunk = u16(8)
      let chunks = u16(10)
      let total = Int(u32(12))
      guard total > 0, total <= Self.maxImageBytes else { return }
      let payload = data.subdata(in: Self.headerSize..<data.count)

      if kind == Self.kindStill {
        lock.lock()
        let jpeg = still.add(payload, seq: seq, chunk: chunk, chunks: chunks, total: total)
        if let jpeg {
          // takePicture reads what this sets under the same lock.
          pictureWaiter?(Picture(jpeg: jpeg, width: u16(16), height: u16(18), captureId: u16(20)))
        }
        lock.unlock()
        guard jpeg != nil else { return }
        // Acknowledge every picture, asked for or not, so the tool stops resending.
        send("GOT \(seq)")
      } else if kind == Self.kindLive {
        lock.lock()
        let jpeg = live.add(payload, seq: seq, chunk: chunk, chunks: chunks, total: total)
        let listeners = Array(liveListeners.values)
        lock.unlock()
        guard let jpeg else { return }
        for listener in listeners { listener(jpeg) }
      }
      // Kind 3 ("NO CAMERA" placeholder): the tool is up, its camera is not.
      return
    }

    let message = String(decoding: data, as: UTF8.self)
    if message.hasPrefix("TREAD ") {
      onTread(String(message.dropFirst(6)))
      return
    }
    lock.lock()
    let matching = waiters.values.filter { $0.matches(message) }
    lock.unlock()
    for waiter in matching { waiter.done(message) }
  }

  /// `button` counts presses since the tool started; each rise is one press.
  private func onTread(_ json: String) {
    guard
      let data = json.data(using: .utf8),
      let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let count = (object["button"] as? NSNumber)?.intValue
    else { return }
    lock.lock()
    let last = lastButton
    // The first reading sets the baseline; a lower count means the tool restarted.
    lastButton = count
    lock.unlock()
    if let last, count > last { emit(["type": "buttonPressed", "count": count]) }
  }

  private func setConnected(_ value: Bool) {
    lock.lock()
    let changed = connected != value
    connected = value
    lock.unlock()
    if changed { emit(["type": value ? "connected" : "disconnected"]) }
  }

  private func emit(_ event: [String: Any]) {
    lock.lock()
    let sink = eventUsers > 0 ? eventSink : nil
    lock.unlock()
    sink?(event)
  }

  private static func fileURL(_ uri: String) -> URL? {
    if let url = URL(string: uri), url.isFileURL { return url }
    return uri.hasPrefix("/") ? URL(fileURLWithPath: uri) : nil
  }

  private static let cropJpegQuality = 0.92

  /// Cuts `picture` to `crop` and enlarges it, or nil (the picture is kept as
  /// it came) when its size does not fit the crop or it cannot be decoded.
  private static func cropPicture(_ picture: Picture, to crop: PictureCrop) -> (jpeg: Data, width: Int, height: Int)? {
    // A narrower picture of the same height is the middle of the full frame.
    let x = crop.x - (crop.frameWidth - picture.width) / 2
    guard picture.height == crop.frameHeight, picture.width <= crop.frameWidth,
          x >= 0, x + crop.width <= picture.width, crop.y >= 0, crop.y + crop.height <= picture.height
    else {
      Board.logger.warning("Picture \(picture.width)x\(picture.height) does not fit the lens crop; kept whole")
      return nil
    }
    guard let source = CGImageSourceCreateWithData(picture.jpeg as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          let part = image.cropping(to: CGRect(x: x, y: crop.y, width: crop.width, height: crop.height)),
          let context = CGContext(
            data: nil, width: crop.outputWidth, height: crop.outputHeight, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
          )
    else {
      Board.logger.warning("Picture could not be decoded for the lens crop; kept whole")
      return nil
    }
    context.interpolationQuality = .high
    context.draw(part, in: CGRect(x: 0, y: 0, width: crop.outputWidth, height: crop.outputHeight))
    let out = NSMutableData()
    guard let output = context.makeImage(),
          let destination = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil)
    else {
      Board.logger.warning("Picture could not be encoded after the lens crop; kept whole")
      return nil
    }
    CGImageDestinationAddImage(
      destination, output, [kCGImageDestinationLossyCompressionQuality: cropJpegQuality] as CFDictionary
    )
    guard CGImageDestinationFinalize(destination) else {
      Board.logger.warning("Picture could not be encoded after the lens crop; kept whole")
      return nil
    }
    return (out as Data, crop.outputWidth, crop.outputHeight)
  }
}

/// Part of a picture to keep, then enlarge (see `BoardPictureCrop` in index.ts).
struct PictureCrop {
  let frameWidth: Int
  let frameHeight: Int
  let x: Int
  let y: Int
  let width: Int
  let height: Int
  let outputWidth: Int
  let outputHeight: Int

  init(from map: [String: Any]) throws {
    func value(_ key: String) throws -> Int {
      guard let number = map[key] as? NSNumber else { throw PictureCropError.missing(key) }
      return number.intValue
    }
    frameWidth = try value("frameWidth")
    frameHeight = try value("frameHeight")
    x = try value("x")
    y = try value("y")
    width = try value("width")
    height = try value("height")
    outputWidth = try value("outputWidth")
    outputHeight = try value("outputHeight")
  }
}

enum PictureCropError: LocalizedError {
  case missing(String)

  var errorDescription: String? {
    switch self {
    case .missing(let key): return "Picture crop is missing \(key)"
    }
  }
}

/// Resumes a continuation once, whichever of the reply or the timeout comes first.
private final class OnceBox: @unchecked Sendable {
  private let lock = NSLock()
  private var continuation: CheckedContinuation<String?, Never>?

  init(_ continuation: CheckedContinuation<String?, Never>) {
    self.continuation = continuation
  }

  func resume(_ value: String?) {
    lock.lock()
    let pending = continuation
    continuation = nil
    lock.unlock()
    pending?.resume(returning: value)
  }
}
