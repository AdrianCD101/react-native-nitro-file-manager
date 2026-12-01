import Foundation

/// Debug-only fixture for the AP-19 control-character-name Harness test (T-46, ruling P-5).
/// The library refuses to create an entry whose name holds a control character, so the
/// example app seeds one natively, outside the library. The Harness test picks it through
/// scripted selection and expects the library to refuse the import.
enum HarnessControlNameFixture {
  static let directoryName = "harness-control-name"
  /// U+0001 sits inside the name, between two printable runs.
  static let fileName = "bad\u{01}name.txt"
  /// Includes NUL and high bytes so the readback proves an exact copy if the fixture is ever imported.
  static let bytes = Data([0x43, 0x54, 0x4c, 0x00, 0x01, 0x7f, 0x80, 0xff, 0x0a])

  /// Idempotent: recreates the fixture on every debug launch, replacing any earlier copy.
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
