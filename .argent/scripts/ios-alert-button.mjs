// Hands the next step the tap point of a button on an iOS system screen, found by its
// accessibility id (ALERT_BUTTON_ID) or label (ALERT_BUTTON_LABEL). The runner cannot see system
// screens, and the Photos prompts move with their library preview, so a fixed point misses.
import { execFileSync } from 'node:child_process'

const udid = process.env.ARGENT_DEVICE_ID
const id = process.env.ALERT_BUTTON_ID
const label = process.env.ALERT_BUTTON_LABEL

if (!udid || (!id && !label)) {
  throw new Error('Needs ARGENT_DEVICE_ID and ALERT_BUTTON_ID or ALERT_BUTTON_LABEL')
}

const raw = execFileSync('argent', ['run', 'describe', '--args', JSON.stringify({ udid }), '--json'], {
  encoding: 'utf8',
  stdio: 'pipe',
  timeout: 60_000,
})

const { description } = JSON.parse(raw.slice(raw.indexOf('{')))
const wanted = id ? `id="${id}"` : `AXButton "${label}"`
const line = description.split('\n').find((entry) => entry.includes(wanted))
const point = line?.match(/@\(([\d.]+),([\d.]+)\)/)

if (!point) {
  throw new Error(`No button ${id ?? label} on screen`)
}

// The e2e runner reads later steps' {{output:...}} values from this global.
globalThis.output.alertButton = { x: Number(point[1]), y: Number(point[2]) }

console.log(`${id ?? label} at (${point[1]}, ${point[2]})`)
