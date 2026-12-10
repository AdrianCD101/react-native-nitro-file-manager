// iOS keeps the transfer across the kill, so the app's one request finishes. A second is a resend,
// as when the next launch did not find the finished task.
import { awaitUploadReceived } from './network-fixture-lib.mjs'

await awaitUploadReceived('ios', 1, { exactly: true })
