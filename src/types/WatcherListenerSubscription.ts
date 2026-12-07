/**
 * The native subscription behind `WatchSubscription`, returned by the watcher spec's
 * `addOnChangeListener`. Not exported: callers hold a `WatchSubscription`. It has the shape of
 * the public `ListenerSubscription` but its own name, because Nitrogen names each generated header
 * after its struct, and `ListenerSubscription.hpp` collides with other Nitro libraries' headers in
 * iOS apps built with static frameworks.
 */
export interface WatcherListenerSubscription {
  /** Stop delivering events to the listener. Safe to call more than once. */
  remove: () => void;
}
