import { resolveEntry } from "./internal/entryResolver";
import { guard } from "./internal/guard";
import { readSlot } from "./internal/readSlot";
import type { FileSystemWatcher as FileSystemWatcherSpec } from "./specs/FileSystemWatcher.nitro";
import type { WatchChange } from "./types/WatchChange";
import type { WatcherListenerSubscription } from "./types/WatcherListenerSubscription";
import type { WatchEvent } from "./types/WatchEvent";

/**
 * An active observation returned by `File.watch` and `Directory.watch`. Call
 * {@linkcode WatchSubscription.remove} when done. An unreferenced subscription is collected and
 * stops on its own, so hold it for as long as events should arrive.
 */
export class WatchSubscription {
  /** @internal */
  static fromNative(
    native: FileSystemWatcherSpec,
    listener: (event: WatchEvent) => void,
  ): WatchSubscription {
    return new WatchSubscription(native, listener);
  }

  private constructor(native: FileSystemWatcherSpec, listener: (event: WatchEvent) => void) {
    Object.defineProperty(this, NATIVE_WATCHER, { value: native });
    Object.defineProperty(this, LISTENER, {
      value: guard(() => native.addOnChangeListener((change) => deliver(change, listener))),
      writable: true,
    });
  }

  /**
   * `true` while changes can still arrive. Turns `false` after
   * {@linkcode WatchSubscription.remove} and when the watched entry itself was
   * deleted or moved, which ends the observation after that final event.
   */
  get isActive(): boolean {
    return nativeOf(this).isActive;
  }

  /** Stop observing and release native resources. Safe to call more than once. */
  remove(): void {
    const listener = listenerOf(this);

    if (listener !== undefined) {
      Object.defineProperty(this, LISTENER, { value: undefined });
      listener.remove();
    }

    guard(() => nativeOf(this).stop());
  }
}

function deliver(change: WatchChange, listener: (event: WatchEvent) => void): void {
  const event: WatchEvent = {
    type: change.type,
    target: resolveEntry(change.uri, change.isDirectory),
  };

  if (change.newUri !== undefined) {
    event.newTarget = resolveEntry(change.newUri, change.newIsDirectory ?? change.isDirectory);
  }

  listener(event);
}

// Not a private field, so a plain-object Jest mock still matches the public type.
const NATIVE_WATCHER = Symbol("nativeWatcher");

const LISTENER = Symbol("watchListener");

type Attached = {
  readonly [NATIVE_WATCHER]?: FileSystemWatcherSpec;
  readonly [LISTENER]?: WatcherListenerSubscription;
};

function nativeOf(subscription: WatchSubscription): FileSystemWatcherSpec {
  // Only the constructor defines the symbol, always with a FileSystemWatcherSpec; foreign objects
  // and copies read undefined.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the constructor defines the symbol
  const native = readSlot(subscription as Attached, NATIVE_WATCHER);

  if (native === undefined) {
    throw new TypeError("Expected a WatchSubscription returned by watch()");
  }

  return native;
}

function listenerOf(subscription: WatchSubscription): WatcherListenerSubscription | undefined {
  // Only the constructor defines the symbol, always with a WatcherListenerSubscription or the
  // cleared undefined marker.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the constructor defines the symbol
  return readSlot(subscription as Attached, LISTENER);
}
