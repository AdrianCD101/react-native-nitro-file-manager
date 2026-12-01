// After the chooser returned: fail unless the host window (the Activity instance) was replaced.
import { verifyReplaced } from './android-recreate-lib.mjs'

await verifyReplaced()
