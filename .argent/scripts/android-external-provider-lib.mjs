// Seeding with adb is allowed: the folder is shared storage served by the OS's
// ExternalStorageProvider, not another app's sandbox. The drivers only read common.png and write
// into an owned nfm-* subfolder. A script gets no device id: ANDROID_SERIAL names it.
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

export function removeFolder() {
  adb('shell', 'rm', '-rf', FOLDER)
  const left = adb('shell', `ls -d ${FOLDER} 2>/dev/null || true`).trim()

  if (left !== '') {
    throw new Error(`${FOLDER} still exists`)
  }
}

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
