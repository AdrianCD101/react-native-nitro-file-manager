import type { OpenInCallbackKind } from "./OpenInCallbackKind";

/**
 * Test-only record of one open-in delegate callback, in arrival order, read through
 * `SharingTestHooks.openInCallbacks()`. iOS only; Android records nothing.
 */
export interface OpenInCallback {
  /** The open-in request the callback belongs to. One `Sharing.openWith` call has one token. */
  token: string;
  callback: OpenInCallbackKind;
  /** The application bundle id UIKit reported with `will-begin-sending`, when it gave one. */
  application?: string;
  /** Whether native sending was in progress when the callback arrived. */
  sending: boolean;
  /**
   * Whether the session still owned its controller and source access when the callback
   * arrived. `did-end-sending` with `retained: true` proves retention outlived the menu.
   */
  retained: boolean;
}
