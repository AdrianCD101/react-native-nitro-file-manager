// End the example app's process the way the system does under memory pressure: SIGKILL, with
// the app in the background. Not `am force-stop`: that is a user stop, and it cancels the
// app's jobs. `run-as` sends the signal from the app's own uid, so it needs no root, only a
// debuggable build. A script gets no device id, so the serial comes from ANDROID_SERIAL.
import { execFileSync } from 'node:child_process'

const serial = process.env.ANDROID_SERIAL ?? 'emulator-5554'

const PACKAGE = 'com.nitrofilemanagerexample'

const adb = (...args) =>
  execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', stdio: 'pipe', timeout: 10_000 })

const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

/** The app's pid, or undefined when it has no process. */
function pid() {
  try {
    return adb('shell', 'pidof', PACKAGE).trim() || undefined
  } catch {
    return undefined
  }
}

// Leave the app first: a process killed while its Activity is in front is started again at
// once for that Activity, which is not the case under test.
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')

await sleep(1500)

const before = pid()

if (before === undefined) {
  throw new Error(`${PACKAGE} has no process to end.`)
}

adb('shell', 'run-as', PACKAGE, 'kill', '-9', before)

const deadline = Date.now() + 10_000

while (Date.now() < deadline) {
  // The job scheduler may already have started a new process for the job: that is a new pid.
  if (pid() !== before) {
    console.log(`process ${before} ended by SIGKILL`)
    process.exit(0)
  }

  await sleep(250)
}

throw new Error(`Process ${before} survived SIGKILL.`)
