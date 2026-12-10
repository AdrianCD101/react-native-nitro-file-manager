import Foundation

/// Seeded natively for AP-19 (T-46): the library refuses to create a name with a control character.
enum HarnessControlNameFixture {
  static let directoryName = "harness-control-name"
  static let fileName = "bad\u{01}name.txt"
  /// NUL and high bytes, so a readback proves an exact copy if the fixture is ever imported.
  static let bytes = Data([0x43, 0x54, 0x4c, 0x00, 0x01, 0x7f, 0x80, 0xff, 0x0a])

  /// Idempotent: replaces any earlier copy on every debug launch.
  static func seed() {
    #if DEBUG
    guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
    let directory = caches.appendingPathComponent(directoryName, isDirectory: true)
    do {
      try? FileManager.default.removeItem(at: directory)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      try bytes.write(to: directory.appendingPathComponent(fileName, isDirectory: false))
    } catch {
      NSLog("HarnessControlNameFixture: seeding failed: \(error)")
    }
    #endif
  }
}
