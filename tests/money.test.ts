// The rules that have to hold for any notebook and any typed line, tried on thousands of random ones. A failure is shrunk
// to the smallest example that shows it. The seed is fixed so a deploy never fails by chance: `FUZZ=1 npm test` tries new
// ones, and more of them.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import * as fc from "fast-check"
import { restoreBackup, toBackup } from "../src/lib/backup.ts"
import { bookOf, monthBook, total } from "../src/lib/book.ts"
import { budgetPlan, carryInto, MOST_BACK } from "../src/lib/budget.ts"
import { cashNow } from "../src/lib/cash.ts"
import { daysIn, fromDayNumber, dayNumber, monthOf } from "../src/lib/dates.ts"
import { dayLine } from "../src/lib/day.ts"
import { advise, LIMITS, shortlist, verdict } from "../src/lib/advice/rules.ts"
import { factsOf } from "../src/lib/advice/facts.ts"
import { EXPENSES, isExpenseId, fromSavings, isIncome, isSaving, mine, othersShare, readEntry, type Data, type Entry } from "../src/lib/model.ts"
import { MAX_AMOUNT, readLine, readLines, readMany } from "../src/lib/parse.ts"
import { peopleOf } from "../src/lib/people.ts"

fc.configureGlobal(process.env.FUZZ ? { numRuns: 20_000 } : { numRuns: 1500, seed: 20261225 })

const TODAY = "2026-12-25"
const START = dayNumber("2026-09-20")
const amounts = fc.oneof(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 100, max: 5_000_000 }), fc.constant(MAX_AMOUNT))
const notes = fc.oneof(fc.constantFrom("grab home", "rent", "netflix", "salary", "constructor", "__proto__", "", "☕", "=1+1", 'say "hi", ok'), fc.string({ maxLength: 12 }))
const names = fc.constantFrom("Ana", "ana", "Ben", "", "constructor", "Ñino")
const category = fc.constantFrom(...EXPENSES)
/** A category as an entry stores it, now and then one of your own. */
const PETS = "own:pets"
const filed = fc.record({ category, own: fc.constantFrom(undefined, undefined, PETS, "own:gone") }).map(({ category, own }) => (own ? { category, own } : { category }))

/** Any entry the app could hold: plain, split, shared, lent, borrowed, paid back, refunded, earned or saved. */
const entries = fc
  .array(
    fc.record({
      day: fc.integer({ min: 0, max: 96 }),
      amount: amounts,
      note: notes,
      filed,
      kind: fc.constantFrom("plain", "plain", "shared", "parts", "both", "lent", "borrowed", "income", "owed", "refund", "save", "unsave", "paid"),
      names: fc.array(names, { minLength: 1, maxLength: 3 }),
      parts: fc.array(filed, { minLength: 1, maxLength: 3 }),
      share: fc.double({ min: 0, max: 0.99, noNaN: true }),
    }),
    { maxLength: 40 }
  )
  .map((list) =>
    list.map((x, i): Entry => {
      const e: Entry = { id: `e${i}`, date: fromDayNumber(START + x.day), amount: x.amount, income: false, note: x.note, ...x.filed, createdAt: i + 1 }
      const people = (most: number) => {
        const each = Math.floor((most * x.share) / x.names.length)
        return each > 0 ? { people: x.names.map((name) => ({ name, amount: each })) } : {}
      }
      if (x.kind === "shared" || x.kind === "both") Object.assign(e, people(x.amount))
      if (x.kind === "parts" || x.kind === "both") {
        const each = Math.floor((mine(e) * x.share) / x.parts.length)
        if (each > 0) e.parts = x.parts.map((where) => ({ ...where, amount: each }))
      }
      if (x.kind === "lent") e.people = [{ name: x.names[0], amount: x.amount }]
      if (x.kind === "borrowed") Object.assign(e, { income: true, category: "income", people: [{ name: x.names[0], amount: x.amount }] })
      if (x.kind === "income" || x.kind === "owed") Object.assign(e, { income: true, category: "income" }, x.kind === "owed" ? people(x.amount) : {})
      if (x.kind === "refund") e.income = true
      if (x.kind === "save" || x.kind === "unsave") Object.assign(e, { category: "savings", income: x.kind === "unsave" })
      if (x.kind === "paid") Object.assign(e, { goal: "" }, i % 2 ? { covered: Math.max(1, Math.floor(e.amount * x.share)) } : {})
      if (e.covered === e.amount) delete e.covered
      if (!isExpenseId(e.category)) delete e.own
      return e
    })
  )

/** Tries a rule on random values. It has to be awaited, or a failure would land after its test had passed. */
const holds = async <T>(arbitrary: fc.Arbitrary<T>, rule: (x: T) => void) => fc.assert(fc.property(arbitrary, rule))
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

test("every month adds up the same three ways: by entry, by category and by day", async () => {
  await holds(entries, (list) => {
    const book = bookOf(list)
    for (const key of new Set(list.map((e) => monthOf(e.date)))) {
      const m = monthBook(book, key)
      const here = list.filter((e) => monthOf(e.date) === key)
      const spent = sum(here.map((e) => (isSaving(e) || isIncome(e) ? 0 : e.income ? -e.amount : Math.min(mine(e), e.amount - fromSavings(e)))))
      assert.equal(m.spent, spent)
      assert.equal(total(m.spends), spent)
      assert.equal(sum([...m.byCategory.values()]), spent)
      assert.equal(sum(m.daily), spent)
      assert.equal(m.daily.length, daysIn(key))
      assert.equal(m.income, sum(here.filter(isIncome).map(mine)))
    }
  })
})

test("no money is made or lost: earned, less spent, saved and owed, is what's in hand", async () => {
  await holds(entries, (list) => {
    const past = list.filter((e) => e.date <= TODAY)
    const months = [...bookOf(past).months.values()]
    const owed = sum(peopleOf(past).map((p) => p.balance))
    assert.equal(sum(months.map((m) => m.income - m.spent - m.saved)) - owed, cashNow({ entries: past }, TODAY).amount)
  })
})

test("carry-over stays within its bounds, and limits never promise more than there is", async () => {
  const budget = fc.record({ list: entries, amount: fc.integer({ min: 1, max: 5_000_000 }), food: fc.integer({ min: 1, max: 5_000_000 }), auto: fc.boolean() })
  await holds(budget, ({ list, amount, food, auto }) => {
    const data: Data = { entries: list, budget: amount, budgets: { "2026-09": { amount, at: 1, limits: { food: Math.min(food, amount) } } }, carry: { auto } }
    const carried = carryInto(data, "2026-12")
    assert.ok(carried <= amount && carried >= -Math.round(amount * MOST_BACK), String(carried))
    const plan = budgetPlan(data, "2026-12", TODAY)!
    assert.equal(plan.left, plan.available - plan.spent)
    assert.equal(sum(plan.limits.map((l) => l.spent)), plan.spent)
    assert.ok(plan.limits.every((l) => l.limit >= 0 && l.left === l.limit - l.spent))
    if (plan.available >= Math.min(food, amount)) assert.equal(sum(plan.limits.map((l) => l.limit)), plan.available)
  })
})

test("a backup brings everything back, and restoring it again changes nothing", async () => {
  await holds(entries, (list) => {
    if (!list.length) return
    const file = JSON.parse(toBackup({ entries: list, budget: 0 })!)
    const once = restoreBackup({ entries: [], budget: 0 }, file)
    assert.equal(once.skipped, 0)
    assert.deepEqual(
      once.data.entries.map((e) => [e.id, e.amount, mine(e)]),
      list.map((e) => [e.id, e.amount, mine(e)])
    )
    const twice = restoreBackup(once.data, file)
    assert.deepEqual([twice.added, twice.updated, twice.data.entries.length], [0, 0, list.length])
  })
})

test("advice never breaks its own limits, whatever is in the notebook", async () => {
  await holds(fc.record({ list: entries, budget: fc.constantFrom(0, 1, 300_000, 3_000_000) }), ({ list, budget }) => {
    const data: Data = { entries: list, budget }
    const facts = factsOf(data, TODAY)
    const cards = advise(facts)
    assert.ok(shortlist(cards).top.length <= 3)
    for (const c of cards) {
      assert.ok(c.headline.length <= LIMITS.headline, c.headline)
      assert.ok(c.reason.length <= LIMITS.reason, c.reason)
    }
    assert.doesNotMatch(JSON.stringify([cards, verdict(facts), dayLine(data, TODAY, TODAY)]), /NaN|undefined|Infinity/)
  })
})

const word = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.constantFrom(
      ..."coffee grab lunch rent salary bonus ana ben mama and at with to from kay ni si may utang bayad lent lent me borrowed paid back owes owe split save withdraw refund balance total + - , : ; & 1/2 7/11 dec 3 2026 yesterday kahapon last friday ₱ php".split(
        " "
      )
    ),
  },
  { weight: 3, arbitrary: fc.oneof(fc.integer({ min: 0, max: 99_999 }).map(String), fc.constantFrom("1,250.50", "25k", "p150", "0.01", "120+80", "-50", "1,25", "99999999999")) },
  { weight: 1, arbitrary: fc.string({ maxLength: 8 }) }
)
const lines = fc.array(word, { maxLength: 9 }).map((w) => w.join(" "))
const people = fc.array(fc.record({ name: names, balance: fc.integer({ min: -100_000, max: 100_000 }) }), { maxLength: 3 })

test("any line at all is read without breaking, and what it saves can be loaded again exactly", async () => {
  await holds(fc.record({ text: lines, people }), ({ text, people }) => {
    const one = readLine(text, { today: TODAY, people })
    const all = [one, ...(readMany(text, { today: TODAY, people }) ?? []), ...readLines(text, { today: TODAY, people }).readings]
    for (const r of all) {
      if (r.kind !== "entry") continue
      const { draft } = r
      assert.ok(Number.isSafeInteger(draft.amount) && draft.amount > 0 && draft.amount <= MAX_AMOUNT)
      assert.ok(othersShare(draft) + sum((draft.parts ?? []).map((p) => p.amount)) <= draft.amount)
      assert.ok(!r.date || r.date <= TODAY, "never in the future")
      const saved = { id: "x", date: r.date ?? TODAY, createdAt: 1, ...draft }
      assert.deepEqual(readEntry(JSON.parse(JSON.stringify(saved))), JSON.parse(JSON.stringify(saved)))
    }
  })
})
