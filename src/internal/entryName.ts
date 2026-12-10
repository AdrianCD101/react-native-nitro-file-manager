import { hasControlCharacter } from "./controlCharacters";

/** Mirrors the native entry-name check. */
export function isEntryName(name: string): boolean {
  if (name === "" || name === "." || name === "..") {
    return false;
  }

  return !name.includes("/") && !hasControlCharacter(name);
}
