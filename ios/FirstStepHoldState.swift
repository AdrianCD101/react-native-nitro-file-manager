/// Lifecycle of one request barrier, shared by its worker and test waiter.
enum FirstStepHoldState {
  case armed, claimed, held, released, timedOut
}
