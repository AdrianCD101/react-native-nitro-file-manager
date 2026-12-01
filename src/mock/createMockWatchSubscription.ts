import type { WatchEvent } from "../types/WatchEvent";
import type { WatchSubscription } from "../WatchSubscription";

/**
 * A mock {@linkcode WatchSubscription} that a test drives by hand through
 * {@linkcode MockWatchSubscription.emit}.
 */
export interface MockWatchSubscription extends jest.Mocked<WatchSubscription> {
  /**
   * Deliver an event to the listener as the native watcher would. A `deleted` or
   * `renamed` event whose target is the watched entry ends the subscription
   * afterwards, so `isActive` turns false. Nothing is delivered once inactive.
   */
  emit(event: WatchEvent): void;
}

/**
 * Create a mock subscription for a `watch()` listener. Configure an entry's
 * `watch` mock to return one and emit events from the test:
 *
 * ```ts
 * file.watch.mockImplementation((listener) => createMockWatchSubscription(listener, file.uri))
 * const subscription = file.watch(handler)
 * subscription.emit({ type: 'modified', target: file })
 * ```
 * @param listener The listener the code under test passed to `watch()`.
 * @param watchedUri The watched entry's URI; a terminal event for it ends the subscription.
 */
export function createMockWatchSubscription(
  listener: (event: WatchEvent) => void,
  watchedUri?: string,
): MockWatchSubscription {
  let active = true;

  const subscription: MockWatchSubscription = {
    get isActive() {
      return active;
    },
    remove: jest
      .fn<void, []>(() => {
        active = false;
      })
      .mockName("WatchSubscription.remove"),
    emit(event) {
      if (!active) {
        return;
      }

      listener(event);
      const terminal = event.type === "deleted" || event.type === "renamed";

      if (terminal && watchedUri !== undefined && event.target.uri === watchedUri) {
        active = false;
      }
    },
  };

  return subscription;
}
