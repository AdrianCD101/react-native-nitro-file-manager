// Shared by every module's QA drivers; one module's helpers stay in its own folder.

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

// Argent tests look these IDs up, so the result must not change.
export function kebab(field: string): string {
  return field.replaceAll(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
}
