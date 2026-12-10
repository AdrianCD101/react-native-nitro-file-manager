/** Own properties only, so a copy or an object inheriting from a wrapper reads `undefined`. */
export function readSlot<Slots extends object, Key extends keyof Slots>(
  owner: Slots | null | undefined,
  slot: Key,
): Slots[Key] | undefined {
  return owner !== null && owner !== undefined && Object.hasOwn(owner, slot)
    ? owner[slot]
    : undefined;
}
