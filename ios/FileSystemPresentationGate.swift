import Foundation

/// Main owns presentation reservations across picker and share roots. Tokens are
/// never reused: an abandoned request cannot release its replacement's slot.
@MainActor
enum FileSystemPresentationGate {
  private static var owner: UUID?
  static var hasPresentation: Bool { owner != nil }

  static func acquire(_ token: UUID) throws {
    guard owner == nil else {
      throw FileSystemError(.invalidArgument, "A picker or share presentation is already in progress")
    }
    owner = token
  }

  static func release(_ token: UUID) {
    if owner == token { owner = nil }
  }
}
