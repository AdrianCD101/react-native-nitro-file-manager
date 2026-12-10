import type { SharingClient } from "../SharingClient";
import { mockAsync, mockCancellableAsync } from "./mockMethod";

/**
 * Fresh {@linkcode SharingClient} mock, with no native I/O or UI. Configure `share` and
 * `openWith` with `mockResolvedValue({ outcome: 'dismissed' })`, a `handed-off` result, or
 * `mockRejectedValue(error)`. As the real `share` does, an unconfigured `share` rejects
 * `cancelled` for an already-aborted signal.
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
