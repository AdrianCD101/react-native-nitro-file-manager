// Host-side fixture for the Android external-provider flow (qa-pickers-external-provider-android).
// The folder lives in shared
// storage served by the system ExternalStorageProvider, which is the OS's provider, not another
// app's sandbox, so seeding it with adb is allowed. The drivers only read common.png; everything
// they write goes through the picked tree grant into an owned nfm-* subfolder they remove.
// A script gets no device id, so the serial comes from ANDROID_SERIAL, defaulting to the Pixel_10
// emulator the flows were qualified on.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const serial = process.env.ANDROID_SERIAL ?? 'emulator-5554'

export const FOLDER = '/sdcard/Download/nfm-ext-provider'

// The shared 32x32 blue PNG (120 bytes, sha256 c8c1b590...f637), as OPEN_VIEWER_FIXTURES.png.
const COMMON_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAKklEQVR4nO3NQQ0AAAjEsCPBv2UwAb9OwFrJ5LN+vQMAAAAAAAAAAIDDFhnEAX2X/8JuAAAAAElFTkSuQmCC'

const adb = (...args) =>
  execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', stdio: 'pipe', timeout: 20_000 })

/** Remove the folder and everything a failed run left in it. */
export function removeFolder() {
  adb('shell', 'rm', '-rf', FOLDER)
  const left = adb('shell', `ls -d ${FOLDER} 2>/dev/null || true`).trim()

  if (left !== '') {
    throw new Error(`${FOLDER} still exists`)
  }
}

/** Recreate the folder holding exactly common.png. */
export function seedFolder() {
  removeFolder()
  const dir = mkdtempSync(join(tmpdir(), 'nfm-ext-provider-'))

  try {
    const file = join(dir, 'common.png')
    writeFileSync(file, Buffer.from(COMMON_PNG, 'base64'))
    adb('shell', 'mkdir', '-p', FOLDER)
    adb('push', file, `${FOLDER}/common.png`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  const listed = adb('shell', 'ls', FOLDER).trim()

  if (listed !== 'common.png') {
    throw new Error(`Unexpected seed listing: ${listed}`)
  }

  console.log(`seeded ${FOLDER}/common.png`)
}
