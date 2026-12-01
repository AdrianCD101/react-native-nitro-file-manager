// Host recreation trigger shared by the SH13 / AP-20 / A3 flows (September 29, 2026).
// `font_scale` is outside MainActivity's android:configChanges, so changing it destroys and
// creates the host Activity. A script gets no device id, so the serial comes from ANDROID_SERIAL,
// defaulting to the Pixel_10 emulator the flows were qualified on.
//
// The Activity's ActivityRecord survives a relaunch; its WindowState does not. The window hash
// printed by `dumpsys window windows` is therefore the host-side Activity-instance witness: the
// script fails unless it changed, so a flow that reaches its next step really recreated the host.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const serial = process.env.ANDROID_SERIAL ?? 'emulator-5554'

const PACKAGE = 'com.nitrofilemanagerexample'

const LOG = join(tmpdir(), 'nfm-host-recreation.log')

const MARK = join(tmpdir(), 'nfm-host-window-mark.json')

const adb = (...args) =>
  execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', stdio: 'pipe', timeout: 10_000 })

const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

/** The host window token, e.g. `ea50cfe`, or undefined while the app has no window. */
export function hostWindow() {
  const out = adb('shell', 'dumpsys', 'window', 'windows')
  const match = out.match(new RegExp(`Window\\{([0-9a-f]+) u0 ${PACKAGE}/${PACKAGE}\\.MainActivity\\}`))

  return match?.[1]
}

export function fontScale() {
  return adb('shell', 'settings', 'get', 'system', 'font_scale').trim()
}

function note(line) {
  console.log(line)
  appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`)
}

/** Set the font scale without asserting a recreation (normalization and cleanup). */
export function setScale(scale) {
  adb('shell', 'settings', 'put', 'system', 'font_scale', scale)
  note(`font_scale set to ${scale}`)
}

/** Change the font scale and require the host window to be replaced. */
export async function recreateHost(scale) {
  const before = hostWindow()

  if (before === undefined) {
    throw new Error('No MainActivity window: the app is not in front.')
  }

  if (fontScale() === scale) {
    throw new Error(`font_scale is already ${scale}: nothing to recreate.`)
  }

  adb('shell', 'settings', 'put', 'system', 'font_scale', scale)
  const deadline = Date.now() + 15_000

  while (Date.now() < deadline) {
    await sleep(250)
    const after = hostWindow()

    if (after !== undefined && after !== before) {
      note(`host recreated: window ${before} -> ${after}, font_scale ${scale}`)

      return
    }
  }

  throw new Error(`Host window stayed ${before} after font_scale ${scale}.`)
}

/**
 * A full-screen chooser (DocumentsUI) leaves the host stopped, and Android relaunches a stopped
 * Activity only when it is next shown. So the trigger is split: `markAndSetScale` records the
 * host window and changes the font scale while the chooser is up, and `verifyReplaced` runs
 * after the chooser returned and fails unless the host window differs from the marked one.
 */
export function markAndSetScale(scale) {
  const before = hostWindow()

  if (before === undefined) {
    throw new Error('No MainActivity window to mark.')
  }

  if (fontScale() === scale) {
    throw new Error(`font_scale is already ${scale}: nothing to recreate.`)
  }

  writeFileSync(MARK, JSON.stringify({ window: before, scale }))
  adb('shell', 'settings', 'put', 'system', 'font_scale', scale)
  note(`host window ${before} marked, font_scale set to ${scale} (relaunch is deferred while the host is stopped)`)
}

export async function verifyReplaced() {
  const mark = JSON.parse(readFileSync(MARK, 'utf8'))
  const deadline = Date.now() + 15_000

  while (Date.now() < deadline) {
    const after = hostWindow()

    if (after !== undefined && after !== mark.window) {
      note(`host recreated: window ${mark.window} -> ${after}, font_scale ${mark.scale}`)
      rmSync(MARK, { force: true })

      return
    }

    await sleep(250)
  }

  throw new Error(`Host window stayed ${mark.window} after font_scale ${mark.scale}.`)
}
