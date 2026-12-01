import type { MultipartRequest } from "./MultipartRequest";
import type { UploadMethod } from "./UploadMethod";

/** Native upload options. A body without `multipart` is the file's bytes alone. */
export interface UploadRequest {
  method?: UploadMethod;
  headers?: Record<string, string>;
  multipart?: MultipartRequest;
  mimeType?: string;
}
