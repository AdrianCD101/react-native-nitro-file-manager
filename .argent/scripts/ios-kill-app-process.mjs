// End the example app's process on the booted simulator with SIGKILL, as the system ends a
// process under memory pressure. Not a swipe in the app switcher: that is a user stop, which
// Apple documents as cancelling the app's background transfers (the iOS 27.2 simulator let
// the transfer finish; ADR-0032). A simulator app is a process of
// this Mac, found through the simulator's launchd. A script gets no device id, so the
// simulator comes from IOS_SIMULATOR_UDID, defaulting to the booted one.
import { execFileSync } from 'node:child_process'

const device = process.env.IOS_SIMULATOR_UDID ?? 'booted'

const BUNDLE = 'com.nitrofilemanagerexample'

const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

/** The app's pid from the simulator's launchd, or undefined when it has no process. */
function pid() {
  const jobs = execFileSync('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'], {
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 10_000,
  })

  const line = jobs.split('\n').find((job) => job.includes(`UIKitApplication:${BUNDLE}`))
  const value = Number(line?.trim().split(/\s+/)[0])

  return Number.isInteger(value) && value > 0 ? value : undefined
}

const before = pid()

if (before === undefined) {
  throw new Error(`${BUNDLE} has no process to end.`)
}

process.kill(before, 'SIGKILL')

const deadline = Date.now() + 10_000

while (Date.now() < deadline) {
  if (pid() !== before) {
    console.log(`process ${before} ended by SIGKILL`)
    process.exit(0)
  }

  await sleep(250)
}

throw new Error(`Process ${before} survived SIGKILL.`)
