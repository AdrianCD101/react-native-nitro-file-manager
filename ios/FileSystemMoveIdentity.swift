/// A rename preserves the underlying entry; EXDEV's copy/delete creates another.
enum FileSystemMoveIdentity {
  case preserved
  case replaced
}
