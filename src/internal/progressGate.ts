/**
 * Runs `work` with a callback that forwards updates to `onProgress` until `work` settles.
 * Native can still report after that, so the gate drops those late updates.
 */
export async function withProgressGate<T, Progress>(
  onProgress: ((progress: Progress) => void) | undefined,
  work: (notify: ((progress: Progress) => void) | undefined) => Promise<T>,
): Promise<T> {
  let listening = true;

  const notify =
    onProgress === undefined
      ? undefined
      : (progress: Progress) => {
          if (listening) {
            onProgress(progress);
          }
        };

  try {
    return await work(notify);
  } finally {
    listening = false;
  }
}
