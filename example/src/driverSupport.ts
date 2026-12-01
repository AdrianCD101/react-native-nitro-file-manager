/** Helpers for the QA drivers of every module. One module's helpers stay in its own folder. */

/** The message of a thrown value: an `Error`'s message, or any other value as a string. */
export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Resolves after [ms] milliseconds. */
export function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * A field name as a test ID segment: each run of characters other than ASCII letters and
 * digits becomes one "-", then the whole is lowercased. Argent tests look these IDs up, so
 * the result must not change.
 */
export function kebab(field: string): string {
  return field.replaceAll(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
}
