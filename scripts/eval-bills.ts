// How often does Tally call something a bill that isn't one, and how many real bills does it find? `npm run eval:bills`
// makes up thousands of small notebooks, each with one thing bought on chance, on a habit, or on a bill's schedule, and
// asks `billsOf` about each. Exits 1 when a pattern does worse than its limit. Synthetic on purpose: no real spending
// data is needed.
import { billsOf, maybeBills } from "../src/lib/bills.ts"
import { dayInMonth, daysBetween, shiftDay, shiftMonth, weekday } from "../src/lib/dates.ts"
import type { Cadence, Data, Entry, ExpenseId } from "../src/lib/model.ts"

const TODAY = "2026-12-10"

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const next = random(42)
const normal = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next())
/** An amount around `pesos`: 0.15 puts two in three within 15% of it. */
const about = (pesos: number, by: number) => pesos * Math.exp(by * normal())
/** A day up to `days` before or after. */
const near = (date: string, days: number) => shiftDay(date, Math.round((next() * 2 - 1) * days))

type Buy = [date: string, pesos: number]
type Pattern = { name: string; note: string; category: ExpenseId; buys: () => Buy[] }

const notebook = (p: Pattern): Data => ({
  budget: 0,
  entries: p
    .buys()
    .filter(([date]) => date <= TODAY)
    .map(([date, pesos], i) => ({ id: `${i}`, date, amount: Math.round(pesos * 100), income: false, note: p.note, category: p.category, createdAt: i }) satisfies Entry),
})

const past = (count: number) => Array.from({ length: count }, (_, i) => i)
/** Bought on chance: every day there's the same small one that it happens. */
const chance = (everyDays: number, days: number, pesos: number, by: number) => () =>
  past(days)
    .filter(() => next() < 1 / everyDays)
    .map((k): Buy => [shiftDay(TODAY, -k - 1), about(pesos, by)])
/** The last `count` months, on a day of the month, give or take. */
const monthly =
  (count: number, day: number, days: number, pesos: () => number, step = 1) =>
  () =>
    past(count).map((k): Buy => [near(dayInMonth(shiftMonth("2026-12", -k * step), day), days), pesos()])
const weekly = (count: number, from: string, step: number, pesos: () => number) => () => past(count).map((k): Buy => [near(shiftDay(from, -k * step), 1), pesos()])

/** The same with one payment 5 to 12 days early or late. */
const strayed = (buys: Buy[]): Buy[] => {
  const at = Math.floor(next() * buys.length)
  const days = (5 + Math.floor(next() * 8)) * (next() < 0.5 ? -1 : 1)
  return buys.map(([date, pesos], i): Buy => [i === at ? shiftDay(date, days) : date, pesos])
}
/** The same with one payment in two parts, up to a week apart. */
const halved = (buys: Buy[]): Buy[] => {
  const at = Math.floor(next() * buys.length)
  const part = 0.4 + next() * 0.2
  return buys.flatMap(([date, pesos], i): Buy[] => (i === at ? [[date, pesos * part], [shiftDay(date, 1 + Math.floor(next() * 7)), pesos * (1 - part)]] : [[date, pesos]])) // prettier-ignore
}

/** Not bills. The most that may be called one. */
const NOT_BILLS: [Pattern, number][] = [
  [{ name: "about monthly, one price", note: "haircut", category: "other", buys: chance(30, 180, 300, 0.02) }, 0.005],
  [{ name: "about monthly, any price", note: "haircut", category: "other", buys: chance(30, 180, 300, 0.3) }, 0.005],
  [{ name: "every 2 weeks or so", note: "haircut", category: "other", buys: chance(14, 180, 300, 0.3) }, 0.005],
  [{ name: "prepaid load, when it runs out", note: "load", category: "bills", buys: chance(20, 180, 100, 0.3) }, 0.03],
  [{ name: "every 5 days or so", note: "haircut", category: "other", buys: chance(5, 180, 300, 0.25) }, 0.005],
  [{ name: "about monthly, over a year", note: "haircut", category: "other", buys: chance(30, 365, 300, 0.02) }, 0.005],
  [{ name: "about yearly, over 4 years", note: "raincoat", category: "shopping", buys: chance(365, 1460, 600, 0.02) }, 0.005],
  [
    {
      name: "coffee most weekdays",
      note: "coffee",
      category: "food",
      buys: () =>
        past(120)
          .map((k) => shiftDay(TODAY, -k))
          .filter((d) => weekday(d) % 6 && next() < 0.8)
          .map((d): Buy => [d, 120]),
    },
    0,
  ],
  [{ name: "lunch every Friday", note: "lunch", category: "food", buys: weekly(12, "2026-12-04", 7, () => 150) }, 0],
  [{ name: "Saturday grocery run", note: "puregold", category: "groceries", buys: weekly(12, "2026-12-05", 7, () => about(3500, 0.1)) }, 0],
  [{ name: "payday grocery run", note: "puregold", category: "groceries", buys: () => [15, 30].flatMap((day) => monthly(6, day, 1, () => about(3500, 0.1))()) }, 0],
]

/** Bills: how often each comes, the dates its next payment may really be due, and the least that has to be found. */
const BILLS: [Pattern, Cadence, string[], number][] = [
  [{ name: "rent on the 1st, 2 days off", note: "rent", category: "bills", buys: monthly(6, 1, 2, () => 8000) }, "month", ["2027-01-01"], 0.99],
  [{ name: "electricity, 15% up or down", note: "meralco", category: "bills", buys: monthly(6, 12, 3, () => about(2300, 0.15)) }, "month", ["2026-12-12", "2027-01-12"], 0.9],
  [{ name: "month end, 2 days off", note: "condo dues", category: "bills", buys: monthly(6, 30, 2, () => 500) }, "month", ["2026-12-30"], 0.99],
  [{ name: "a price rise, 149 to 169", note: "spotify", category: "bills", buys: () => monthly(6, 18, 1, () => 0)().map(([d], k): Buy => [d, k < 3 ? 169 : 149]) }, "month", ["2026-12-18"], 0.99],
  [{ name: "weekly", note: "helper", category: "bills", buys: weekly(8, "2026-12-05", 7, () => about(3500, 0.05)) }, "week", ["2026-12-12"], 0.95],
  [{ name: "every 2 weeks", note: "helper", category: "bills", buys: weekly(7, "2026-12-04", 14, () => 500) }, "fortnight", ["2026-12-18"], 0.99],
  [{ name: "15th and month end", note: "loan", category: "bills", buys: () => [15, 31].flatMap((day) => monthly(4, day, 1, () => 1000)()) }, "halfmonth", ["2026-12-15"], 0.99],
  [{ name: "every 3 months", note: "insurance", category: "bills", buys: monthly(5, 5, 3, () => 1200, 3) }, "quarter", ["2027-03-05"], 0.99],
  [{ name: "yearly, seen twice", note: "icloud", category: "bills", buys: () => ["2025-11-20", "2026-11-20"].map((d): Buy => [near(d, 4), 599]) }, "year", ["2027-11-20"], 0.99],
  [{ name: "rent, one 5 to 12 days off", note: "rent", category: "bills", buys: () => strayed(monthly(6, 5, 1, () => 6500)()) }, "month", ["2027-01-05", "2026-12-05"], 0.95],
  [{ name: "rent, one in two halves", note: "rent", category: "bills", buys: () => halved(monthly(6, 5, 1, () => 6500)()) }, "month", ["2027-01-05", "2026-12-05"], 0.98],
  [
    {
      name: "rent, on another day since",
      note: "rent",
      category: "bills",
      buys: () => [...monthly(3, 5, 1, () => 6500)(), ...past(3).map((k): Buy => [near(dayInMonth(shiftMonth("2026-09", -k), 20), 1), 6500])],
    },
    "month",
    ["2027-01-05"],
    0.95,
  ],
  [{ name: "gym, one price, 2 days off", note: "gym", category: "health", buys: monthly(5, 7, 2, () => 1500) }, "month", ["2027-01-07"], 0.95],
]

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7)
let failed = false
const line = (name: string, shown: string, ok: boolean) => {
  failed ||= !ok
  console.log(`${name.padEnd(30)}${shown}${ok ? "" : "   WORSE THAN ITS LIMIT"}`)
}

console.log(`${"Not a bill".padEnd(30)} called one  asked about`)
for (const [pattern, most] of NOT_BILLS) {
  const runs = 4000
  let called = 0
  let asked = 0
  for (let i = 0; i < runs; i++) {
    const data = notebook(pattern)
    if (billsOf(data, TODAY).length) called++
    else if (maybeBills(data, TODAY).length) asked++
  }
  line(pattern.name, `${pct(called / runs)}     ${pct(asked / runs)}`, called / runs <= most)
}

console.log(`\n${"A bill".padEnd(30)}   found    right cadence  due date off by`)
for (const [pattern, every, dates, least] of BILLS) {
  const runs = 2000
  let found = 0
  let right = 0
  let off = 0
  for (let i = 0; i < runs; i++) {
    const [bill] = billsOf(notebook(pattern), TODAY)
    if (!bill) continue
    found++
    if (bill.every === every) right++
    off += Math.min(...dates.map((d) => Math.abs(daysBetween(d, bill.due))))
  }
  line(pattern.name, `${pct(found / runs)}     ${pct(right / Math.max(1, found))}        ${(off / Math.max(1, found)).toFixed(1)} days`, found / runs >= least)
}
if (failed) process.exitCode = 1
