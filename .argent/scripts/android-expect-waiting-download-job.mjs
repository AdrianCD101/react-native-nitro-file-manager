// After the kill, confirm that Android left the AN-1 transfer job waiting: for 60 s the fixture
// server sees no request after the one the kill cut, and then the job is still registered, ready
// and not running. Only then does opening the app test whether a job Android holds
// runs once the app is opened. A job the system started again by itself makes the run
// inconclusive, not failed; the AN-1 kill test covers that path, and in the background-upload runs it was about half the
// runs. A job that is gone would be scheduled again by the library at launch (ADR-0032's
// fallback), which is not the case under test either. A script gets no device id, so the serial
// comes from ANDROID_SERIAL.
import { execFileSync } from 'node:child_process'

import { served } from './network-fixture-lib.mjs'

const serial = process.env.ANDROID_SERIAL ?? 'emulator-5554'

const PACKAGE = 'com.nitrofilemanagerexample'

/** The library's JobScheduler namespace for background downloads (BackgroundDownloadJobs.kt). */
const NAMESPACE = 'nitro-file-manager.background-downloads'

const WAIT_MS = 60_000

const adb = (...args) =>
  execFileSync('adb', ['-s', serial, ...args], {
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
  })

const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

/** A run that did not reach the case under test. Nothing is wrong with the library; run again. */
const inconclusive = (reason) => new Error(`INCONCLUSIVE, not a failure: ${reason} Run the test again.`)

/** The indented block of each job of the namespace in the dump's list of registered jobs. */
function registeredJobs(dump) {
  const lines = dump.split('\n')
  const jobs = []

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]

    if (!line.trimStart().startsWith(`JOB ${NAMESPACE}:`) || !line.includes(`@${PACKAGE}/`)) {
      continue
    }

    const indent = line.length - line.trimStart().length
    const block = [line]

    for (let next = index + 1; next < lines.length; next++) {
      const inner = lines[next]

      if (inner.trim() !== '' && inner.length - inner.trimStart().length <= indent) {
        break
      }

      block.push(inner)
    }

    jobs.push(block)
  }

  return jobs
}

/** The lines of the dump's `Active jobs:` section. */
function activeJobs(dump) {
  const lines = dump.split('\n')
  const start = lines.findIndex((line) => line.startsWith('Active jobs:'))

  if (start < 0) {
    return []
  }

  const end = lines.findIndex((line, index) => index > start && line.trim() === '')

  return lines.slice(start + 1, end < 0 ? undefined : end)
}

/** The value of the first line of `block` that starts with `label`, trimmed. */
const field = (block, label) =>
  block.map((line) => line.trim()).find((line) => line.startsWith(label))?.slice(label.length).trim()

const deadline = Date.now() + WAIT_MS

while (Date.now() < deadline) {
  const requests = await served('android')

  if (requests === undefined) {
    throw new Error('The fixture server does not answer.')
  }

  if (requests.length === 0) {
    throw new Error('The fixture server saw no AN-1 request; the download was never started.')
  }

  if (requests[0].finished === true) {
    throw new Error('The AN-1 body was served to its end before the kill; the download was not running.')
  }

  if (requests.length > 1) {
    throw inconclusive(`Android started the job again by itself within ${WAIT_MS / 1000} s.`)
  }

  await sleep(1000)
}

const dump = adb('shell', 'dumpsys', 'jobscheduler')

if (activeJobs(dump).some((line) => line.includes(`@${NAMESPACE}@${PACKAGE}/`))) {
  throw inconclusive('Android is running the job again, though no request reached the server yet.')
}

const jobs = registeredJobs(dump)

if (jobs.length === 0) {
  throw new Error(
    'Android holds no AN-1 job after the kill. The library would schedule it again at launch, which is not the case under test.',
  )
}

if (jobs.length > 1) {
  throw new Error(`Android holds ${jobs.length} background download jobs; clear the app's data and start again.`)
}

const [job] = jobs
const ready = field(job, 'Ready:') ?? 'missing'

if (!ready.startsWith('true')) {
  throw inconclusive(`The job waits on a constraint (Ready: ${ready}; unsatisfied: ${field(job, 'Unsatisfied constraints:') ?? 'missing'}).`)
}

console.log(
  `after ${WAIT_MS / 1000} s: one request, the job registered, ready and not running; system stops: ${field(job, 'Num system stops:') ?? 'missing'}`,
)
