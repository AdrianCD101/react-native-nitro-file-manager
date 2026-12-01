// Grant the example app the notification permission before it launches, so the AN-1 and AN-2 drivers'
// own request shows no system prompt. Granting does not end the app's process.
import { execFileSync } from 'node:child_process'

const serial = process.env.ANDROID_SERIAL ?? 'emulator-5554'

execFileSync(
  'adb',
  ['-s', serial, 'shell', 'pm', 'grant', 'com.nitrofilemanagerexample', 'android.permission.POST_NOTIFICATIONS'],
  { encoding: 'utf8', stdio: 'pipe', timeout: 10_000 },
)

console.log('POST_NOTIFICATIONS granted')
