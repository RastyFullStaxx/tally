// Changing a saved entry: other people's parts, what's said about it, others of the same name, and a reminder to a friend.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { again, partEach, sharesOf, whatChanged } from "../src/lib/editing.ts"
import { formatPeso } from "../src/lib/format.ts"
import type { Entry, Share } from "../src/lib/model.ts"
import { peopleOf } from "../src/lib/people.ts"
import { reminder } from "../src/lib/reminder.ts"
import { asTheyWere, fileUnder, namesakes } from "../src/lib/several.ts"

let seq = 0
const entry = (date: string, pesos: number, note: string, extra: Partial<Entry> = {}): Entry => ({
  id: `e${++seq}`,
  date,
  amount: Math.round(pesos * 100),
  income: false,
  note,
  category: "food",
  createdAt: seq,
  ...extra,
})
const share = (name: string, pesos: number): Share => ({ name, amount: pesos * 100 })
const lent = (pesos: number, extra: Partial<Entry> = {}) => entry("2026-12-10", pesos, "lent ben", { category: "other", people: [share("Ben", pesos)], ...extra })

/** The parts in pesos once the amount is corrected to `pesos`, or "typed" when they stay. */
const corrected = (e: Entry, pesos: number, others: Entry[] = []) => {
  const rule = sharesOf(e, [...others, e])
  return rule ? partEach(pesos * 100, 0, e.people!.length, rule) / 100 : "typed"
}

test("other people's parts follow a corrected amount the way they stood", () => {
  const dinner = (pesos: number, ...people: Share[]) => entry("2026-12-10", pesos, "dinner", { people })
  assert.equal(corrected(dinner(520, share("Ana", 260)), 620), 310, "an even split stays even")
  assert.equal(corrected(dinner(900, share("Ana", 300), share("Ben", 300)), 1200), 400)
  assert.equal(corrected(dinner(100, share("Ana", 33.33), share("Ben", 33.33)), 200), 66.66)
  assert.equal(corrected(dinner(1000, share("Ana", 300)), 1200), "typed")
  assert.equal(corrected(dinner(1000, share("Ana", 300), share("Ben", 200)), 1200), "typed")
  // A loan is theirs whole, larger or smaller.
  assert.equal(corrected(lent(500), 600), 600)
  assert.equal(corrected(lent(500), 400), 400)
  // Nothing changes while the amount doesn't.
  for (const e of [dinner(520, share("Ana", 260)), lent(500)]) assert.equal(corrected(e, e.amount / 100), e.people![0].amount / 100)
})

test("a payback goes up to what was owed, and the rest is income", () => {
  const owes = lent(3900)
  const back = (pesos: number, theirs = pesos) => entry("2026-12-12", pesos, "ben paid", { income: true, category: "income", people: [share("Ben", theirs)] })
  assert.equal(corrected(back(1000), 1500, [owes]), 1500)
  assert.equal(corrected(back(1000), 5000, [owes]), 3900)
  assert.equal(corrected(back(5000, 3900), 500, [owes]), 500)
  assert.equal(corrected(back(500), 800), 800, "borrowed, with nothing owed before")
})

test("someone added to a saved dinner gets an even part, also beside parts that were typed", () => {
  const rule = sharesOf(entry("2026-12-10", 1047, "dinner"), [])!
  assert.equal(partEach(104700, 0, 1, rule), 52350)
  assert.equal(partEach(100000, 30000, 1, rule), 35000)
  assert.equal(partEach(20000, 30000, 1, rule), 0)
})

test("an edit says what changed, the day before the amount and the amount before the category", () => {
  const was = entry("2026-12-24", 2870, "noche buena")
  assert.equal(whatChanged(was, { ...was, date: "2026-12-23", amount: 100 }, "Food"), "Moved to 23 December.")
  assert.equal(whatChanged(was, { ...was, amount: 28700, category: "groceries" }, "Groceries"), "₱2,870 is now ₱287.")
  assert.equal(whatChanged(was, { ...was, category: "groceries" }, "Groceries"), "Noche buena is in Groceries now.")
  assert.equal(whatChanged(was, { ...was, own: "own:gala" }, "Gala"), "Noche buena is in Gala now.")
  assert.equal(whatChanged(was, { ...was, note: "media noche" }, "Food"), "Saved.")
  const dinner = { ...was, amount: 52000, people: [share("Ana", 260)] }
  assert.equal(whatChanged(dinner, { ...dinner, amount: 62000, people: [share("Ana", 310)] }, "Food"), "₱520 is now ₱620. Ana's part is ₱310.")
  assert.equal(whatChanged(lent(500), lent(600), "Other"), "₱500 is now ₱600.")
})

test("others of the same name are found where the entry was, and only those", () => {
  const was = entry("2026-12-24", 90, "7-eleven")
  const now: Entry = { ...was, category: "groceries" }
  const same = [entry("2026-12-20", 60, "7-Eleven"), entry("2026-11-02", 75, "7-eleven")]
  const not = [
    entry("2026-12-19", 60, "7-eleven", { category: "groceries" }),
    entry("2026-12-19", 60, "7-eleven", { own: "own:gala" }),
    entry("2026-12-18", 60, "7-eleven coffee"),
    entry("2026-12-17", 60, "7-eleven", { income: true }),
    entry("2026-12-16", 600, "7-eleven", { parts: [{ category: "health", amount: 10000 }] }),
    entry("2026-12-15", 60, "7-eleven", { people: [share("Ana", 60)] }),
  ]
  const data = { budget: 0, entries: [now, ...same, ...not] }
  const found = namesakes(data, was, now)
  assert.deepEqual(found.map((e) => e.id), same.map((e) => e.id)) // prettier-ignore
  assert.deepEqual(namesakes(data, was, { ...now, note: "puregold" }), [], "another name is another correction")
  assert.deepEqual(namesakes(data, was, { ...was, amount: 5 }), [])
  // Moved, and put back with the one that was edited.
  const moved = fileUnder(data, found.map((e) => e.id), now, 9e12) // prettier-ignore
  assert.equal(moved.entries.filter((e) => e.category === "groceries").length, 4)
  const back = asTheyWere(moved, [was, ...found], 9e12)
  assert.equal(back.entries.filter((e) => e.category === "groceries").length, 1)
})

test("logging a thing again keeps its goal while it's open, and not what savings paid", () => {
  const goal = { id: "g", name: "Laptop", amount: 5000000, at: 1 }
  const saved = entry("2026-12-01", 500, "laptop", { category: "savings", goal: "g" })
  assert.equal(again({ goals: [goal] }, saved).goal, "g")
  assert.equal(again({ goals: [{ ...goal, done: "2026-12-05" }] }, saved).goal, undefined)
  const bought = entry("2026-12-01", 500, "mouse", { goal: "g", covered: 20000 })
  assert.deepEqual(again({ goals: [goal] }, bought), { amount: 50000, income: false, note: "mouse", category: "food" })
})

test("a reminder says only what's certain about where the money is from", () => {
  const text = (...entries: Entry[]) => reminder(peopleOf(entries)[0])
  const dinner = (date: string, note = "dinner") => entry(date, 520, note, { people: [share("Ana", 260)] })
  const paid = (date: string, pesos: number) => entry(date, pesos, "ana paid", { income: true, category: "income", people: [share("Ana", pesos)] })
  const thanks = "Whenever you can, thank you!"
  assert.equal(text(dinner("2026-12-13")), `Hi Ana! Small reminder about ₱260 for dinner on 13 Dec. ${thanks}`)
  assert.equal(text(dinner("2026-12-13", "")), `Hi Ana! Small reminder about ₱260 from 13 Dec. ${thanks}`)
  assert.equal(text(lent(800)), `Hi Ben! Small reminder about ₱800 for what you borrowed on 10 Dec. ${thanks}`)
  assert.equal(text(dinner("2026-12-13"), dinner("2026-12-10", "movie")), `Hi Ana! Small reminder about ₱520:\ndinner, 13 Dec: ₱260\nmovie, 10 Dec: ₱260\n${thanks}`)
  // Paid back in part: which line that was for, nobody knows.
  assert.equal(text(dinner("2026-12-13"), paid("2026-12-12", 100), dinner("2026-09-06")), `Hi Ana! Small reminder about ₱420, what's left since 6 Sept. ${thanks}`)
  // What came before the two were even is over.
  assert.equal(text(dinner("2026-12-13"), paid("2026-12-01", 260), dinner("2026-11-06")), `Hi Ana! Small reminder about ₱260 for dinner on 13 Dec. ${thanks}`)
  const many = Array.from({ length: 15 }, (_, i) => dinner(`2026-12-${String(i + 1).padStart(2, "0")}`))
  const said = text(...many)
  assert.match(said, /and 10 more since 1 Dec: ₱2,600\n/)
  const rows = [...said.matchAll(/: ₱([\d,]+)$/gm)].map((m) => Number(m[1].replaceAll(",", "")))
  assert.equal(formatPeso(rows.reduce((a, b) => a + b, 0) * 100), "₱3,900")
})
