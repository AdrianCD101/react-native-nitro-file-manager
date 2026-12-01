// The network fixture server for Argent runs of the AN-1 background download and AN-2 background
// upload tests. Harness
// starts example/harness-server.mjs from its globalSetup; an Argent run has none, so these
// scripts start it on its own, wait for what it served, and stop it again.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** One port per platform, as the Harness runners and the example app use them. */
const PORTS = { ios: 8765, android: 8766 }

/** The record id the AN-1 driver downloads under (example/src/network/checks). */
const RECORD = 'an1'

/** The record id the AN-2 driver uploads under (example/src/network/checks). */
const UPLOAD_RECORD = 'an2'

const SERVER = fileURLToPath(new URL('../../example/harness-server.mjs', import.meta.url))

const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

const pidFile = (platform) => join(tmpdir(), `nfm-fixture-server-${platform}.pid`)

const base = (platform) => `http://localhost:${PORTS[platform]}`

/** The requests the server recorded under `record`, or undefined when it is not up. */
export async function served(platform, record = RECORD) {
  try {
    const response = await fetch(`${base(platform)}/requests/${record}`)

    return await response.json()
  } catch {
    return undefined
  }
}

/** Start the server unless one already listens on the platform's port, and wait until it answers. */
export async function startFixtureServer(platform) {
  if ((await served(platform)) !== undefined) {
    console.log(`fixture server already listening on ${PORTS[platform]}`)

    return
  }

  const child = spawn(process.execPath, [SERVER, platform], { detached: true, stdio: 'ignore' })
  child.unref()
  writeFileSync(pidFile(platform), String(child.pid))
  const deadline = Date.now() + 15_000

  while (Date.now() < deadline) {
    if ((await served(platform)) !== undefined) {
      console.log(`fixture server started on ${PORTS[platform]} (pid ${child.pid})`)

      return
    }

    await sleep(200)
  }

  throw new Error(`The fixture server did not answer on port ${PORTS[platform]}.`)
}

/** Stop the server this run started. A server that was already up is left alone. */
export function stopFixtureServer(platform) {
  const file = pidFile(platform)

  if (!existsSync(file)) {
    console.log('no fixture server of this run to stop')

    return
  }

  try {
    process.kill(Number(readFileSync(file, 'utf8')))
  } catch {
    // Already gone.
  }

  rmSync(file, { force: true })
  console.log('fixture server stopped')
}

/**
 * Wait until the server has handed the AN-1 body's last byte to the socket, at least
 * `minimumRequests` requests in. The app is not running while this waits, so whatever finished
 * the download was the system.
 */
export async function awaitBodyServed(platform, minimumRequests) {
  const deadline = Date.now() + 280_000

  while (Date.now() < deadline) {
    const requests = (await served(platform)) ?? []
    const last = requests.at(-1)

    if (requests.length >= minimumRequests && last?.finished === true) {
      const ranges = requests.map((request) => request.headers.range ?? 'whole').join(', ')
      console.log(`body served to its end after ${requests.length} request(s): ${ranges}`)

      return
    }

    await sleep(1000)
  }

  throw new Error(`The fixture server never served the AN-1 body to its end (${minimumRequests} request(s) expected).`)
}

/**
 * Wait until the server has received the whole AN-2 body, at least `minimumRequests` requests
 * in. The app is not running while this waits, so whatever finished the upload was the system.
 * With `exactly`, more requests than `minimumRequests` fail the wait: the body was sent again.
 */
export async function awaitUploadReceived(platform, minimumRequests, { exactly = false } = {}) {
  const deadline = Date.now() + 280_000

  while (Date.now() < deadline) {
    const requests = (await served(platform, UPLOAD_RECORD)) ?? []
    const last = requests.at(-1)

    if (exactly && requests.length > minimumRequests) {
      throw new Error(`The fixture server received ${requests.length} AN-2 requests; ${minimumRequests} expected.`)
    }

    if (requests.length >= minimumRequests && last?.finished === true) {
      const bytes = requests.map((request) => request.bytes).join(', ')
      console.log(`whole body received after ${requests.length} request(s): ${bytes} bytes`)

      return
    }

    await sleep(1000)
  }

  throw new Error(`The fixture server never received the whole AN-2 body (${minimumRequests} request(s) expected).`)
}
