/** Controls whole-file writes by `File.writeText`, `File.writeBase64`, and `File.writeBytes`. */
export interface WriteOptions {
  /**
   * Append to existing contents instead of replacing them.
   * @default false
   */
  append?: boolean;
}
