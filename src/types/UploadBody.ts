// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { UploadOptions } from "./UploadOptions";

/** The file's bytes are the whole request body. @see {@linkcode UploadOptions.body} */
export interface BinaryUploadBody {
  type: "binary";
}

/**
 * A `multipart/form-data` body: each of `fields` as a text part, then the file as a part named
 * `fieldName` with the file's name as its filename. On iOS the body is first written to a
 * temporary file, so it needs free space for a copy of the file.
 * @see {@linkcode UploadOptions.body}
 */
export interface MultipartUploadBody {
  type: "multipart";
  /** Form name of the file part. @default "file" */
  fieldName?: string;
  /** Text parts sent before the file, in key order. */
  fields?: Record<string, string>;
}

/** How an upload sends the file. @see {@linkcode UploadOptions.body} */
export type UploadBody = BinaryUploadBody | MultipartUploadBody;
