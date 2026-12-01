/**
 * Test-only. One `UIDocumentInteractionController` delegate callback observed by an
 * iOS open-in session (`Sharing.openWith`).
 *
 * - `will-begin-sending`: the user chose an application; the session reports `handed-off`.
 * - `did-end-sending`: UIKit finished sending; native ownership of the original ends.
 * - `did-dismiss`: the open-in menu disappeared, before or after sending began.
 */
export type OpenInCallbackKind = "will-begin-sending" | "did-end-sending" | "did-dismiss";
