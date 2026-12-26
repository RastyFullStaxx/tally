// What a first visit downloads, gzipped: `npm run sizes` after a build. Fails when a budget is passed, so weight is added
// on purpose or not at all.
import { readdirSync, readFileSync } from "node:fs"
import { gzipSync } from "node:zlib"

const DIR = "dist/assets"
const files = readdirSync(DIR)
const PARTS = {
  // Everything the first line typed needs, when pay comes included. React is half of it, and reading a line a quarter: that
  // part grows with every way of writing it understands. What only the sheets and other screens use belongs in the rest.
  "to open": { most: 135, files: files.filter((f) => /^index-.*\.js$/.test(f)) },
  // Budget, Insights, the sheets and what they share, fetched once the phone is idle. Search is a good part of it: the ways
  // people ask for something, in two languages.
  "the rest": { most: 122, files: files.filter((f) => f.endsWith(".js") && !f.startsWith("index-")) },
  styles: { most: 12, files: files.filter((f) => f.endsWith(".css")) },
}
let failed = false
for (const [name, part] of Object.entries(PARTS)) {
  const kb = part.files.reduce((n, f) => n + gzipSync(readFileSync(`${DIR}/${f}`)).length, 0) / 1024
  const over = !part.files.length || kb > part.most
  failed ||= over
  console.log(`${over ? "OVER" : "ok  "} ${name.padEnd(9)} ${kb.toFixed(1)} KB of ${part.most}`)
}
if (failed) process.exit(1)
