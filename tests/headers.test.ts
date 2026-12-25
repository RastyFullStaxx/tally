// The security headers in vercel.json. The browser checks in scripts/e2e.mjs run the built app under the same ones.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n")
const policy: string = JSON.parse(read("vercel.json")).headers[0].headers.find((h: { key: string }) => h.key === "Content-Security-Policy").value

test("the only script inside the page is the one the policy names, by its hash", () => {
  const inline = [...read("index.html").matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  const hashes = inline.map((text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`)
  assert.equal(/script-src ([^;]*)/.exec(policy)![1], ["'self'", ...hashes].join(" "), "the theme script changed: put this hash in vercel.json")
})

test("nothing outside Tally's own address can be loaded, sent to, or frame it", () => {
  assert.doesNotMatch(policy, /https?:|\*|unsafe-|data:|blob:/)
  assert.match(policy, /^default-src 'none';/)
  assert.match(policy, /frame-ancestors 'none'/)
})
