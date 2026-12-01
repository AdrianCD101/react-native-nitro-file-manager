// Wait until the AN-2 body was received to its end. On iOS the transfer stays in the system's
// hands across the kill, so the one request the app started is the one that finishes. A second
// request means the body was sent again, as when the next launch did not find the finished task.
import { awaitUploadReceived } from './network-fixture-lib.mjs'

await awaitUploadReceived('ios', 1, { exactly: true })
