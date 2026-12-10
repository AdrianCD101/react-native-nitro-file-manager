/**
 * A `UIDocumentInteractionController` delegate callback seen by an iOS `Sharing.openWith`:
 * - `will-begin-sending`: the user chose an app; the session reports `handed-off`.
 * - `did-end-sending`: UIKit finished sending; native ownership of the original ends.
 * - `did-dismiss`: the menu disappeared, before or after sending began.
 */
export type OpenInCallbackKind = "will-begin-sending" | "did-end-sending" | "did-dismiss";
