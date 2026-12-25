// The advisor. Each rule is checked on a notebook made for it, then every card on hundreds of days of made-up lives.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { canAfford } from "../src/lib/advice/afford.ts"
import { factsOf } from "../src/lib/advice/facts.ts"
import { advise, LIMITS, runsOut, shortlist, verdict, type Card } from "../src/lib/advice/rules.ts"
import { setBudget } from "../src/lib/budget.ts"
import { pad, shiftDay } from "../src/lib/dates.ts"
import { readLine } from "../src/lib/parse.ts"
import { markLoans } from "../src/lib/tidy.ts"
import type { Data, Entry } from "../src/lib/model.ts"
import { sampleNotebook } from "../scripts/sample-notebook.ts"

let seq = 0
const entry = (date: string, pesos: number, note = "lunch", extra: Partial<Entry> = {}): Entry => ({
  id: `e${++seq}`,
  date,
  amount: Math.round(pesos * 100),
  income: false,
  note,
  category: "food",
  createdAt: seq,
  ...extra,
})
const pay = (date: string, pesos: number, note = "salary") => entry(date, pesos, note, { income: true, category: "income" })
/** Something every day from one date to another, so the log has no gaps. */
const daily = (from: string, to: string, pesos: number, note = "lunch", extra: Partial<Entry> = {}) => {
  const list: Entry[] = []
  for (let d = from; d <= to; d = shiftDay(d, 1)) list.push(entry(d, pesos, note, extra))
  return list
}
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, ...extra })
const cards = (data: Data, today: string) => advise(factsOf(data, today), data.votes)
const kind = (data: Data, today: string, k: string): Card | undefined => cards(data, today).find((c) => c.kind === k)

test("an empty notebook gets no advice", () => {
  assert.deepEqual(cards(book([]), "2026-12-10"), [])
  assert.match(verdict(factsOf(book([]), "2026-12-10")).headline, /Nothing spent/)
})

test("money lent and money moved in and out of savings never read as spending or saving", () => {
  const data = book(
    [
      ...daily("2026-10-01", "2026-12-10", 200),
      entry("2026-12-02", 5000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 500000 }] }),
      entry("2026-12-03", 20000, "", { category: "savings" }),
      entry("2026-12-04", 20000, "", { category: "savings", income: true }),
    ],
    { budget: 700000 }
  )
  const f = factsOf(data, "2026-12-10")
  assert.equal(f.now.spent, 200000)
  assert.equal(f.savings.amount, 0)
  assert.equal(kind(data, "2026-12-10", "budget-over"), undefined)
  assert.ok(!cards(data, "2026-12-10").some((c) => /save 20000|borrowed/i.test(JSON.stringify(c))))
})

test("over budget: names the cause, or offers a budget that fits when this one never could", () => {
  const steady = [...daily("2026-09-01", "2026-12-20", 300), entry("2026-12-05", 6000, "shoes", { category: "shopping" })]
  const near = kind(book(steady, { budget: 1000000 }), "2026-12-20", "budget-over")!
  assert.match(verdict(factsOf(book(steady, { budget: 1000000 }), "2026-12-20")).headline, /₱2,000 over budget/)
  assert.match(near.headline, /Shopping is what's pushing it/)
  assert.match(near.reason, /₱6,000 above your usual/)
  assert.deepEqual(near.action?.do, { type: "search", text: "this month", category: "shopping" })
  const tiny = kind(book(steady, { budget: 200000 }), "2026-12-20", "budget-over")!
  assert.equal(tiny.action?.do.type, "budget")
  assert.match(tiny.headline, /₱2,000 doesn't fit your months/)
})

test("a forecast over budget offers a limit, and says nothing while the log is too thin", () => {
  const data = book([...daily("2026-10-01", "2026-12-15", 500), ...daily("2026-12-01", "2026-12-15", 100, "movie", { category: "leisure" })], { budget: 1550000 })
  const card = kind(data, "2026-12-15", "budget-heading")!
  assert.match(card.headline, /₱\d+ a day from tomorrow keeps you inside/)
  assert.match(card.reason, /leisure|Leisure/)
  // Three days into a month nobody gets told to live on a hundred pesos.
  const early = kind(book(daily("2026-10-01", "2026-12-03", 500), { budget: 500000 }), "2026-12-03", "budget-heading")!
  assert.deepEqual(early.action?.do.type === "budget" && !!early.action.do.amount, true)
  const thin = book([entry("2026-12-01", 5000), entry("2026-12-12", 100)], { budget: 600000 })
  assert.equal(kind(thin, "2026-12-15", "budget-heading"), undefined)
})

test("cash that won't last gives the day it runs out, only once you've said what's in hand", () => {
  const base = book([...daily("2026-10-01", "2026-12-10", 300), entry("2026-12-01", 0.01, "x")])
  assert.equal(runsOut(factsOf(base, "2026-12-10")), null)
  const told = { ...base, checks: [{ id: "c", of: "cash" as const, date: "2026-12-10", at: 1e15, amount: 200000 }] }
  assert.equal(runsOut(factsOf(told, "2026-12-10")), "2026-12-17", "2,000 at 300 a day lasts six days after today")
  assert.match(kind(told, "2026-12-10", "cash-short")!.headline, /around 17 Dec/)
})

test("money that just came in gets a share moved first, and never twice", () => {
  const data = book([...daily("2026-10-01", "2026-12-15", 200), pay("2026-10-15", 15000), pay("2026-11-15", 15000), pay("2026-12-15", 15000)])
  const card = kind(data, "2026-12-16", "money-arrived")!
  const said = card.action!.do as { type: "write"; text: string }
  const line = readLine(said.text, { today: "2026-12-16" })
  assert.ok(line.kind === "entry" && line.draft.category === "savings" && line.draft.amount === 75000, said.text)
  const saved = { ...data, entries: [...data.entries, entry("2026-12-16", 750, "", { category: "savings" })] }
  assert.equal(kind(saved, "2026-12-16", "money-arrived"), undefined)
})

test("13th month pay: only for a salary, only in season, and quiet once it's logged", () => {
  const salary = ["2026-08", "2026-09", "2026-10", "2026-11"].flatMap((m) => [pay(`${m}-15`, 12000), pay(`${m}-28`, 12000)])
  const data = book([...daily("2026-08-01", "2026-12-26", 200), ...salary])
  assert.match(kind(data, "2026-12-10", "thirteenth")!.headline, /Decide/)
  const late = kind(data, "2026-12-26", "thirteenth")!
  assert.match(late.headline, /arrived/)
  assert.match(late.reason, /₱24,000 if you've worked there since January/, "a usual month, not a twelfth of the four that were logged")
  const all = Array.from({ length: 11 }, (_, i) => pay(`2026-${String(i + 1).padStart(2, "0")}-15`, i < 6 ? 12000 : 24000))
  assert.match(kind(book([...daily("2026-01-02", "2026-12-26", 200), ...all]), "2026-12-26", "thirteenth")!.reason, /₱16,000\.$/, "192,000 over the whole year")
  assert.equal(kind(data, "2026-10-30", "thirteenth"), undefined)
  assert.equal(kind(book([...data.entries, pay("2026-12-20", 8000, "13th month")]), "2026-12-26", "thirteenth"), undefined)
  assert.equal(kind(book([...daily("2026-08-01", "2026-12-26", 200), pay("2026-11-15", 9000, "freelance")]), "2026-12-26", "thirteenth"), undefined)
})

test("someone who still owes you after two weeks", () => {
  const data = book([entry("2026-11-01", 2000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 200000 }] }), entry("2026-12-01", 100)])
  assert.match(kind(data, "2026-12-05", "owed")!.headline, /Ana still owes you ₱2,000/)
  assert.equal(kind(data, "2026-11-10", "owed"), undefined)
})

test("old lines that were loans can be put right in one tap", () => {
  const data = book([entry("2026-12-01", 3000, "ana borrowed", { category: "other" }), entry("2026-12-02", 500, "borrowed book fine", { category: "other" }), entry("2026-12-03", 100)])
  const card = kind(data, "2026-12-05", "lent-before")!
  assert.match(card.headline, /One old line/)
  assert.equal(card.action?.do.type, "loans")
  const fixed = markLoans(data, 99)
  assert.deepEqual(fixed.entries[0].people, [{ name: "Ana", amount: 300000 }])
  assert.equal(fixed.entries[1].people, undefined)
  assert.equal(kind(fixed, "2026-12-05", "lent-before"), undefined)
  assert.equal(markLoans(fixed, 100), fixed, "nothing left to do changes nothing")
})

test("lunch is never a habit to break, coffee can be", () => {
  const data = book([...daily("2026-11-01", "2026-12-20", 150, "lunch"), ...daily("2026-11-01", "2026-12-20", 160, "coffee")])
  assert.match(kind(data, "2026-12-20", "habit")!.headline, /^Coffee/)
})

test("a gappy log says so, and forgotten days are never praised", () => {
  const data = book([...daily("2026-10-01", "2026-10-31", 200), entry("2026-12-01", 200), entry("2026-12-20", 200)], { budget: 900000 })
  assert.match(kind(data, "2026-12-20", "gaps")!.headline, /days have no entries/)
  assert.equal(kind(data, "2026-12-20", "calmer"), undefined)
})

test("Not useful hides a card, twice rests its kind, and never silences the safety ones", () => {
  const data = book([...daily("2026-11-01", "2026-12-20", 160, "coffee"), entry("2026-12-02", 9000, "shoes", { category: "shopping" })], { budget: 500000 })
  const habit = kind(data, "2026-12-20", "habit")!
  const no = (id: string, k: string, at = 0) => ({ id, kind: k, vote: -1 as const, at, features: {} })
  assert.equal(kind({ ...data, votes: [no(habit.id, "habit")] }, "2026-12-20", "habit"), undefined)
  assert.equal(kind({ ...data, votes: [no("a", "habit"), no("b", "habit")] }, "2026-12-20", "habit"), undefined)
  const over = kind(data, "2026-12-20", "budget-over")!
  assert.ok(kind({ ...data, votes: [no(over.id, "budget-over"), no("x", "budget-over")] }, "2026-12-20", "budget-over"))
})

test("can I afford it: the budget, the cash and the goal all get a say", () => {
  const entries = daily("2026-10-01", "2026-12-15", 300)
  const data = setBudget(book(entries), "2026-10", 1500000, undefined, 1)
  const f = factsOf(data, "2026-12-15")
  assert.equal(canAfford(100000, f).verdict, "yes")
  assert.equal(canAfford(3000000, f).verdict, "no")
  assert.equal(canAfford(100000, factsOf(book(entries), "2026-12-15")).verdict, "unknown")
  const broke = { ...data, checks: [{ id: "c", of: "cash" as const, date: "2026-12-15", at: 1e15, amount: 150000 }] }
  assert.deepEqual([canAfford(100000, factsOf(broke, "2026-12-15")).verdict, canAfford(100000, factsOf(broke, "2026-12-15")).headline], ["no", "Not from what's in hand"])
  // The last day of a month, and a price past any budget: still an answer, never NaN.
  for (const day of ["2026-12-31", "2026-12-01"]) assert.doesNotMatch(JSON.stringify(canAfford(99_999_999_900, factsOf(data, day))), /NaN|Infinity|null/)
})

/** Made-up people with very different notebooks. */
function* lives(): Generator<[string, Data, string]> {
  const sample = sampleNotebook("2026-12-31")
  const until = (d: Data, today: string): Data => ({ ...d, entries: d.entries.filter((e) => e.date <= today) })
  for (let d = "2026-10-05"; d <= "2026-12-31"; d = shiftDay(d, 1)) {
    yield ["sample", until(sample, d), d]
    yield ["no budget", { ...until(sample, d), budget: 0, goal: undefined }, d]
    yield ["tiny budget", { ...until(sample, d), budget: 500000 }, d]
    yield ["carries, with limits", { ...setBudget(until(sample, d), "2026-11", 3000000, { food: 600000, shopping: 200000 }, 1), carry: { auto: true } }, d]
    yield ["knows its cash", { ...until(sample, d), checks: [{ id: "c", of: "cash", date: "2026-10-05", at: 0, amount: 1500000 }] }, d]
    yield ["logs one day in three", { ...until(sample, d), entries: until(sample, d).entries.filter((e) => Number(e.date.slice(8)) % 3 === 0) }, d]
  }
  for (const day of [1, 2, 7, 15, 28, 30, 31]) {
    const today = `2026-12-${pad(day)}`
    yield ["one entry", book([entry(today, 100)]), today]
    yield ["one huge entry", book([entry(today, 999_999_999, "a very long note about something that went on and on, with emoji 🎉 and more words than anyone needs")], { budget: 100 }), today]
    yield ["only income", book([pay(today, 50000)], { budget: 1000000 }), today]
    yield ["only refunds", book([entry(today, 500, "refund", { income: true, category: "shopping" })], { budget: 1000000 }), today]
    yield ["entries ahead of today", book([entry("2027-03-01", 500), entry(today, 100)], { budget: 1000000 }), today]
  }
}

test("every card, on every day of every life, is short, whole and true to its limits", () => {
  let seen = 0
  const kinds = new Set<string>()
  for (const [who, data, today] of lives()) {
    const f = factsOf(data, today)
    const all = advise(f)
    const at = `${who} on ${today}`
    const text = JSON.stringify([all, verdict(f), canAfford(250000, f)])
    assert.doesNotMatch(text, /NaN|Infinity|undefined|₱-|-₱0\b/, at)
    assert.equal(new Set(all.map((c) => c.id)).size, all.length, `${at}: ids repeat`)
    const { top } = shortlist(all)
    assert.ok(top.length <= 3 && top.filter((c) => c.group === "now").length <= 1, at)
    for (const c of all) {
      seen++
      kinds.add(c.kind)
      const where = `${at}, ${c.kind}: ${c.headline} | ${c.reason}`
      assert.ok(c.headline.length <= LIMITS.headline, `headline too long: ${where}`)
      assert.ok(c.reason.length <= LIMITS.reason, `reason too long (${c.reason.length}): ${where}`)
      assert.ok(!c.action || c.action.label.length <= LIMITS.label, `label too long: ${c.action?.label}`)
      assert.ok((c.headline.match(/₱/g) ?? []).length <= 2 && (c.reason.match(/₱/g) ?? []).length <= 2, `too many figures: ${where}`)
      assert.doesNotMatch(c.headline + c.reason, /!|\bfailed\b|\bbad\b|\bwasted?\b|too much|invest/i, where)
      // A button that writes a line writes one Tally can read.
      if (c.action?.do.type === "write") assert.equal(readLine(c.action.do.text, { today }).kind, "entry", c.action.do.text)
    }
  }
  assert.ok(seen > 1000 && kinds.size >= 11, `${seen} cards of ${kinds.size} kinds: ${[...kinds]}`)
})

test("a forecast is said as one, and turns red only when even its low end is over", () => {
  const said = (budget: number) => verdict(factsOf(book(daily("2026-10-01", "2026-12-15", 300), { budget: budget * 100 }), "2026-12-15"))
  assert.match(said(12000).headline, /^Heading for ₱[\d,]+ under$/)
  assert.match(said(12000).detail, /^Anywhere from ₱[\d,]+ to ₱[\d,]+\. The budget is ₱12,000\.$/)
  assert.equal(said(12000).tone, "good")
  assert.equal(said(5000).tone, "over")
})

test("an installment that ended says what it frees", () => {
  const bought = ["2026-10-05", "2026-11-05", "2026-12-05"].map((d) => entry(d, 1500, "phone", { category: "shopping" }))
  const planned = [{ id: "p", name: "Phone", amount: 150000, category: "shopping" as const, every: "month" as const, from: "2026-10-05", times: 3, at: 1 }]
  const data = book([...daily("2026-10-01", "2026-12-20", 200), ...bought], { planned })
  assert.match(kind(data, "2026-12-20", "paid-off")!.reason, /₱1,500 every month/)
  assert.equal(kind(data, "2026-11-20", "paid-off"), undefined)
})
