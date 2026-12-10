import Foundation
import UIKit

/// The BrakeWise Plus tool on its USB network (CDC-NCM). The iPhone sees it as
/// a wired Ethernet adapter: the tool is 192.168.7.1 and hands the phone an
/// address by DHCP. Everything the app needs is plain HTTP on that address
/// (firmware APP_INTERFACE_BRAKEWISE_PLUS.md §3):
///
///   GET /stream        live MJPEG, multipart/x-mixed-replace, Content-Length per part
///   GET /tread.events  live tread depth, server-sent events, 20 per second
///   GET /status.json   camera status, resolution, lens, LEDs
///   GET /camera?front|side, /led?ch=1&v=0..100
///   GET /still + /capture.jpg   full-resolution picture
enum Board {
    static let host = "192.168.7.1"

    static func url(_ path: String) -> URL {
        URL(string: "http://\(host)\(path)")!
    }

    /// Sent on every request: the tool (firmware 3.6.0+) refuses requests
    /// without it, so it can only be used from the apps, not a browser.
    static let appKeyHeader = "X-BrakeWise-Key"
    static let appKey = "bef241eb9bdc4382b2815fabdd5bd23a"

    /// URLSession configuration that carries the app key on every request.
    static func sessionConfig() -> URLSessionConfiguration {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.httpAdditionalHeaders = [appKeyHeader: appKey]
        return cfg
    }
}

struct BoardStatus: Decodable {
    let camera: String?
    let lens: String?
    let camera_status: String?
    let width: Int?
    let height: Int?
    let fps: Int?
    let capture_id: Int?
    let capture_busy: Bool?
    let led1: Int?
}

enum BoardError: LocalizedError {
    case http(String, Int)
    case timeout

    var errorDescription: String? {
        switch self {
        case let .http(path, code): return "\(path) answered HTTP \(code)"
        case .timeout: return "the tool took too long to take the picture"
        }
    }
}

/// Short requests to the tool (status, camera, LEDs, stills).
final class BoardClient: @unchecked Sendable {
    private let session: URLSession

    init() {
        let cfg = Board.sessionConfig()
        cfg.timeoutIntervalForRequest = 4
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        cfg.httpMaximumConnectionsPerHost = 2
        session = URLSession(configuration: cfg)
    }

    func get(_ path: String, timeout: TimeInterval = 4) async throws -> (Data, HTTPURLResponse) {
        var req = URLRequest(url: Board.url(path))
        req.timeoutInterval = timeout
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (data, http)
    }

    func status() async throws -> BoardStatus {
        let (data, resp) = try await get("/status.json", timeout: 3)
        guard resp.statusCode == 200 else { throw BoardError.http("/status.json", resp.statusCode) }
        return try JSONDecoder().decode(BoardStatus.self, from: data)
    }

    /// Front = lens A, side = lens B on the dual-lens head.
    func selectCamera(side: Bool) async -> Bool {
        let path = side ? "/camera?side" : "/camera?front"
        return (try? await get(path).1.statusCode) == 200
    }

    /// "Record tread depth" from the button menu (firmware 3.5.0): the tool
    /// records the depth it sampled at the button press and returns it in mm.
    /// Returns nil if the tool did not answer; `valid` is false outside 0–25 mm.
    func recordDepth() async -> (mm: Double, valid: Bool)? {
        guard let (data, resp) = try? await get("/button?action=3"), resp.statusCode == 200,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (obj["ok"] as? Bool) == true,
              let mm = (obj["measurement_mm"] as? NSNumber)?.doubleValue
        else { return nil }
        return (mm, (obj["measurement_valid"] as? Bool) ?? false)
    }

    /// Illumination LED in percent (same as MIDI CC17 on the tablet app).
    func setLED(percent: Int) async -> Bool {
        let v = max(0, min(100, percent))
        return (try? await get("/led?ch=1&v=\(v)").1.statusCode) == 200
    }

    /// Full-resolution still: GET /still starts it (202, or 503 while one is
    /// already being taken), then /capture.jpg serves it once ready (503
    /// meanwhile). 0.5–2 s, 6 s worst case.
    func takeStill() async throws -> Data {
        let previousId = (try? await status())?.capture_id ?? -1
        let deadline = Date().addingTimeInterval(8)

        while true {
            let (_, resp) = try await get("/still")
            if resp.statusCode == 202 { break }
            if resp.statusCode != 503 || Date() > deadline {
                throw BoardError.http("/still", resp.statusCode)
            }
            try await Task.sleep(nanoseconds: 250_000_000)
        }

        while Date() < deadline {
            try await Task.sleep(nanoseconds: 250_000_000)
            let (data, resp) = try await get("/capture.jpg", timeout: 6)
            switch resp.statusCode {
            case 200:
                let id = resp.value(forHTTPHeaderField: "X-Capture-Id").flatMap { Int($0) }
                if id == nil || id != previousId { return data }
            case 503, 404:
                continue // still being taken
            default:
                throw BoardError.http("/capture.jpg", resp.statusCode)
            }
        }
        throw BoardError.timeout
    }
}

/// Live video: reads the MJPEG stream and hands over every complete JPEG.
/// Reconnects by itself (every second) while running.
final class MJPEGStream: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    /// Called on the main queue with each decoded frame and its JPEG bytes.
    var onFrame: ((UIImage, Data) -> Void)?
    /// Called on the main queue when the stream connection ends.
    var onDisconnect: ((String) -> Void)?

    private var session: URLSession?
    private var running = false
    private var buffer = Data()
    private let delegateQueue: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 1
        q.name = "MJPEGStream"
        return q
    }()

    private static let headerEnd = Data("\r\n\r\n".utf8)

    /// Main thread only.
    func start() {
        guard !running else { return }
        running = true
        connect()
    }

    /// Main thread only.
    func stop() {
        running = false
        session?.invalidateAndCancel()
        session = nil
    }

    private func connect() {
        guard running else { return }
        let cfg = Board.sessionConfig()
        cfg.timeoutIntervalForRequest = 8 // the stream pauses ~1-2 s while a still is taken
        cfg.timeoutIntervalForResource = 7 * 24 * 3600
        let s = URLSession(configuration: cfg, delegate: self, delegateQueue: delegateQueue)
        session = s
        delegateQueue.addOperation {
            self.buffer.removeAll(keepingCapacity: true)
            self.partMode = false
            self.partLength = -1
        }
        s.dataTask(with: Board.url("/stream")).resume()
    }

    /// URLSession understands multipart/x-mixed-replace itself: it strips the
    /// part headers and calls this once per part (mime image/jpeg, length from
    /// the part's Content-Length), then delivers only the JPEG bytes. In that
    /// mode each part is one frame; otherwise fall back to parsing the raw
    /// multipart body in `parseFrames()`.
    private var partMode = false
    private var partLength: Int64 = -1

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        if response.mimeType?.hasPrefix("image/") == true {
            if partMode { emitPart() } // previous part ended without reaching its length
            partMode = true
            partLength = response.expectedContentLength
            buffer.removeAll(keepingCapacity: true)
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        buffer.append(data)
        if partMode {
            if partLength > 0, buffer.count >= partLength { emitPart() }
        } else {
            parseFrames()
        }
    }

    /// Hands over the JPEG collected for the current part, if any.
    private func emitPart() {
        let jpeg = buffer
        buffer.removeAll(keepingCapacity: true)
        partLength = -1
        deliver(jpeg)
    }

    private func deliver(_ jpeg: Data) {
        guard !jpeg.isEmpty, let image = UIImage(data: jpeg) else { return }
        // Decode here, off the main thread, so scrolling stays smooth.
        let ready = image.preparingForDisplay() ?? image
        DispatchQueue.main.async { self.onFrame?(ready, jpeg) }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        session.finishTasksAndInvalidate()
        let reason = error?.localizedDescription ?? "stream closed"
        DispatchQueue.main.async {
            self.onDisconnect?(reason)
            guard self.running, self.session === session else { return }
            self.session = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.connect() }
        }
    }

    /// Each part: "--brakewiseframe\r\nContent-Type: image/jpeg\r\n
    /// Content-Length: N\r\n\r\n" then N bytes of JPEG.
    private func parseFrames() {
        while true {
            guard let end = buffer.range(of: Self.headerEnd) else {
                if buffer.count > 4_000_000 { buffer.removeAll() } // never a sane header
                return
            }
            let header = String(decoding: buffer[buffer.startIndex..<end.lowerBound], as: UTF8.self)
            var length = -1
            for line in header.split(whereSeparator: { $0 == "\r" || $0 == "\n" }) {
                let parts = line.split(separator: ":", maxSplits: 1)
                if parts.count == 2,
                   parts[0].trimmingCharacters(in: .whitespaces).lowercased() == "content-length" {
                    length = Int(parts[1].trimmingCharacters(in: .whitespaces)) ?? -1
                }
            }
            if length <= 0 {
                buffer.removeSubrange(buffer.startIndex..<end.upperBound)
                continue
            }
            let bodyStart = end.upperBound
            guard buffer.distance(from: bodyStart, to: buffer.endIndex) >= length else { return }
            let bodyEnd = buffer.index(bodyStart, offsetBy: length)
            let jpeg = Data(buffer[bodyStart..<bodyEnd])
            buffer.removeSubrange(buffer.startIndex..<bodyEnd)
            deliver(jpeg)
        }
    }
}

/// Live tread depth from GET /tread.events: lines of `data: {"mm":4.370,...}`.
/// Reconnects by itself while running.
final class TreadStream: @unchecked Sendable {
    /// Called on the main queue with the depth in mm (0.00 at rest).
    var onDepth: ((Double) -> Void)?
    /// Called on the main queue with the tool's button-press count (firmware
    /// 3.5.0+); it goes up by one per press.
    var onButtonCount: ((Int) -> Void)?

    private var task: Task<Void, Never>?

    func start() {
        guard task == nil else { return }
        let deliver: @Sendable (Double) -> Void = { [weak self] mm in
            DispatchQueue.main.async { self?.onDepth?(mm) }
        }
        let deliverButton: @Sendable (Int) -> Void = { [weak self] count in
            DispatchQueue.main.async { self?.onButtonCount?(count) }
        }
        task = Task.detached(priority: .userInitiated) {
            let cfg = Board.sessionConfig()
            cfg.timeoutIntervalForRequest = 5
            cfg.timeoutIntervalForResource = 7 * 24 * 3600
            let session = URLSession(configuration: cfg)
            while !Task.isCancelled {
                do {
                    let (bytes, resp) = try await session.bytes(from: Board.url("/tread.events"))
                    guard (resp as? HTTPURLResponse)?.statusCode == 200 else {
                        throw URLError(.badServerResponse)
                    }
                    for try await line in bytes.lines {
                        if Task.isCancelled { break }
                        guard line.hasPrefix("data:") else { continue }
                        let json = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                        if let data = json.data(using: .utf8),
                           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                           let mm = (obj["mm"] as? NSNumber)?.doubleValue {
                            deliver(mm)
                            if let button = (obj["button"] as? NSNumber)?.intValue {
                                deliverButton(button)
                            }
                        }
                    }
                } catch {
                    // Tool unplugged or not reachable yet: try again shortly.
                }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
            session.invalidateAndCancel()
        }
    }

    func stop() {
        task?.cancel()
        task = nil
    }
}
