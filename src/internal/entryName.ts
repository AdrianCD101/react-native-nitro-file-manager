/**
 * One path component as native checks an entry name: not empty, `.` or `..`, and without `/` or a
 * control character.
 */
export function isEntryName(name: string): boolean {
  if (name === "" || name === "." || name === "..") {
    return false;
  }

  return !Array.from(name).some((character) => {
    const code = character.charCodeAt(0);

    return character === "/" || code < 0x20 || code === 0x7f;
  });
}
