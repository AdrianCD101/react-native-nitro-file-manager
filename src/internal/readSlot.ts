/**
 * The value [owner] keeps as its own property under [slot], or `undefined` when [owner] is
 * null or undefined, or has no own property under [slot]. The wrappers keep their native
 * object under a module-private symbol so the public type carries no private members; a
 * copy, or an object that inherits from a wrapper, has no own slot and reads `undefined`.
 */
export function readSlot<Slots extends object, Key extends keyof Slots>(
  owner: Slots | null | undefined,
  slot: Key,
): Slots[Key] | undefined {
  return owner !== null && owner !== undefined && Object.hasOwn(owner, slot)
    ? owner[slot]
    : undefined;
}
