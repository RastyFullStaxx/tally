// How fast search is on a big notebook: `node scripts/bench-search.ts [entries]`, 40,000 by default.
// Types a list of realistic searches letter by letter and prints the time each keystroke takes. The notebook is seeded, so
// every run searches the same one. Its notes are made of made-up words too: a long vocabulary is what makes search slow.
import { bookOf } from "../src/lib/book.ts"
import { shiftDay } from "../src/lib/dates.ts"
import { CATEGORIES, EXPENSES, type CategoryId, type Entry } from "../src/lib/model.ts"
import { search, suggest, type Token } from "../src/lib/search.ts"

const SIZE = Number(process.argv[2] ?? 40_000)
const TODAY = "2026-12-25"
const DAYS = 3650

let seed = 20261225
const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
const pick = <T>(list: readonly T[]) => list[next(list.length)]

const COMMON: [string, CategoryId][] = [
  ["grab", "transport"],
  ["jeep", "transport"],
  ["jollibee", "food"],
  ["mang inasal", "food"],
  ["7-eleven", "food"],
  ["coffee", "food"],
  ["puregold", "groceries"],
  ["s&r", "groceries"],
  ["meralco", "bills"],
  ["netflix", "bills"],
  ["mercury", "health"],
  ["shopee", "shopping"],
  ["movie", "leisure"],
  ["salary", "income"],
  ["laptop fund", "savings"],
]
const PEOPLE = ["Ana", "Ben", "Carlo", "Mama", "Jun", "Tita Baby"]
const SYLLABLES = "ba be bi ka ko la li lu ma mi mo na ni pa pe po ra ri sa si ta ti to tu wa ya".split(" ")
const invented = Array.from({ length: 6000 }, () => Array.from({ length: 2 + next(3) }, () => pick(SYLLABLES)).join(""))

const entries: Entry[] = Array.from({ length: SIZE }, (_, i) => {
  const [place, category] = pick(COMMON)
  const note = [place, ...Array.from({ length: next(4) }, () => pick(invented)), ...(next(20) ? [] : [String(next(500))])].join(" ")
  const amount = (20 + next(3000)) * 100
  const entry: Entry = { id: `b${i}`, date: shiftDay(TODAY, -next(DAYS)), amount, income: category === "income", note, category, createdAt: i }
  if (category === "groceries" && !next(4)) entry.parts = [{ category: pick(EXPENSES), amount: Math.floor(amount / 3), note: pick(invented) }]
  else if (category === "food" && !next(10)) entry.people = [{ name: pick(PEOPLE), amount: amount >> 1 }]
  return entry
})

const time = <T>(run: () => T): [T, number] => {
  const start = performance.now()
  const value = run()
  return [value, performance.now() - start]
}
const ms = (n: number) => n.toFixed(2).padStart(7)
const at = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))]

const [book, bookMs] = time(() => bookOf(entries))
const [, buildMs] = time(() => search(entries, "x", [], TODAY))
console.log(`${book.size.toLocaleString("en")} entries. The Book, shared with the rest of the app: ${ms(bookMs).trim()} ms. The search index: ${ms(buildMs).trim()} ms.\n`)

const QUERIES: [text: string, tokens?: Token[]][] = [
  ["grab"],
  ["jollibee last month"],
  ["how much on grab last month"],
  ["jolibee october"],
  ["mang inasal over 500"],
  ["500-1000 food"],
  ["1245"],
  ["puregold oct 3 to oct 10"],
  ["ana shared"],
  ["when did i last go to jollibee"],
  ["who owes me"],
  ["starbukcs reserve"],
  ["s&r 2025"],
  ["a"],
  ["coffee", [{ kind: "category", category: "food" }]],
]

// Once through to warm up, as the first letters do in the app.
for (const [text, tokens = []] of QUERIES) for (let n = 1; n <= text.length; n++) search(entries, text.slice(0, n), tokens, TODAY)

const ROUNDS = 10
const all: Record<"search" | "suggest" | "both", number[]> = { search: [], suggest: [], both: [] }
const typical: number[] = [] // the middle round of each keystroke, so a busy moment of the machine doesn't count
console.log(`${"typed letter by letter".padEnd(30)}   search p50   p95     suggest p50   p95    found`)
for (const [text, tokens = []] of QUERIES) {
  const searches: number[] = []
  const suggestions: number[] = []
  let found = 0
  for (let n = 1; n <= text.length; n++) {
    const typed = text.slice(0, n)
    const rounds = Array.from({ length: ROUNDS }, () => {
      const [result, a] = time(() => search(entries, typed, tokens, TODAY))
      const [, b] = time(() => suggest(entries, typed, TODAY))
      searches.push(a)
      suggestions.push(b)
      found = result.hits.length
      return a + b
    })
    all.both.push(...rounds)
    typical.push(at(rounds, 0.5))
  }
  all.search.push(...searches)
  all.suggest.push(...suggestions)
  const label = tokens.length ? `${text} + ${tokens.map((t) => (t.kind === "category" ? CATEGORIES[t.category as CategoryId] : t.kind)).join(", ")}` : text
  console.log(`${label.padEnd(30)}   ${ms(at(searches, 0.5))} ${ms(at(searches, 0.95))}       ${ms(at(suggestions, 0.5))} ${ms(at(suggestions, 0.95))}  ${String(found).padStart(7)}`)
}
console.log()
for (const [name, list] of Object.entries(all)) console.log(`${name.padEnd(8)} p50 ${ms(at(list, 0.5))} ms   p95 ${ms(at(list, 0.95))} ms   worst ${ms(Math.max(...list))} ms   (${list.length} runs)`)
console.log(
  `${"typical".padEnd(8)} p50 ${ms(at(typical, 0.5))} ms   p95 ${ms(at(typical, 0.95))} ms   worst ${ms(Math.max(...typical))} ms   (both, middle of ${ROUNDS} rounds for each of ${typical.length} keystrokes)`
)
