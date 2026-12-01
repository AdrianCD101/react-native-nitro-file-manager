// Hermes has no WHATWG streams. The harness installs the polyfill the way an app
// would, before any suite runs, so the stream tests exercise the real library path.
import "web-streams-polyfill/polyfill";
