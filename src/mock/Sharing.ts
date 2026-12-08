import type { SharingClient } from "../SharingClient";
import { mockAsync, mockCancellableAsync } from "./mockMethod";

/**
 * Fresh {@linkcode SharingClient} mock. Configure
 * `share.mockResolvedValue({ outcome: 'dismissed' })` or
 * `{ outcome: 'handed-off', activity: '...' }` for a settled sheet, or
 * `mockRejectedValue(error)` for failure. Calls retain the supplied options,
 * including text and subject, for assertions. As the real `share` does, an unconfigured `share`
 * rejects `cancelled` for an already-aborted signal. `openWith` is independently unconfigured;
 * set `openWith.mockResolvedValue({ outcome: 'dismissed' })` or a handoff result.
 * No native I/O or UI.
 */
export function createMockSharing(): jest.Mocked<SharingClient> {
  return {
    share: mockCancellableAsync<SharingClient["share"]>(
      "Sharing.share",
      (_files, options) => options?.signal,
      "Sharing preparation was cancelled",
    ),
    openWith: mockAsync<SharingClient["openWith"]>("Sharing.openWith"),
  };
}

/** Consumer replacement for Sharing; reset with {@linkcode createMockSharing}. */
export const Sharing = createMockSharing();
