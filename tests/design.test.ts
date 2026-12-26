// The look's floors, read from the stylesheet itself: every text colour on every surface it's used on, in both themes, and
// no colour or size from outside the scales.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import test from "node:test"
import { KEEPSAKES } from "../src/lib/categories.ts"

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
const block = (selector: string) => {
  const from = css.indexOf(`\n${selector} {`)
  return Object.fromEntries([...css.slice(from, css.indexOf("\n}", from)).matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))
}
const THEMES = { night: block(":root"), paper: block(":root.light") }

const channel = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const light = (c: number[]) => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2])
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const over = (top: number[], alpha: number, under: number[]) => top.map((c, i) => c * alpha + under[i] * (1 - alpha))
const WHITE = [1, 1, 1]

test("text is at least 4.5 to 1 on every surface, in both themes", () => {
  for (const [name, t] of Object.entries(THEMES)) {
    const press = (surface: string) => (name === "night" ? over(WHITE, 0.06, rgb(surface)) : over([96 / 255, 70 / 255, 24 / 255], 0.08, rgb(surface)))
    for (const surface of ["bg", "card", "raised"]) {
      for (const ink of ["ink", "muted", "faint", "gold", "mint", "coral", "lime"]) {
        for (const [where, under] of [
          [surface, rgb(t[surface])],
          [`a pressed ${surface}`, press(t[surface])],
        ] as const) {
          const ratio = contrast(rgb(t[ink]), under)
          assert.ok(ratio >= 4.5, `${name}: ${ink} on ${where} is ${ratio.toFixed(2)}`)
        }
      }
    }
    assert.ok(contrast(rgb(t["on-gold"]), rgb(t["gold-fill"])) >= 4.5, `${name}: a gold button's label`)
    // The heatmap's strongest shade still carries its numbers.
    assert.ok(contrast(rgb(t.ink), over(rgb(t.heat), 0.42, rgb(t.card))) >= 4.5, `${name}: the heatmap`)
  }
})

test("more contrast is more, in both themes", () => {
  const more = css.slice(css.indexOf("@media (prefers-contrast: more)"))
  for (const [name, selector] of [
    ["night", ":root"],
    ["paper", ":root.light"],
  ] as const) {
    const from = more.indexOf(`\n  ${selector} {`)
    const stronger = Object.fromEntries([...more.slice(from, more.indexOf("\n  }", from)).matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))
    const [t, press] = [THEMES[name], name === "night" ? over(WHITE, 0.16, rgb(THEMES[name].raised)) : over(rgb(THEMES[name].ink), 0.14, rgb(THEMES[name].raised))]
    for (const ink of ["muted", "faint"]) {
      assert.ok(contrast(rgb(stronger[ink]), rgb(t.card)) > contrast(rgb(t[ink]), rgb(t.card)), `${name}: ${ink}`)
      assert.ok(contrast(rgb(stronger[ink]), press) >= 4.5, `${name}: ${ink} on a stronger field is ${contrast(rgb(stronger[ink]), press).toFixed(2)}`)
    }
  }
})

test("the chosen option of a few stands out from its track, and carries its label", () => {
  const { night, paper } = THEMES
  const track = over(WHITE, 0.06, rgb(night.card))
  assert.ok(contrast(rgb(night.chosen), track) >= 1.6, `${contrast(rgb(night.chosen), track).toFixed(2)} on the night track`)
  for (const [name, t] of Object.entries({ night, paper })) assert.ok(contrast(rgb(t.ink), rgb(t.chosen)) >= 4.5, name)
})

test("a switch reads the same way in both themes: its knob stands out, on and off", () => {
  for (const [name, t] of Object.entries(THEMES)) {
    assert.ok(contrast(rgb(t.knob), rgb(t.off)) >= 3, `${name}: off`)
    assert.ok(contrast(rgb(t["on-gold"]), rgb(t["gold-fill"])) >= 3, `${name}: on`)
  }
})

test("marks and category colours are at least 3 to 1 on a card", () => {
  for (const [name, t] of Object.entries(THEMES))
    for (const [token, hex] of Object.entries(t))
      if (token.startsWith("cat-") || ["spent", "rose", "indigo", "brown", "plum", "cyan"].includes(token)) {
        const ratio = contrast(rgb(hex), rgb(t.card))
        assert.ok(ratio >= 3, `${name}: ${token} is ${ratio.toFixed(2)}`)
      }
})

test("every picture there is to pick has a file and a colour", () => {
  for (const art of Object.keys(KEEPSAKES)) {
    assert.ok(existsSync(new URL(`../public/art/${art}.webp`, import.meta.url)), art)
    assert.match(css, new RegExp(`--cat-${art}: var\\(--[\\w-]+\\);`), art)
  }
})

test("both themes define the same tokens", () => assert.deepEqual(Object.keys(THEMES.paper).sort(), Object.keys(THEMES.night).sort()))

const sources = ["app", "components", "components/ui", "screens", "sheets"].flatMap((dir) =>
  readdirSync(new URL(`../src/${dir}/`, import.meta.url))
    .filter((f) => f.endsWith(".tsx") && !f.startsWith("icons"))
    .map((f) => [`${dir}/${f}`, readFileSync(new URL(`../src/${dir}/${f}`, import.meta.url), "utf8")] as const)
)

test("screens use the scales: no loose colours, text sizes, corners or shadows", () => {
  for (const [file, text] of sources) {
    for (const [pattern, what] of [
      [/#[0-9a-fA-F]{3,8}\b(?!;)/, "a raw colour"],
      [/\btext-\[\d/, "a loose text size"],
      [/\brounded-\[/, "a loose corner"],
      [/\bshadow-\[/, "a loose shadow"],
      [/\buppercase\b/, "all caps"],
      [/\bduration-\[/, "a loose duration"],
      [/\bbackdrop-blur/, "glass"],
    ] as const)
      assert.doesNotMatch(text, pattern, `${file} has ${what}`)
  }
})

test("words on screen are calm: no exclamation marks, no em dashes", () => {
  for (const [file, text] of sources) {
    const words = [...text.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g), ...text.matchAll(/(?:title|label|hint|text|detail)[=:]\s*[{(]?["`]([^"`]+)["`]/g)].map((m) => m[1])
    for (const w of words) assert.doesNotMatch(w, /[a-z]!(?:\s|$)|—/, `${file}: ${w}`)
  }
})
