import Foundation

/// The retention state persisted in a batch's `.lease` file. The raw format is
/// shared with older app builds, so the string spellings are the contract.
enum SharingLeaseRecord: Equatable {
  /// Preparation started; removable by any later sweep.
  case preparing
  /// Handoff may already have happened; a sweep grants a fresh grace period.
  case armed
  /// Presented; removable once this epoch timestamp has passed.
  case expires(TimeInterval)

  init(rawValue: String) throws {
    switch rawValue {
    case "preparing": self = .preparing
    case "armed": self = .armed
    default:
      guard let expires = Double(rawValue), expires.isFinite else {
        throw FileSystemError(.ioError, "Invalid share-cache retention record")
      }
      self = .expires(expires)
    }
  }

  var rawValue: String {
    switch self {
    case .preparing: return "preparing"
    case .armed: return "armed"
    case .expires(let expires): return String(expires)
    }
  }
}
