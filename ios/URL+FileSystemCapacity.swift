import Foundation
import NitroModules

extension URL {
  func fileSystemTotalCapacity() throws -> Double {
    let capacity: Int?
    do {
      capacity = try resourceValues(forKeys: [.volumeTotalCapacityKey]).volumeTotalCapacity
    } catch {
      throw FileSystemError(.ioError, "Unable to query total disk space: \(error.localizedDescription)")
    }

    guard let capacity, capacity >= 0 else {
      throw FileSystemError(.ioError, "Total disk capacity is unavailable")
    }
    return Double(capacity)
  }

  func fileSystemAvailableCapacity() throws -> Double {
    let capacity: Int64?
    do {
      let values = try resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
      if let importantCapacity = values.volumeAvailableCapacityForImportantUsage {
        capacity = importantCapacity
      } else {
        // A missing resource value permits fallback; a thrown query error does not.
        let ordinaryValues = try resourceValues(forKeys: [.volumeAvailableCapacityKey])
        capacity = ordinaryValues.volumeAvailableCapacity.map { Int64($0) }
      }
    } catch {
      throw FileSystemError(.ioError, "Unable to query available disk space: \(error.localizedDescription)")
    }

    guard let capacity, capacity >= 0 else {
      throw FileSystemError(.ioError, "Available disk capacity is unavailable")
    }
    return Double(capacity)
  }
}
