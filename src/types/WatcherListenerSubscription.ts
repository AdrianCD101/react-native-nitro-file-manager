/**
 * The native subscription behind `WatchSubscription`. Not named `ListenerSubscription`: Nitrogen
 * names headers after structs, and that header collides with other Nitro libraries' in iOS apps
 * built with static frameworks.
 */
export interface WatcherListenerSubscription {
  /** Stop delivering events to the listener. Safe to call more than once. */
  remove: () => void;
}
