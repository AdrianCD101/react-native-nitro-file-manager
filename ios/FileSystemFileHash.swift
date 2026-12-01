import CryptoKit
import Darwin
import Foundation

enum FileSystemFileHash {
  /// Digest the file in bounded chunks and return lowercase hex.
  /// Memory stays at one read buffer regardless of file size.
  static func digest(_ url: URL, algorithm: HashAlgorithm, steps: RequestSteps) throws -> String {
    switch algorithm {
    case .md5: return try digest(url, Insecure.MD5(), steps)
    case .sha1: return try digest(url, Insecure.SHA1(), steps)
    case .sha256: return try digest(url, SHA256(), steps)
    case .sha512: return try digest(url, SHA512(), steps)
    }
  }

  private static func digest<Hasher: HashFunction>(_ url: URL, _ hasher: Hasher, _ steps: RequestSteps) throws -> String {
    var hasher = hasher
    try FileSystemFileIO.forEachChunk(url, beforeRead: steps.beforeStep, onOpen: steps.onOpen) { chunk in
      hasher.update(bufferPointer: chunk)
      try steps.afterChunk(bytes: chunk.count)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }
}
