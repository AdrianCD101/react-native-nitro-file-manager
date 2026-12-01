import Foundation

/// Separate from registration validity. Pending records survive forget/failed
/// persist until all live owners and the process-local start/stop pair are gone.
struct PickerGrantRecord: Codable {
  var bookmark: Data
  let isDirectory: Bool
  var releasePending: Bool
}
