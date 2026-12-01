/// A weak slot for process-wide indexes that must not keep their members alive.
final class WeakBox<Value: AnyObject> {
  weak var value: Value?

  init(_ value: Value) { self.value = value }
}
