import type { SharingClient } from "../SharingClient";
import { mockAsync } from "./mockMethod";

/**
 * Fresh {@linkcode SharingClient} mock. Configure
 * `share.mockResolvedValue({ outcome: 'dismissed' })` or
 * `{ outcome: 'handed-off', activity: '...' }` for a settled sheet, or
 * `mockRejectedValue(error)` for failure. Calls retain the supplied options,
 * including text and subject, for assertions. `openWith` is independently unconfigured;
 * set `openWith.mockResolvedValue({ outcome: 'dismissed' })` or a handoff result.
 * No native I/O or UI.
 */
export function createMockSharing(): jest.Mocked<SharingClient> {
  return {
    share: mockAsync<SharingClient["share"]>("Sharing.share"),
    openWith: mockAsync<SharingClient["openWith"]>("Sharing.openWith"),
  };
}

/** Consumer replacement for Sharing; reset with {@linkcode createMockSharing}. */
export const Sharing = createMockSharing();
