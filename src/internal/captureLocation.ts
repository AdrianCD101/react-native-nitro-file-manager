import type { CaptureLocation } from "../types/CaptureLocation";

const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

/** Checks the raw coordinates once; unusable ones name no location at all. */
export function captureLocationOf(
  location: CaptureLocation | undefined,
): CaptureLocation | undefined {
  if (location === undefined) {
    return undefined;
  }

  const { latitude, longitude } = location;
  // NaN fails both comparisons, so a coordinate with a zero denominator is dropped here too.
  const isOnEarth = Math.abs(latitude) <= MAX_LATITUDE && Math.abs(longitude) <= MAX_LONGITUDE;
  // Some cameras write zeros when they have no fix.
  const hasFix = latitude !== 0 || longitude !== 0;

  return isOnEarth && hasFix ? location : undefined;
}
