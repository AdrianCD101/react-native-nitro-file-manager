import { requireNotAborted } from "../internal/requestOperation";

/**
 * Any method type. Every function is assignable to a `void`-returning signature, so this
 * constraint accepts sync and async methods alike while `ReturnType<T>` still yields the real type.
 */
type AnyMethod = (...args: Array<never>) => void;

export function mockSync<T extends AnyMethod>(name: string) {
  return jest
    .fn<ReturnType<T>, Parameters<T>>(() => {
      throw configurationError(name);
    })
    .mockName(name);
}

export function mockAsync<T extends AnyMethod>(
  name: string,
  before?: (...args: Parameters<T>) => void,
) {
  return jest
    .fn<Promise<Awaited<ReturnType<T>>>, Parameters<T>>(async (...args) => {
      before?.(...args);
      throw configurationError(name);
    })
    .mockName(name);
}

function configurationError(name: string): Error {
  return new Error(
    `react-native-nitro-file-manager/mock: ${name} is not configured. Configure this mock with mockReturnValue, mockResolvedValue, or mockImplementation before calling it.`,
  );
}

/**
 * Unconfigured request mock with the same pre-abort semantics as the real wrapper.
 * @param message The real method's `cancelled` detail, when it has its own.
 */
export function mockCancellableAsync<T extends AnyMethod>(
  name: string,
  signalOf: (...args: Parameters<T>) => AbortSignal | undefined,
  message?: string,
) {
  return mockAsync<T>(name, (...args) => requireNotAborted(signalOf(...args), message));
}
