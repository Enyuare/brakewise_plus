import Foundation

/// The ATI tread tool's MIDI protocol (docs/ICD.md in the tool app repo),
/// kept free of CoreMIDI so it can be compiled and tested on its own.
///
/// Core MIDI delivers Universal MIDI Packets (UMP). With the MIDI 1.0
/// protocol, a Control Change is one 32-bit word of message type 0x2:
/// `[type:4][group:4][status:8][controller:8][value:8]`. Core MIDI has already
/// assembled whole messages, so the running-status and fragmentation handling
/// the Android byte parser needs does not apply here.
enum TreadToolProtocol {
  /// ICD: Control Change, MIDI channel 1 (zero-based 0), controller 16.
  static let toolChannel: UInt8 = 0
  static let toolController: UInt8 = 16

  static let measurementMax: UInt8 = 100
  static let lasersOn: UInt8 = 115
  static let lasersOff: UInt8 = 116
  static let captureImage: UInt8 = 120
  static let invalidMeasurement: UInt8 = 127
  static let mmPerUnit = 0.25

  /// App -> Tool commands (ICD), sent as Control Change on channel 1.
  static let illuminationController: UInt8 = 0x11
  static let lasersOffController: UInt8 = 0x12
  static let lasersOffValue: UInt8 = 0

  /// The product strings tool firmware has reported (note the spelling).
  static let knownProductNames = ["BrakeWise Plus Tool", "Break Tread Tool", "Brake Tread Tool"]

  struct ControlChange: Equatable {
    let channel: UInt8
    let controller: UInt8
    let value: UInt8
  }

  enum Event: Equatable {
    case measurement(quarterMm: Int)
    case invalidMeasurement
    case lasersOn
    case lasersOff
    case captureImage
    /// A value the ICD reserves: log and ignore, never guess a meaning.
    case reserved(UInt8)
  }

  /// UMP message sizes in 32-bit words, indexed by message type (high nibble).
  private static let wordsPerMessageType = [1, 1, 1, 2, 2, 4, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4]

  /// Control Change messages in a run of UMP words. Every other message type
  /// (SysEx, system messages, MIDI 2.0 voice messages) is skipped.
  static func controlChanges(in words: [UInt32]) -> [ControlChange] {
    var changes: [ControlChange] = []
    var index = 0
    while index < words.count {
      let word = words[index]
      let messageType = Int(word >> 28)
      if messageType == 0x2 {
        let status = UInt8((word >> 16) & 0xFF)
        if status & 0xF0 == 0xB0 {
          changes.append(
            ControlChange(
              channel: status & 0x0F,
              controller: UInt8((word >> 8) & 0x7F),
              value: UInt8(word & 0x7F)
            )
          )
        }
      }
      index += wordsPerMessageType[messageType]
    }
    return changes
  }

  /// Reassembles MIDI 1.0 SysEx (UMP message type 0x3) that Core MIDI splits
  /// into 6-byte packets. Feed it every word list from the input port.
  struct SysExAssembler {
    private var buffer: [UInt8] = []
    private var inMessage = false

    /// The data bytes (without F0 and F7) of each SysEx message completed in `words`.
    mutating func feed(_ words: [UInt32]) -> [[UInt8]] {
      var messages: [[UInt8]] = []
      var index = 0
      while index < words.count {
        let word = words[index]
        let messageType = Int(word >> 28)
        if messageType == 0x3, index + 1 < words.count {
          let second = words[index + 1]
          let packet: [UInt8] = [
            UInt8((word >> 8) & 0x7F), UInt8(word & 0x7F),
            UInt8((second >> 24) & 0x7F), UInt8((second >> 16) & 0x7F),
            UInt8((second >> 8) & 0x7F), UInt8(second & 0x7F),
          ]
          let data = packet.prefix(min(Int((word >> 16) & 0xF), packet.count))
          switch (word >> 20) & 0xF {
          case 0x0:  // complete in one packet
            messages.append(Array(data))
            buffer = []
            inMessage = false
          case 0x1:  // start
            buffer = Array(data)
            inMessage = true
          case 0x2:  // continue
            if inMessage { buffer += data }
          case 0x3:  // end
            if inMessage { messages.append(buffer + data) }
            buffer = []
            inMessage = false
          default:
            break
          }
        }
        index += wordsPerMessageType[messageType]
      }
      return messages
    }
  }

  /// BrakeWise Plus live telemetry: `7D 42 60` and a 35-byte body sent
  /// continuously (20 per second by default). Bytes 10-14 of the body are
  /// the probe's depth in micrometres, signed, as 5 little-endian septets.
  static let telemetryCommand: UInt8 = 0x60
  static let telemetryBodyBytes = 35

  /// The probe's live depth in mm from one SysEx message's data bytes, or nil
  /// when the message is not tool telemetry.
  static func liveDepthMm(fromSysEx data: [UInt8]) -> Double? {
    guard data.count == 3 + telemetryBodyBytes, data[0] == 0x7D, data[1] == 0x42,
          data[2] == telemetryCommand
    else { return nil }
    var micrometres: UInt32 = 0
    for i in 0..<5 {
      micrometres |= UInt32(data[3 + 10 + i] & 0x7F) << UInt32(7 * i)
    }
    return Double(Int32(bitPattern: micrometres)) / 1000
  }

  /// The tool event for a Control Change, or nil when it is not tool data.
  static func decode(_ change: ControlChange) -> Event? {
    guard change.channel == toolChannel, change.controller == toolController else {
      return nil
    }
    switch change.value {
    case 0...measurementMax: return .measurement(quarterMm: Int(change.value))
    case invalidMeasurement: return .invalidMeasurement
    case lasersOn: return .lasersOn
    case lasersOff: return .lasersOff
    case captureImage: return .captureImage
    default: return .reserved(change.value)
    }
  }

  /// One UMP word carrying a MIDI 1.0 Control Change on channel 1, group 0.
  static func controlChangeWord(controller: UInt8, value: UInt8) -> UInt32 {
    0x20B0_0000 | UInt32(controller & 0x7F) << 8 | UInt32(value & 0x7F)
  }

  /// True when any of a MIDI endpoint's names is a known tool product name.
  static func matchesTool(names: [String?]) -> Bool {
    names.compactMap { $0?.trimmingCharacters(in: .whitespaces) }.contains { name in
      knownProductNames.contains { known in
        name.caseInsensitiveCompare(known) == .orderedSame
          || name.lowercased().hasPrefix(known.lowercased() + " ")
      }
    }
  }
}
