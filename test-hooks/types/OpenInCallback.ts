import type { OpenInCallbackKind } from "./OpenInCallbackKind";

/** iOS only: one open-in delegate callback, in arrival order. Android records nothing. */
export interface OpenInCallback {
  /** The `Sharing.openWith` call it belongs to; one token per call. */
  token: string;
  callback: OpenInCallbackKind;
  /** The application bundle id UIKit reported with `will-begin-sending`, when it gave one. */
  application?: string;
  /** Whether native sending was in progress when the callback arrived. */
  sending: boolean;
  /**
   * Whether the session still owned its controller and source access when the callback
   * arrived; `did-end-sending` with `true` proves retention outlived the menu.
   */
  retained: boolean;
}
