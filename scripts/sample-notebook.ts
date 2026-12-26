// A made-up notebook to try Tally with: `node scripts/sample-notebook.ts > sample.json`, then Settings, Restore a backup.
// Twelve weeks of a young professional in Metro Manila: two paydays a month, rent and utilities, commutes, food,
// a Saturday grocery run, freelance money that comes whenever, a savings goal and a Christmas month. Seeded, so every
// run gives the same entries. Synthetic on purpose: nobody's real spending belongs in this repository.
import { daysIn, monthOf, shiftDay, toDate } from "../src/lib/dates.ts"
import type { CategoryId, Data, Entry } from "../src/lib/model.ts"

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Habit = [note: string, category: CategoryId, from: number, to: number, chance: number]

const WEEKDAY: Habit[] = [
  ["jeep", "transport", 13, 26, 0.75],
  ["mrt", "transport", 20, 28, 0.6],
  ["lunch", "food", 95, 160, 0.8],
  ["coffee", "food", 85, 190, 0.45],
  ["grab home", "transport", 165, 320, 0.2],
  ["merienda", "food", 35, 80, 0.3],
  ["7-eleven", "food", 45, 140, 0.25],
  ["dinner", "food", 110, 210, 0.4],
]
const WEEKEND: Habit[] = [
  ["jollibee", "food", 160, 380, 0.4],
  ["samgyup", "food", 399, 549, 0.18],
  ["grab to mall", "transport", 180, 340, 0.35],
  ["movie", "leisure", 350, 420, 0.15],
  ["milktea", "food", 110, 165, 0.35],
  ["palengke", "groceries", 220, 480, 0.35],
  ["dinner with friends", "food", 350, 900, 0.25],
]
const MONTHLY: [note: string, category: CategoryId, day: number, pesos: number, wobble: number][] = [
  ["rent", "bills", 5, 6500, 0],
  ["meralco", "bills", 12, 1700, 0.15],
  ["converge", "bills", 18, 1500, 0],
  ["netflix", "bills", 21, 249, 0],
  ["spotify", "bills", 24, 169, 0],
  ["globe load", "bills", 9, 300, 0],
]
const ODD: [date: string, note: string, category: CategoryId, pesos: number][] = [
  ["2026-10-17", "shopee keyboard", "shopping", 2199],
  ["2026-10-31", "halloween party", "leisure", 850],
  ["2026-11-08", "dentist", "health", 1500],
  ["2026-11-11", "shopee 11.11", "shopping", 1849],
  ["2026-11-21", "uniqlo jacket", "shopping", 1990],
  ["2026-12-05", "watsons vitamins", "health", 640],
  ["2026-12-12", "lazada 12.12 gifts", "shopping", 3250],
  ["2026-12-16", "exchange gift", "shopping", 500],
  ["2026-12-19", "christmas party share", "leisure", 1200],
  ["2026-12-23", "sm gifts for family", "shopping", 4380],
  ["2026-12-24", "noche buena puregold", "groceries", 2870],
]
const INCOME: [date: string, note: string, pesos: number][] = [
  ["2026-10-15", "salary", 18500],
  ["2026-10-30", "salary", 18500],
  ["2026-11-06", "freelance logo", 4000],
  ["2026-11-15", "salary", 18500],
  ["2026-11-30", "salary", 18500],
  ["2026-12-15", "salary", 18500],
  ["2026-12-18", "13th month", 9250],
]
const SAVED: [date: string, note: string, pesos: number, out: boolean][] = [
  ["2026-10-15", "laptop", 2000, false],
  ["2026-10-30", "laptop", 2000, false],
  ["2026-11-15", "laptop", 2500, false],
  ["2026-11-24", "", 1500, true],
  ["2026-12-15", "laptop", 2000, false],
]

/** The sample notebook, from 5 October 2026 to `until` (inclusive). */
export function sampleNotebook(until = "2026-12-25", seed = 20261005): Data {
  const next = random(seed)
  const entries: Entry[] = []
  const add = (date: string, pesos: number, note: string, category: CategoryId, income = false) =>
    entries.push({ id: `sample-${entries.length}`, date, amount: Math.round(pesos) * 100, income, note, category, createdAt: toDate(date).getTime() + entries.length })
  for (let date = "2026-10-05"; date <= until; date = shiftDay(date, 1)) {
    const day = Number(date.slice(8, 10))
    const weekday = toDate(date).getDay()
    const weekend = weekday === 0 || weekday === 6
    for (const [d, note, pesos] of INCOME) if (d === date) add(date, pesos, note, "income", true)
    for (const [d, note, pesos, out] of SAVED) if (d === date) add(date, pesos, note, "savings", out)
    for (const [note, category, due, pesos, wobble] of MONTHLY) if (day === Math.min(due, daysIn(monthOf(date)))) add(date, pesos * (1 + (next() * 2 - 1) * wobble), note, category)
    const month = date.startsWith("2026-12") ? 1.25 : 1 // December runs hotter
    for (const [note, category, from, to, chance] of weekend ? WEEKEND : WEEKDAY) if (next() < chance * (month > 1 ? 1.1 : 1)) add(date, (from + next() * (to - from)) * month, note, category)
    if (weekday === 6) add(date, 950 + next() * 700, "puregold", "groceries")
    for (const [d, note, category, pesos] of ODD) if (d === date) add(date, pesos, note, category)
  }
  return { entries, budget: 3_400_000, goal: { name: "Laptop", amount: 4_500_000 } }
}

if (process.argv[1]?.endsWith("sample-notebook.ts")) console.log(JSON.stringify({ app: "tally", version: 1, exportedAt: new Date().toISOString(), ...sampleNotebook() }, null, 2))
