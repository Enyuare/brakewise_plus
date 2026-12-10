import Foundation
import Photos
import SwiftUI
import UIKit

enum DepthUnit: String, CaseIterable, Identifiable {
    case mm
    case thirtySeconds

    var id: String { rawValue }
    var label: String { self == .mm ? "mm" : "32nds" }
    var suffix: String { self == .mm ? "mm" : "/32" }

    /// "4.37" in mm, "5.5" in 32nds of an inch.
    func value(_ mm: Double) -> String {
        switch self {
        case .mm: return String(format: "%.2f", mm)
        case .thirtySeconds: return String(format: "%.1f", mm / (25.4 / 32.0))
        }
    }
}

/// The prompt a press of the tool's button opens.
enum ButtonAction: CaseIterable, Identifiable {
    case switchCamera
    case takePicture
    case recordDepth

    var id: Self { self }
    var label: String {
        switch self {
        case .switchCamera: return "Switch camera"
        case .takePicture: return "Take picture"
        case .recordDepth: return "Record tread depth"
        }
    }
}

enum CameraChoice: String, CaseIterable, Identifiable {
    case front
    case side

    var id: String { rawValue }
    var label: String { self == .front ? "Front" : "Side" }
}

struct LogLine: Identifiable {
    enum Kind { case link, cam, cmd, evt, err }

    let id = UUID()
    let time: Date
    let kind: Kind
    let text: String
}

/// Everything the screen shows, fed by the tool over its USB network.
final class ToolModel: ObservableObject, @unchecked Sendable {
    // Connection
    @Published private(set) var toolReachable = false

    // Camera
    @Published private(set) var frame: UIImage?
    @Published private(set) var streaming = false
    @Published private(set) var frameWidth = 0
    @Published private(set) var frameHeight = 0
    @Published private(set) var lens: String?
    @Published private(set) var cameraStatus: String?
    @Published private(set) var selectedCamera: CameraChoice = .front

    // Tread depth (nil = no reading in the last 1.5 s)
    @Published private(set) var depthMm: Double?
    @Published var unit: DepthUnit =
        DepthUnit(rawValue: UserDefaults.standard.string(forKey: "depthUnit") ?? "") ?? .mm {
        didSet { UserDefaults.standard.set(unit.rawValue, forKey: "depthUnit") }
    }

    // Illumination, pictures, log
    @Published private(set) var ledPercent = 0
    @Published private(set) var pictures = 0
    @Published private(set) var takingPicture = false
    @Published private(set) var lastPictureMessage: String?
    @Published private(set) var log: [LogLine] = []

    // Tool button (firmware 3.5.0): prompt and the last recorded depth
    @Published var buttonMenuShown = false
    @Published private(set) var recordedDepthMm: Double?
    @Published private(set) var recordedDepthValid = true
    private var lastButtonCount: Int?

    private let client = BoardClient()
    private let video = MJPEGStream()
    private let tread = TreadStream()
    private var latestJpeg: Data?
    private var lastFrameAt = Date.distantPast
    private var lastDepthAt = Date.distantPast
    private var housekeeping: Timer?
    private var statusTask: Task<Void, Never>?
    private var ledTarget = 0
    private var ledSending = false
    private var running = false

    private static let fileStamp: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyyMMdd_HHmmss_SSS"
        return f
    }()

    init() {
        video.onFrame = { [weak self] image, jpeg in self?.gotFrame(image, jpeg) }
        video.onDisconnect = { [weak self] _ in self?.streamLost() }
        tread.onDepth = { [weak self] mm in
            self?.depthMm = mm
            self?.lastDepthAt = Date()
        }
        tread.onButtonCount = { [weak self] count in self?.gotButtonCount(count) }
    }

    // MARK: lifecycle

    func start() {
        guard !running else { return }
        running = true
        add(.link, "Looking for the tool at \(Board.host)")
        video.start()
        tread.start()
        statusTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.pollStatus()
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
        housekeeping = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            self?.expireStale()
        }
    }

    func stop() {
        guard running else { return }
        running = false
        video.stop()
        tread.stop()
        statusTask?.cancel()
        statusTask = nil
        housekeeping?.invalidate()
        housekeeping = nil
    }

    // MARK: inputs from the tool

    private func gotFrame(_ image: UIImage, _ jpeg: Data) {
        frame = image
        latestJpeg = jpeg
        lastFrameAt = Date()
        let w = Int(image.size.width * image.scale)
        let h = Int(image.size.height * image.scale)
        if !streaming { add(.cam, "Streaming") }
        if !streaming || w != frameWidth || h != frameHeight {
            frameWidth = w
            frameHeight = h
            streaming = true
        }
    }

    /// The first count seen (and any drop, i.e. the tool restarted) is only a
    /// baseline; every increase after it is a press.
    private func gotButtonCount(_ count: Int) {
        defer { lastButtonCount = count }
        guard let last = lastButtonCount, count > last else { return }
        add(.evt, "Tool button pressed")
        buttonMenuShown = true
    }

    func buttonChoice(_ action: ButtonAction) {
        buttonMenuShown = false
        switch action {
        case .switchCamera:
            selectCamera(selectedCamera == .front ? .side : .front)
        case .takePicture:
            takePicture()
        case .recordDepth:
            add(.cmd, "Record tread depth")
            Task {
                let result = await self.client.recordDepth()
                await MainActor.run {
                    guard let result else {
                        self.add(.err, "Record tread depth — no answer from the tool")
                        return
                    }
                    self.recordedDepthMm = result.mm
                    self.recordedDepthValid = result.valid
                    self.add(result.valid ? .evt : .err,
                             result.valid
                                 ? "Recorded depth \(self.unit.value(result.mm)) \(self.unit.suffix)"
                                 : "Recorded depth INVALID (outside 0–25 mm)")
                }
            }
        }
    }

    private func streamLost() {
        if streaming { add(.cam, "Video stopped") }
        streaming = false
    }

    private func expireStale() {
        if streaming, Date().timeIntervalSince(lastFrameAt) > 4 {
            streaming = false
            add(.cam, "No video for 4 s")
        }
        if depthMm != nil, Date().timeIntervalSince(lastDepthAt) > 1.5 {
            depthMm = nil
        }
    }

    private func pollStatus() async {
        do {
            let s = try await client.status()
            await MainActor.run {
                if !self.toolReachable { self.add(.link, "Connected to BrakeWise tool") }
                self.toolReachable = true
                self.lens = s.lens
                self.cameraStatus = s.camera_status
            }
        } catch {
            await MainActor.run {
                if self.toolReachable { self.add(.link, "Tool not reachable") }
                self.toolReachable = false
            }
        }
    }

    // MARK: commands

    func selectCamera(_ choice: CameraChoice) {
        guard choice != selectedCamera else { return }
        selectedCamera = choice
        Task {
            let ok = await self.client.selectCamera(side: choice == .side)
            await MainActor.run {
                self.add(ok ? .cmd : .err, "\(choice.label) camera" + (ok ? "" : " — not sent"))
                if ok { Task { await self.pollStatus() } }
            }
        }
    }

    /// Slider and presets. Only one request in flight; the latest value wins.
    func setLED(_ percent: Int) {
        let v = max(0, min(100, percent))
        guard v != ledPercent else { return }
        ledPercent = v
        ledTarget = v
        guard !ledSending else { return }
        ledSending = true
        Task {
            var sent = -1
            while true {
                let target = await MainActor.run { self.ledTarget }
                if target == sent { break }
                _ = await self.client.setLED(percent: target)
                sent = target
            }
            let finalValue = sent
            await MainActor.run {
                self.ledSending = false
                self.add(.cmd, "Illumination \(finalValue)%")
            }
        }
    }

    func takePicture() {
        guard !takingPicture else { return }
        takingPicture = true
        add(.cmd, "Take picture")
        let fallback = latestJpeg
        Task {
            let jpeg: Data?
            let note: String
            do {
                jpeg = try await self.client.takeStill()
                note = ""
            } catch {
                jpeg = fallback
                note = " (live frame: \(error.localizedDescription))"
            }
            let result: String
            if let jpeg {
                result = await self.save(jpeg) + note
            } else {
                result = "Picture FAILED — no image from the tool"
            }
            let gotImage = jpeg != nil
            await MainActor.run {
                self.takingPicture = false
                if gotImage { self.pictures += 1 }
                self.lastPictureMessage = result
                self.add(gotImage ? .evt : .err, result)
            }
        }
    }

    /// Keeps the picture in the app's folder (visible in the Files app) and
    /// adds it to Photos.
    private func save(_ jpeg: Data) async -> String {
        let name = "capture_\(Self.fileStamp.string(from: Date())).jpg"
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Captures", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let fileOK = (try? jpeg.write(to: dir.appendingPathComponent(name))) != nil

        var photosOK = false
        let auth = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        if auth == .authorized || auth == .limited {
            photosOK = (try? await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .photo, data: jpeg, options: nil)
            }) != nil
        }
        switch (fileOK, photosOK) {
        case (true, true): return "Saved \(name) to Photos"
        case (true, false): return "Saved \(name) (Files app; Photos not allowed)"
        case (false, true): return "Saved to Photos"
        case (false, false): return "Picture taken but could not be saved"
        }
    }

    func clearLog() { log.removeAll() }

    private func add(_ kind: LogLine.Kind, _ text: String) {
        log.insert(LogLine(time: Date(), kind: kind, text: text), at: 0)
        if log.count > 200 { log.removeLast(log.count - 200) }
    }
}
