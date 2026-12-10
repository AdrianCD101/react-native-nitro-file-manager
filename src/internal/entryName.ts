/** Mirrors the native entry-name check. */
export function isEntryName(name: string): boolean {
  if (name === "" || name === "." || name === "..") {
    return false;
  }

  return !Array.from(name).some((character) => {
    const code = character.charCodeAt(0);

    return character === "/" || code < 0x20 || code === 0x7f;
  });
}
