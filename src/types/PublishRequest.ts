/** Native publish options; AbortSignal is connected to a native operation by the JS wrapper. */
export interface PublishRequest {
  name?: string;
  folder?: string;
}
