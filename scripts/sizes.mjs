// What a first visit downloads, gzipped: `npm run sizes` after a build. Fails when a budget is passed, so weight is added
// on purpose or not at all.
import { readdirSync, readFileSync } from "node:fs"
import { gzipSync } from "node:zlib"

// The index has everything the first line typed needs, so the words the reader knows weigh there.
const BUDGET = { index: 118, SheetHost: 60, later: 25, css: 12 } // KB
const DIR = "dist/assets"
let failed = false
for (const [name, most] of Object.entries(BUDGET)) {
  const files = readdirSync(DIR).filter((f) => (name === "css" ? f.endsWith(".css") : f.startsWith(`${name}-`) && f.endsWith(".js")))
  const kb = files.reduce((n, f) => n + gzipSync(readFileSync(`${DIR}/${f}`)).length, 0) / 1024
  const over = !files.length || kb > most
  failed ||= over
  console.log(`${over ? "OVER" : "ok  "} ${name.padEnd(10)} ${kb.toFixed(1)} KB of ${most}`)
}
if (failed) process.exit(1)
