// Android: the connection dies with the process, so the rerun job resends the snapshot from byte 0.
import { awaitUploadReceived } from './network-fixture-lib.mjs'

await awaitUploadReceived('android', 2)
