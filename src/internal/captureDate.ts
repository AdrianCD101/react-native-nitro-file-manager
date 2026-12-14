import type { CaptureDate } from "../types/CaptureDate";
import type { CaptureDateTags } from "../types/CaptureDateTags";

const EXIF_DATE_TIME = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const EXIF_OFFSET = /^([+-])(\d{2}):(\d{2})$/;
const MAX_OFFSET_HOURS = 14;
const MS_PER_MINUTE = 60_000;

/** Parses the raw EXIF strings once; a missing or invalid date names no capture date at all. */
export function captureDateOf(tags: CaptureDateTags): CaptureDate | undefined {
  const local = localTimeOf(tags.dateTimeOriginal);

  if (local === undefined) {
    return undefined;
  }

  const offset = offsetOf(tags.offsetTimeOriginal);

  if (offset === undefined) {
    return { local: local.text, offset: undefined, epochMs: undefined };
  }

  return {
    local: local.text,
    offset: offset.text,
    epochMs: local.asUtcMs - offset.minutes * MS_PER_MINUTE,
  };
}

function localTimeOf(value: string | undefined): { text: string; asUtcMs: number } | undefined {
  const match = value === undefined ? null : EXIF_DATE_TIME.exec(value);

  if (match === null) {
    return undefined;
  }

  const [, year = "", month = "", day = "", hour = "", minute = "", second = ""] = match;
  const parts = [year, month, day, hour, minute, second].map(Number);
  const asUtcMs = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  const roundTrip = new Date(asUtcMs);
  const actual = [
    roundTrip.getUTCFullYear(),
    roundTrip.getUTCMonth() + 1,
    roundTrip.getUTCDate(),
    roundTrip.getUTCHours(),
    roundTrip.getUTCMinutes(),
    roundTrip.getUTCSeconds(),
  ];

  // Date.UTC rolls an impossible field into the next one, so a changed field means it was invalid.
  if (actual.some((field, index) => field !== parts[index])) {
    return undefined;
  }

  return { text: `${year}-${month}-${day}T${hour}:${minute}:${second}`, asUtcMs };
}

function offsetOf(value: string | undefined): { text: string; minutes: number } | undefined {
  const match = value === undefined ? null : EXIF_OFFSET.exec(value);

  if (match === null) {
    return undefined;
  }

  const [text, sign, hours = "", minutes = ""] = match;

  if (Number(hours) > MAX_OFFSET_HOURS || Number(minutes) > 59) {
    return undefined;
  }

  const total = Number(hours) * 60 + Number(minutes);

  return { text, minutes: sign === "-" ? -total : total };
}
