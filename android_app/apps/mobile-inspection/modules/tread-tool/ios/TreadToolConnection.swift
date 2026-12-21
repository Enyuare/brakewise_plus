import CoreMIDI
import Foundation
import os

/// Core MIDI connection to the ATI tread tool: the iOS counterpart of
/// `plugins/tread-depth-midi/TreadDepthMidiModule.kt.template`.
///
/// The tool is a class-compliant USB MIDI 1.0 device, so iOS needs no driver.
/// Every ICD event it sends is passed to `emit` as the same payload Android
/// sends on `brakewiseTreadToolEvent`. All state lives on the main queue.
final class TreadToolConnection {
  static let eventName = "brakewiseTreadToolEvent"

  private let logger = Logger(subsystem: "com.brakewise.inspection", category: "TreadTool")
  private let emit: ([String: Any]) -> Void

  private var client = MIDIClientRef()
  private var inputPort = MIDIPortRef()
  private var outputPort = MIDIPortRef()
  private var started = false
  private var source = MIDIEndpointRef()
  private var destination = MIDIEndpointRef()

  private var desiredIllumination = 0
  private var lastSentIllumination: Int?
  private var pendingLasersOff = false
  /// Only touched on Core MIDI's receive thread.
  private var sysExAssembler = TreadToolProtocol.SysExAssembler()

  init(emit: @escaping ([String: Any]) -> Void) {
    self.emit = emit
  }

  /// Starts listening; a tool plugged in later is picked up automatically.
  func start() {
    DispatchQueue.main.async { self.startOnMain() }
  }

  func stop() {
    DispatchQueue.main.async {
      guard self.started else { return }
      // Disposing the client also disposes its ports.
      MIDIClientDispose(self.client)
      self.started = false
      self.source = 0
      self.destination = 0
      self.lastSentIllumination = nil
      self.pendingLasersOff = false
    }
  }

  /// Whether a tread tool is plugged in right now. Safe from any thread.
  func isToolPresent() -> Bool {
    Self.findEndpoint(count: MIDIGetNumberOfSources(), at: MIDIGetSource) != nil
  }

  /// ICD App -> Tool CC 17: illumination LED, 0–100%.
  func setIlluminationBrightness(_ percent: Double) {
    DispatchQueue.main.async {
      self.desiredIllumination = percent.isFinite ? min(100, max(0, Int(percent.rounded()))) : 0
      self.startOnMain()
      self.sendDesiredIllumination()
    }
  }

  /// ICD App -> Tool CC 18: ask the tool to turn its lasers off.
  func requestLasersOff() {
    DispatchQueue.main.async {
      self.pendingLasersOff = true
      self.startOnMain()
      self.sendPendingLasersOff()
    }
  }

  // MARK: - Connection

  private func startOnMain() {
    guard !started else { return }

    // Created on the main thread, so setup notifications arrive there too.
    var status = MIDIClientCreateWithBlock("BrakeWise Tread Tool" as CFString, &client) {
      [weak self] notification in
      guard notification.pointee.messageID == .msgSetupChanged else { return }
      DispatchQueue.main.async { self?.refreshEndpoints() }
    }
    guard status == noErr else {
      logger.error("Could not create MIDI client: \(status)")
      return
    }

    status = MIDIInputPortCreateWithProtocol(
      client, "Tread Tool In" as CFString, ._1_0, &inputPort
    ) { [weak self] eventList, _ in
      // The event list is only valid during this callback: copy out first.
      let words = Self.words(in: eventList)
      let changes = TreadToolProtocol.controlChanges(in: words)
      let liveDepths = (self?.sysExAssembler.feed(words) ?? [])
        .compactMap(TreadToolProtocol.liveDepthMm(fromSysEx:))
      guard !changes.isEmpty || !liveDepths.isEmpty else { return }
      DispatchQueue.main.async {
        changes.forEach { self?.handle($0) }
        liveDepths.forEach { self?.emitLiveDepth($0) }
      }
    }
    guard status == noErr else {
      logger.error("Could not create MIDI input port: \(status)")
      MIDIClientDispose(client)
      return
    }

    status = MIDIOutputPortCreate(client, "Tread Tool Out" as CFString, &outputPort)
    if status != noErr {
      // Readings still work; only LED and laser commands are unavailable.
      logger.error("Could not create MIDI output port: \(status)")
    }

    started = true
    refreshEndpoints()
  }

  /// Connects to the tool's endpoints as they appear and forgets them as they go.
  private func refreshEndpoints() {
    guard started else { return }

    let newSource = Self.findEndpoint(count: MIDIGetNumberOfSources(), at: MIDIGetSource) ?? 0
    if newSource != source {
      if source != 0 {
        let status = MIDIPortDisconnectSource(inputPort, source)
        if status != noErr { logger.debug("Tread tool source already gone: \(status)") }
      }
      source = newSource
      if source != 0 {
        let status = MIDIPortConnectSource(inputPort, source, nil)
        if status == noErr {
          logger.info("Receiving tread-depth data")
          emitConnection("toolConnected")
        } else {
          logger.error("Could not connect to the tread tool: \(status)")
          source = 0
        }
      } else {
        logger.info("Tread-depth tool removed")
        emitConnection("toolDisconnected")
      }
    }

    let newDestination =
      Self.findEndpoint(count: MIDIGetNumberOfDestinations(), at: MIDIGetDestination) ?? 0
    if newDestination != destination {
      destination = newDestination
      lastSentIllumination = nil
      if destination != 0 {
        sendDesiredIllumination()
        sendPendingLasersOff()
      } else {
        pendingLasersOff = false
      }
    }
  }

  // MARK: - Tool -> App

  /// App-level connection events (not ICD values), so an open screen can
  /// react to the tool being plugged in or removed.
  /// The probe's live depth, sent continuously; shows that MIDI is flowing.
  private func emitLiveDepth(_ depthMm: Double) {
    emit([
      "type": "liveDepth", "depthMm": depthMm, "receivedAt": Date().timeIntervalSince1970 * 1000,
    ])
  }

  private func emitConnection(_ type: String) {
    emit(["type": type, "receivedAt": Date().timeIntervalSince1970 * 1000])
  }

  private func handle(_ change: TreadToolProtocol.ControlChange) {
    guard let event = TreadToolProtocol.decode(change) else { return }

    var body: [String: Any] = ["receivedAt": Date().timeIntervalSince1970 * 1000]
    switch event {
    case .measurement(let quarterMm):
      body["type"] = "measurement"
      body["quarterMm"] = quarterMm
      body["depthMm"] = Double(quarterMm) * TreadToolProtocol.mmPerUnit
    case .invalidMeasurement:
      body["type"] = "invalidMeasurement"
    case .lasersOn:
      body["type"] = "lasersOn"
    case .lasersOff:
      pendingLasersOff = false
      body["type"] = "lasersOff"
    case .captureImage:
      body["type"] = "captureImage"
    case .reserved(let value):
      // ICD: log reserved values and ignore them; never guess a meaning.
      logger.debug("Ignoring reserved tool value \(value)")
      return
    }
    emit(body)
  }

  // MARK: - App -> Tool

  private func sendDesiredIllumination() {
    let brightness = desiredIllumination
    guard brightness != lastSentIllumination else { return }
    guard send(controller: TreadToolProtocol.illuminationController, value: UInt8(brightness)) else {
      return
    }
    lastSentIllumination = brightness
    logger.info("Set illumination brightness to \(brightness)%")
  }

  private func sendPendingLasersOff() {
    guard pendingLasersOff else { return }
    if send(
      controller: TreadToolProtocol.lasersOffController,
      value: TreadToolProtocol.lasersOffValue
    ) {
      logger.info("Requested lasers off")
    }
  }

  private func send(controller: UInt8, value: UInt8) -> Bool {
    guard destination != 0, outputPort != 0 else { return false }

    var list = MIDIEventList()
    let packet = MIDIEventListInit(&list, ._1_0)
    var word = TreadToolProtocol.controlChangeWord(controller: controller, value: value)
    // One word always fits in a fresh event list.
    _ = MIDIEventListAdd(&list, MemoryLayout<MIDIEventList>.size, packet, 0, 1, &word)

    let status = MIDISendEventList(outputPort, destination, &list)
    if status != noErr {
      logger.error("Could not send MIDI command: \(status)")
      return false
    }
    return true
  }

  // MARK: - Helpers

  private static func words(in eventList: UnsafePointer<MIDIEventList>) -> [UInt32] {
    var words: [UInt32] = []
    for packet in eventList.unsafeSequence() {
      let count = Int(packet.pointee.wordCount)
      withUnsafeBytes(of: packet.pointee.words) { raw in
        words.append(contentsOf: raw.bindMemory(to: UInt32.self).prefix(count))
      }
    }
    return words
  }

  private static func findEndpoint(
    count: Int,
    at endpoint: (Int) -> MIDIEndpointRef
  ) -> MIDIEndpointRef? {
    (0..<count).map(endpoint).first { candidate in
      var entity = MIDIEntityRef()
      var device = MIDIDeviceRef()
      if MIDIEndpointGetEntity(candidate, &entity) == noErr, entity != 0 {
        MIDIEntityGetDevice(entity, &device)
      }
      return TreadToolProtocol.matchesTool(names: [
        stringProperty(candidate, kMIDIPropertyName),
        stringProperty(candidate, kMIDIPropertyDisplayName),
        device != 0 ? stringProperty(device, kMIDIPropertyName) : nil,
        device != 0 ? stringProperty(device, kMIDIPropertyModel) : nil,
      ])
    }
  }

  private static func stringProperty(_ object: MIDIObjectRef, _ key: CFString) -> String? {
    var value: Unmanaged<CFString>?
    guard MIDIObjectGetStringProperty(object, key, &value) == noErr, let value else {
      return nil
    }
    return value.takeRetainedValue() as String
  }
}
