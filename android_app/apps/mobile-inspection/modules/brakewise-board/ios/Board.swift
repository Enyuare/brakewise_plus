import Darwin
import Foundation
import os

/// The BrakeWise Plus tool on its USB network (CDC-NCM). iOS sees it as a wired
/// Ethernet adapter: the tool is 192.168.7.1 and hands the device an address
/// by DHCP. Firmware 3.7.0+ talks UDP on port 5005 (`BoardUdp`,
/// docs/BRAKEWISE_PLUS_INTERFACE.md). Keep in step with
/// `android/.../BoardLink.kt`.
enum Board {
  static let host = "192.168.7.1"

  static let logger = Logger(subsystem: "com.brakewise.inspection", category: "BrakeWiseBoard")

  /// Whether an interface has an address on the tool's 192.168.7.0/24 network.
  /// Reads the interface list only and sends nothing, so it never shows the
  /// Local Network prompt; nothing contacts the tool until this is true.
  static func isLinkUp() -> Bool {
    var first: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&first) == 0, let list = first else { return false }
    defer { freeifaddrs(list) }

    for entry in sequence(first: list, next: { $0.pointee.ifa_next }) {
      let interface = entry.pointee
      guard
        (interface.ifa_flags & UInt32(IFF_UP)) != 0,
        let address = interface.ifa_addr,
        address.pointee.sa_family == sa_family_t(AF_INET)
      else { continue }
      let ipv4 = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) {
        UInt32(bigEndian: $0.pointee.sin_addr.s_addr)
      }
      if ipv4 & 0xFFFF_FF00 == 0xC0A8_0700 { return true }
    }
    return false
  }
}
