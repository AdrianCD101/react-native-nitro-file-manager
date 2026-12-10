import Darwin
import Foundation

/// One step, so a stop can land only before it starts; it reports no progress.
enum MoveWithinVolume {
  /// Returns false, having changed nothing, when the rename would cross volumes.
  static func rename(_ source: URL, to destination: URL, isDirectory: Bool, overwrite: Bool,
    steps: RequestSteps
  ) throws -> Bool {
    try FileSystemFileIO.withParent(source, writing: true) { sourceParent, sourceName in
      let device = try FileSystemRelocation.inspectSource(
        in: sourceParent, named: sourceName, isDirectory: isDirectory
      ).st_dev
      return try FileSystemFileIO.withParent(destination, writing: true) { destinationParent, destinationName in
        let replacesTree = try FileSystemRelocation.inspectDestination(
          in: destinationParent, named: destinationName, isDirectory: isDirectory, overwrite: overwrite)
        return try rename(
          from: sourceParent, named: sourceName, on: device,
          to: destinationParent, named: destinationName, replacingTree: replacesTree, steps: steps)
      }
    }
  }

  /// A non-empty folder destination is cleared first, after the commit, as moves always have.
  private static func rename(
    from sourceParent: FileSystemDescriptor, named sourceName: String, on device: dev_t,
    to destinationParent: FileSystemDescriptor, named destinationName: String, replacingTree: Bool,
    steps: RequestSteps
  ) throws -> Bool {
    try steps.beforeStep()
    let failure = attempt(from: sourceParent, named: sourceName, to: destinationParent, named: destinationName)
    if failure == 0 {
      FirstStepHoldSeam.move(at: .afterRename).pauseIfArmed()
      steps.commitCompletedRename()
      return true
    }
    guard failure != EXDEV else { return false }
    guard replacingTree, failure == ENOTEMPTY || failure == EEXIST else {
      throw FileSystemError.posix("Move entry", errno: failure)
    }
    guard try isOnVolume(device, destinationParent) else { return false }
    FirstStepHoldSeam.move(at: .beforeDestinationRemoval).pauseIfArmed()
    try steps.commitRename()
    try FileSystemDirectoryIO.removeTree(in: destinationParent, named: destinationName) {
      FirstStepHoldSeam.move(at: .duringDestinationRemoval).pauseIfArmed()
    }
    guard renameat(sourceParent.rawValue, sourceName, destinationParent.rawValue, destinationName) == 0 else {
      throw FileSystemError.posix("Move entry")
    }
    return true
  }

  /// 0 or the refusing errno; the cross-volume test seam answers EXDEV without renaming.
  private static func attempt(
    from sourceParent: FileSystemDescriptor, named sourceName: String,
    to destinationParent: FileSystemDescriptor, named destinationName: String
  ) -> Int32 {
    if MoveAcrossVolumesSeam.shared.take() { return EXDEV }
    return renameat(sourceParent.rawValue, sourceName, destinationParent.rawValue, destinationName) == 0 ? 0 : errno
  }

  /// The kernel answers EXDEV before checking the folder is empty, so comparing devices keeps a
  /// full-folder refusal from clearing the old tree of a move that must copy.
  private static func isOnVolume(_ device: dev_t, _ parent: FileSystemDescriptor) throws -> Bool {
    var value = stat()
    guard fstat(parent.rawValue, &value) == 0 else { throw FileSystemError.posix("Inspect destination folder") }
    return value.st_dev == device
  }
}
