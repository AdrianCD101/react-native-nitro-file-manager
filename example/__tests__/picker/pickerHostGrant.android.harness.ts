import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { AUTHORITY, pickGranted } from "./pickerHarnessSupport";

/**
 * L3, host-owned grant: a persistable grant the host app took itself is never taken,
 * released or revoked by the library. `takeHostGrant` stands in for an app that persisted
 * the tree before the library saw it; `hasPersistedGrant` reads the system's persisted URI
 * permissions, so the assertion is on the OS state and not on a library counter. The
 * library-owned control proves the getter moves. Balanced release of a library-owned grant
 * needs every live holder gone, which JS garbage collection cannot promise, so it is not
 * asserted here. Sources stay ASCII only.
 */
const TREE_URI = `content://${AUTHORITY}/tree/root`;

describe("Picker host-owned grants (Android)", () => {
  const tokens: Array<string> = [];

  // Registered before the backing, so these hooks run before it is removed.
  afterAll(async () => {
    for (const token of tokens.splice(0)) {
      try {
        await Picker.forget(token);
      } catch {
        // Already forgotten by the test.
      }
    }

    PickerTestHooks.revokeGrant(TREE_URI);
    PickerTestHooks.reset();
  });

  const backing = setupCacheRoot("harness-saf");

  async function persist(entry: Parameters<typeof Picker.persist>[0]): Promise<string> {
    const token = await Picker.persist(entry);
    tokens.push(token);

    return token;
  }

  beforeAll(async () => {
    await backing.createFile("granted.txt").writeText("granted\n");
  });

  beforeEach(() => {
    PickerTestHooks.revokeGrant(TREE_URI);
    PickerTestHooks.reset();
  });

  it("hasPersistedGrant reads the system: absent, taken by the host, revoked", () => {
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(false);
    PickerTestHooks.takeHostGrant(TREE_URI);
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(true);
    expect(PickerTestHooks.grantsAcquired).toBe(0);
    PickerTestHooks.revokeGrant(TREE_URI);
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(false);
  });

  it("control: a grant the library takes is counted and persisted", async () => {
    const file = await pickGranted("granted.txt");
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(false);
    await persist(file);
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(true);
  });

  it("L3: a host-owned grant survives persist and forget, and the library releases nothing", async () => {
    PickerTestHooks.takeHostGrant(TREE_URI);
    const file = await pickGranted("granted.txt");
    const first = await persist(file);
    const second = await persist(file);
    // The host already held the grant, so the library took nothing.
    expect(PickerTestHooks.grantsAcquired).toBe(0);
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(true);

    const restored = await Picker.restore(first);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("granted\n");

    await Picker.forget(first);
    await Picker.forget(second);
    expect((await rejection(Picker.restore(first))).code).toBe("notFound");
    expect((await rejection(Picker.restore(second))).code).toBe("notFound");

    // Every registration is gone; the host's grant is neither released nor revoked.
    expect(PickerTestHooks.grantsReleased).toBe(0);
    expect(PickerTestHooks.hasPersistedGrant(TREE_URI)).toBe(true);
    expect(await file.text()).toBe("granted\n");
  });
});
