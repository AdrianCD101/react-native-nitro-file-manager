/** Whether text holds a C0 control character or DEL, which native names and titles refuse. */
export function hasControlCharacter(text: string): boolean {
  return Array.from(text).some((character) => {
    const code = character.charCodeAt(0);

    return code < 0x20 || code === 0x7f;
  });
}
