import Darwin
import Foundation

/// The rename half of a move request. A rename within one volume is one step, so a stop can land
/// only before it starts, and it reports no progress.
enum MoveWithinVolume {
  /// Renames `source` to `destination` when both are on one volume, replacing a same-kind
  /// destination when `overwrite`, and commits the request.
  /// - Returns: false, having changed nothing, when the rename would cross volumes.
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

  /// Renaming over a file or an empty folder is one step that either happens or changes nothing.
  /// A folder that is not empty is cleared first, after the commit, as moves always have.
  private static func rename(
    from sourceParent: FileSystemDescriptor, named sourceName: String, on device: dev_t,
    to destinationParent: FileSystemDescriptor, named destinationName: String, replacingTree: Bool,
    steps: RequestSteps
  ) throws -> Bool {
    FirstStepHoldSeam.move(at: .beforeRename).pauseIfArmed()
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

  /// One rename: 0 when it happened, or the errno that refused it. The cross-volume test seam
  /// answers EXDEV without renaming.
  private static func attempt(
    from sourceParent: FileSystemDescriptor, named sourceName: String,
    to destinationParent: FileSystemDescriptor, named destinationName: String
  ) -> Int32 {
    if MoveAcrossVolumesSeam.shared.take() { return EXDEV }
    return renameat(sourceParent.rawValue, sourceName, destinationParent.rawValue, destinationName) == 0 ? 0 : errno
  }

  /// The kernel refuses a rename across volumes with EXDEV before it checks that the destination
  /// folder is empty. Comparing devices as well means a refusal for a full folder never clears
  /// the old tree of a move that will have to copy.
  private static func isOnVolume(_ device: dev_t, _ parent: FileSystemDescriptor) throws -> Bool {
    var value = stat()
    guard fstat(parent.rawValue, &value) == 0 else { throw FileSystemError.posix("Inspect destination folder") }
    return value.st_dev == device
  }
}
