// The month-end forecast: the sums that can be checked by hand, when it keeps quiet, and that nothing breaks it.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { billsOf, dueThisMonth, maybeBills } from "../src/lib/bills.ts"
import { dayInMonth, daysBetween, monthOf, shiftDay } from "../src/lib/dates.ts"
import { completeness, forecastMonth } from "../src/lib/forecast.ts"
import { CADENCES, EXPENSES, type Cadence, type Data, type Entry, type ExpenseId } from "../src/lib/model.ts"
import { unusual } from "../src/lib/needs.ts"

let seq = 0
const entry = (date: string, pesos: number, note = "lunch", category: ExpenseId = "food", extra: Partial<Entry> = {}): Entry => ({
  id: `e${++seq}`,
  date,
  amount: Math.round(pesos * 100),
  income: false,
  note,
  category,
  createdAt: seq,
  ...extra,
})
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, ...extra })
/** The same spending every day from one date to another. */
const daily = (from: string, to: string, pesos: number, note = "lunch") => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => entry(shiftDay(from, i), pesos, note))
const forecast = (data: Data, today: string) => forecastMonth(data, today, billsOf(data, today))

test("steady days carry on to the end of the month", () => {
  const f = forecast(book(daily("2026-11-01", "2027-01-10", 200)), "2027-01-10")
  assert.deepEqual([f.spent, f.due, f.rate, f.total, f.trust], [200000, 0, 20000, 620000, "range"])
  assert.ok(f.low > f.spent && f.low < f.total && f.high > f.total)
})

test("a bill still to come is added once, and a paid one is never spread over the days left", () => {
  const rent = ["2026-10-20", "2026-11-20", "2026-12-20"].map((d) => entry(d, 8000, "rent", "bills"))
  const gym = ["2026-11-05", "2026-12-05", "2027-01-05"].map((d) => entry(d, 1500, "gym", "health"))
  const f = forecast(book([...daily("2026-10-01", "2027-01-10", 200), ...rent, ...gym]), "2027-01-10")
  assert.deepEqual([f.spent, f.due, f.rate, f.total], [350000, 800000, 20000, 350000 + 800000 + 420000])
})

test("a bill you added isn't everyday spending either, whatever its note says", () => {
  const planned = [{ id: "p", name: "Helper", amount: 40000, category: "other" as const, every: "week" as const, from: "2026-11-03", at: 1 }]
  const paid = Array.from({ length: 10 }, (_, i) => entry(shiftDay("2026-11-03", i * 7), 400, `helper week ${i + 1}`, "other"))
  const f = forecast(book([...daily("2026-11-01", "2027-01-10", 200), ...paid], { planned }), "2027-01-10")
  assert.deepEqual([f.spent, f.due, f.rate, f.total], [240000, 120000, 20000, 240000 + 120000 + 420000])
})

test("January goes back to what a day cost before December, and only when December really cost more", () => {
  const from = "2026-08-01"
  const year = (extra: number) => {
    const list: Entry[] = []
    for (let d = from; d <= "2027-01-03"; d = shiftDay(d, 1)) list.push(entry(d, d.startsWith("2026-12") ? 300 + extra : 300))
    return forecastMonth({ entries: list, budget: 0 }, "2027-01-03", []).rate
  }
  assert.deepEqual([year(0), year(200)], [30000, 30000])
  assert.ok(year(30) > 30000, "a tenth more is only how the weekends fell")
})

test("a big buy counts once, a weekly grocery run goes on", () => {
  const days = daily("2026-11-01", "2027-01-10", 200)
  const plain = forecast(book(days), "2027-01-10")
  const shoes = forecast(book([...days, entry("2027-01-08", 5000, "shoes", "shopping"), entry("2027-01-08", 3000, "shoes", "shopping")]), "2027-01-10")
  assert.equal(shoes.total, plain.total + 800000, "both pairs, once")
  const returned = forecast(book([...days, entry("2027-01-08", 5000, "shoes", "shopping"), entry("2027-01-09", 5000, "shoes", "shopping", { income: true })]), "2027-01-10")
  assert.deepEqual([returned.total, returned.rate], [plain.total, plain.rate], "and a refund undoes it")
  const runs = Array.from({ length: 10 }, (_, i) => entry(shiftDay("2026-11-03", i * 7), 1400, "puregold", "groceries"))
  const weekly = forecast(book([...days, ...runs]), "2027-01-10")
  assert.ok(weekly.rate > 36000 && weekly.rate < 44000, `200 a day and 1,400 a week is about 400 a day, not ${weekly.rate / 100}`)
})

test("a splurge on the 1st doesn't set the month when there's history", () => {
  const f = forecast(book([...daily("2026-11-01", "2026-12-30", 200), entry("2027-01-01", 450)]), "2027-01-01")
  assert.ok(f.total < 1000000, `about 200 a day, not ${f.total / 100} for the month`)
  assert.equal(f.trust, "range")
})

test("the range closes in as the month goes on, and shuts on the last day", () => {
  const entries = daily("2026-10-01", "2027-01-31", 200).map((e, i) => ({ ...e, amount: 10000 + ((i * 7919) % 21) * 1000 }))
  const widths = ["2027-01-05", "2027-01-15", "2027-01-25", "2027-01-31"].map((today) => {
    const f = forecast(book(entries.filter((e) => e.date <= today)), today)
    return f.high - f.low
  })
  assert.deepEqual(
    widths,
    [...widths].sort((a, b) => b - a)
  )
  assert.equal(widths[3], 0)
})

test("a bill due on the last day is still to come", () => {
  const rent = ["2026-09-31", "2026-10-30", "2026-11-31", "2026-12-30"].map((d) => entry(d, 8000, "rent", "bills"))
  const f = forecast(book([...daily("2026-11-01", "2027-01-31", 200), ...rent]), "2027-01-31")
  assert.deepEqual([f.due, f.total], [800000, 620000 + 800000])
  assert.ok(f.low < f.total && f.high > f.total)
})

const RENT = { id: "r", name: "Rent", amount: 800000, category: "bills" as const, every: "month" as const, from: "2026-11-28", at: 1 }

test("it keeps quiet until there's a week to go by", () => {
  const trust = (entries: Entry[], today: string, extra?: Partial<Data>) => forecast(book(entries, extra), today).trust
  assert.equal(trust([], "2027-01-20"), "none")
  assert.equal(trust([entry("2027-01-20", 500)], "2027-01-20"), "none", "one entry, late in the month")
  assert.equal(trust(daily("2027-01-01", "2027-01-06", 200), "2027-01-06"), "none")
  assert.equal(trust(daily("2027-01-01", "2027-01-07", 200), "2027-01-07"), "point", "a first month can have bills it hasn't seen")
  assert.equal(trust(daily("2027-01-01", "2027-01-07", 200), "2027-01-07", { planned: [RENT] }), "range", "and one you listed settles that")
  assert.equal(trust(daily("2026-12-20", "2027-01-03", 200), "2027-01-03"), "none", "two weeks of history aren't four")
  assert.equal(trust(daily("2026-12-05", "2027-01-03", 200), "2027-01-03", { planned: [RENT] }), "range")
})

test("days nobody logged lower the trust, days marked quiet don't", () => {
  const some = (keep: (i: number) => boolean) => daily("2026-12-13", "2027-01-10", 200).filter((_, i) => i === 0 || i === 27 || keep(i))
  const at = (entries: Entry[], extra: Partial<Data> = {}) => [completeness(book(entries, extra), "2027-01-10").logged, forecast(book(entries, { planned: [RENT], ...extra }), "2027-01-10").trust]
  assert.deepEqual(at(some((i) => i <= 21)), [23, "range"])
  assert.deepEqual(at(some((i) => i <= 20)), [22, "point"])
  assert.deepEqual(at(some((i) => i <= 12)), [14, "point"])
  assert.deepEqual(at(some((i) => i <= 11)), [13, "none"])
  const quiet = Array.from({ length: 14 }, (_, i) => shiftDay("2026-12-26", i))
  assert.deepEqual(
    at(
      some((i) => i <= 12),
      { quiet }
    ),
    [28, "range"]
  )
})

test("completeness looks at 28 days, and today only counts once it's logged", () => {
  const until = (to: string) => completeness(book(daily("2026-11-01", to, 200)), "2027-01-10")
  assert.deepEqual(until("2027-01-10"), { days: 28, logged: 28, share: 1 })
  assert.deepEqual(until("2027-01-09"), { days: 28, logged: 28, share: 1 }, "it isn't over yet")
  assert.deepEqual(until("2027-01-08"), { days: 28, logged: 27, share: 27 / 28 })
  assert.deepEqual(completeness(book(daily("2027-01-08", "2027-01-10", 200)), "2027-01-10"), { days: 3, logged: 3, share: 1 })
  assert.deepEqual(completeness(book([]), "2027-01-10"), { days: 0, logged: 0, share: 0 })
  assert.deepEqual(completeness(book([entry("2027-02-05", 200)]), "2027-01-10"), { days: 0, logged: 0, share: 0 })
})

test("an entry dated ahead is in the month's total and never in the daily rate", () => {
  const days = daily("2026-11-01", "2027-01-10", 200)
  const f = forecast(book([...days, entry("2027-01-28", 5000, "flight", "leisure"), entry("2028-01-28", 90000, "flight", "leisure")]), "2027-01-10")
  assert.deepEqual([f.spent, f.rate, f.total], [700000, 20000, 1120000])
})

test("more money back than spent gives no negative rate", () => {
  const f = forecast(
    book([...daily("2027-01-01", "2027-01-10", 10), entry("2027-01-09", 24, "lunch", "food", { income: true }), entry("2027-01-10", 800, "lunch", "food", { income: true })]),
    "2027-01-10"
  )
  assert.ok(f.rate >= 0 && f.total >= f.spent && f.low <= f.total && f.total <= f.high)
  assert.ok(Object.values(f).every((x) => typeof x === "string" || Number.isSafeInteger(x)))
})

test("any notebook at all gives whole, ordered numbers and dates that make sense", () => {
  let seed = 7
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]
  const notes = ["rent", "netflix", "gym", "lunch", "globe load", "", "shopee", "ana 😀", "rent december", "constructor", "7-eleven"]
  const cadences = Object.keys(CADENCES) as Cadence[]
  for (let run = 0; run < 400; run++) {
    const today = shiftDay("2026-02-01", Math.floor(next() * 800))
    const span = pick([1, 5, 40, 200, 900])
    const day = () => shiftDay(today, Math.floor((next() - 0.9) * span))
    const entries = Array.from({ length: Math.floor(next() * pick([2, 20, 200])) }, () => entry(day(), pick([0.01, 1, 150, 8000, 999999999]), pick(notes), pick(EXPENSES), { income: next() < 0.15 }))
    const planned = Array.from({ length: Math.floor(next() * 4) }, (_, i) => ({
      id: `p${i}`,
      name: pick(notes),
      amount: 1 + Math.floor(next() * 1e6),
      category: pick(EXPENSES),
      every: pick(cadences),
      from: day(),
      at: 1,
    }))
    const data = book(entries, { planned, quiet: [day()], bills: { rent: pick(["bill", "not"] as const), lunch: pick(["bill", "not"] as const) } })
    const bills = billsOf(data, today)
    for (const b of [...bills, ...maybeBills(data, today)]) {
      assert.ok(!b.last || b.last < b.due, `${b.name}: last ${b.last}, due ${b.due}`)
      assert.equal(b.late, b.due < today)
      assert.ok(!(b.late && b.paid))
      assert.ok(Number.isSafeInteger(b.amount) && b.amount > 0)
    }
    const end = dayInMonth(monthOf(today), 31)
    const due = dueThisMonth(bills, today)
    assert.ok(due.every((d) => d.date >= today && d.date <= end))
    assert.equal(new Set(due.map((d) => `${bills.indexOf(d.bill)} ${d.date}`)).size, due.length, "no payment twice")
    const f = forecastMonth(data, today, bills)
    for (const x of [f.spent, f.due, f.rate, f.total, f.low, f.high]) assert.ok(Number.isSafeInteger(x), JSON.stringify(f))
    assert.ok(f.rate >= 0 && f.spent <= f.low && f.low <= f.total && f.total <= f.high, JSON.stringify(f))
  }
})

test("a bill seen once is counted as likely, until five days after its date", () => {
  const days = daily("2026-10-01", "2026-11-12", 200)
  const f = forecast(book([...days, entry("2026-10-10", 8000, "rent", "bills")]), "2026-11-12")
  assert.deepEqual([f.due, f.likely, f.total], [800000, 800000, 240000 + 800000 + 360000])
  assert.equal(forecast(book([...daily("2026-10-01", "2026-11-17", 200), entry("2026-10-10", 8000, "rent", "bills")]), "2026-11-17").likely, 0)
  assert.equal(forecast(book([...days, entry("2026-10-10", 8000, "rent", "bills")], { bills: { rent: "not" } }), "2026-11-12").likely, 0, "you said it isn't one")
})

test("December runs higher, by your own last one once there is one", () => {
  const year = (pesos: number) => [...daily("2025-09-01", "2025-11-30", 200), ...daily("2025-12-01", "2025-12-31", pesos), ...daily("2026-01-01", "2026-12-11", 200)]
  const first = forecast(book(daily("2026-09-01", "2026-12-11", 200)), "2026-12-11")
  assert.equal(first.warm, 0.15)
  assert.deepEqual([first.rate, first.total], [20000, 220000 + 400000 * 1.15], "only the days left, and not the daily rate")
  assert.equal(forecast(book(year(300)), "2026-12-11").warm, 0.325, "half as much again last year, halfway to 15%")
  assert.equal(forecast(book(daily("2026-09-01", "2026-11-11", 200)), "2026-11-11").warm, 0)
})

test("what isn't everyday life stands out, whenever it happened", () => {
  const data = book([
    ...daily("2026-09-01", "2026-12-11", 200),
    entry("2026-10-08", 68000, "hospital", "health"),
    entry("2026-12-05", 3000, "shoes", "shopping"),
    entry("2026-12-06", 350, "lazada", "shopping"),
  ])
  assert.deepEqual(
    unusual(data, "2026-12-11", []).map((s) => s.note),
    ["hospital", "shoes"]
  )
})
