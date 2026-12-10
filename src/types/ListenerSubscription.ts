/**
 * Owns one registered listener; call {@linkcode ListenerSubscription.remove} to stop future
 * events.
 */
export interface ListenerSubscription {
  /** Stop delivering events to the listener. Safe to call more than once. */
  remove: () => void;
}
