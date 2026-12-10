import {
  array,
  boolean,
  integer,
  minValue,
  nullable,
  number,
  object,
  pipe,
  record,
  regex,
  string,
  union,
} from "valibot";
import type { InferOutput } from "valibot";

const Sha256Schema = pipe(
  string(),
  regex(/^[0-9a-f]{64}$/, "Expected a lowercase SHA-256 digest from the fixture server."),
);

const ByteCountSchema = pipe(number(), integer(), minValue(0));

// Reply of /fixture/<size>?digest=1.
export const DigestResponseSchema = object({ sha256: Sha256Schema });

// Node request headers, shared by /echo-headers, records and upload summaries.
export const RequestHeadersSchema = record(string(), union([string(), array(string())]));

const RecordedRequestSchema = object({
  method: string(),
  path: string(),
  headers: RequestHeadersSchema,
  status: number(),
});

// Reply of /requests/<id>.
export const RecordedRequestsSchema = array(RecordedRequestSchema);

export type RecordedRequest = InferOutput<typeof RecordedRequestSchema>;

// One /upload request as recorded: body bytes that arrived, and whether all did or it dropped.
const RecordedUploadSchema = object({
  method: string(),
  headers: RequestHeadersSchema,
  bytes: ByteCountSchema,
  finished: boolean(),
  dropped: boolean(),
});

// Reply of /requests/<id> for an id that only /upload recorded under.
export const RecordedUploadsSchema = array(RecordedUploadSchema);

export type RecordedUpload = InferOutput<typeof RecordedUploadSchema>;

const UploadPartSchema = object({
  name: nullable(string()),
  filename: nullable(string()),
  contentType: nullable(string()),
  size: ByteCountSchema,
  sha256: Sha256Schema,
  value: nullable(string()),
});

// Reply of /upload and of a found /uploads/<id>.
export const UploadSummarySchema = object({
  method: string(),
  headers: RequestHeadersSchema,
  size: ByteCountSchema,
  sha256: Sha256Schema,
  contentType: nullable(string()),
  parts: nullable(array(UploadPartSchema)),
});

export type UploadSummary = InferOutput<typeof UploadSummarySchema>;
