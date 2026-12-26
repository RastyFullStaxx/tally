// How close is the month-end forecast, and how honest is its range? `npm run eval:forecast` makes up seeded months for
// five kinds of people, asks for the forecast on every day using only what was logged by then, and compares it with what
// the month really came to. Everyone spends more on weekends and right after payday (the 15th and the last day), makes
// the odd big purchase, pays monthly bills, and has months that run hotter or cooler than others. Synthetic on purpose:
// no real spending data is needed. Exits 1 when a range stops holding about 8 times in 10 for someone who logs most days.
import { billsOf } from "../src/lib/bills.ts"
import { bookOf, monthBook } from "../src/lib/book.ts"
import { dayInMonth, dayOf, daysIn, monthOf, shiftDay, shiftMonth, weekday } from "../src/lib/dates.ts"
import { forecastMonth } from "../src/lib/forecast.ts"
import type { Entry, ExpenseId } from "../src/lib/model.ts"

type Persona = {
  name: string
  weekday: number
  saturday: number
  sunday: number
  bills: [note: string, day: number, pesos: number][]
  jump?: { from: number; by: number }
  weekly?: [note: string, pesos: number]
  gaps?: boolean
}

const PERSONAS: Persona[] = [
  {
    name: "commuter",
    weekday: 450,
    saturday: 1100,
    sunday: 800,
    bills: [
      ["rent", 1, 8000],
      ["meralco", 10, 2300],
      ["converge", 20, 1500],
    ],
  },
  {
    name: "student",
    weekday: 260,
    saturday: 420,
    sunday: 300,
    bills: [
      ["load", 5, 300],
      ["spotify", 18, 149],
    ],
  },
  // A big grocery run every Saturday: a regular big day, which must still be projected.
  {
    name: "household",
    weekday: 900,
    saturday: 1600,
    sunday: 1400,
    bills: [
      ["rent", 2, 12000],
      ["meralco", 12, 4200],
      ["maynilad", 15, 900],
      ["pldt", 25, 1700],
    ],
    weekly: ["puregold", 3500],
  },
  // A real change in habits: from the sixth month on, everyday spending is half again as much, and stays there.
  {
    name: "new habit",
    weekday: 450,
    saturday: 900,
    sunday: 700,
    bills: [
      ["rent", 1, 8000],
      ["globe", 8, 1300],
    ],
    jump: { from: 5, by: 1.5 },
  },
  // Forgets to log: about 1 day in 5, plus a whole week now and then. Unlogged days aren't days without spending.
  {
    name: "gappy",
    weekday: 400,
    saturday: 800,
    sunday: 600,
    bills: [
      ["rent", 1, 7000],
      ["meralco", 11, 1800],
    ],
    gaps: true,
  },
]
const EVERYDAY: [string, ExpenseId][] = [
  ["lunch", "food"],
  ["grab", "transport"],
  ["puregold", "groceries"],
  ["snacks", "food"],
  ["jeep", "transport"],
  ["movie", "leisure"],
]
const BIG: [string, ExpenseId][] = [
  ["shopee haul", "shopping"],
  ["new shoes", "shopping"],
  ["birthday dinner", "leisure"],
  ["dentist", "health"],
]
const START = "2026-03"
const MONTHS = 10 // the last one is December
/** Households here spend 15 to 18% more from October to December (PSA), so December alone runs hotter than that. */
const DECEMBER = 1.25
const SEEDS = [1, 2, 3, 4, 5, 6]

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function notebook(p: Persona, seed: number): Entry[] {
  const next = random(seed)
  const noise = () => Math.exp((next() + next() + next() - 1.5) * 0.6) // roughly log-normal, middle at 1
  const entries: Entry[] = []
  const add = (date: string, pesos: number, note: string, category: ExpenseId) =>
    entries.push({ id: `${p.name}-${entries.length}`, date, amount: Math.max(1, Math.round(pesos)) * 100, income: false, note, category, createdAt: entries.length })
  const end = shiftMonth(START, MONTHS)
  let level = 1
  let month = -1
  let skipUntil = ""
  for (let date = `${START}-01`; monthOf(date) < end; date = shiftDay(date, 1)) {
    const d = dayOf(date)
    if (d === 1) {
      month++
      level = (0.85 + next() * 0.3) * (p.jump && month >= p.jump.from ? p.jump.by : 1) * (monthOf(date).endsWith("-12") ? DECEMBER : 1)
    }
    const last = daysIn(monthOf(date))
    if (p.gaps && date >= skipUntil && next() < 0.03) skipUntil = shiftDay(date, 7)
    if (p.gaps && (date < skipUntil || next() < 0.2)) continue
    const payday = [15, 16, 17, 1, 2, last].includes(d)
    const base = [p.sunday, p.weekday, p.weekday, p.weekday, p.weekday, p.weekday, p.saturday][weekday(date)] * level * (payday ? 1.4 : 1) * noise()
    const parts = 2 + Math.floor(next() * 3)
    for (let k = 0; k < parts; k++) {
      const [note, category] = EVERYDAY[Math.floor(next() * EVERYDAY.length)]
      add(date, base / parts, note, category)
    }
    if (p.weekly && weekday(date) === 6) add(date, p.weekly[1] * level * (0.8 + next() * 0.4), p.weekly[0], "groceries")
    if (next() < 0.03) {
      const [note, category] = BIG[Math.floor(next() * BIG.length)]
      add(date, 1500 + next() * 4500, note, category)
    }
    for (const [note, day, pesos] of p.bills) if (d === Math.min(day, last)) add(date, pesos * (0.9 + next() * 0.2), note, "bills")
  }
  return entries
}

/** One forecast against the real total, as parts of that total. */
type Score = { month: number; day: number; miss: number; held: boolean; width: number; pinball: number; shown: boolean }

/** What a guess at one quantile costs: a low bound that is too high hurts nine times more than one that is too low. */
const pinball = (actual: number, guess: number, q: number) => (actual < guess ? (1 - q) * (guess - actual) : q * (actual - guess))

function scores(p: Persona): Score[] {
  const out: Score[] = []
  for (const seed of SEEDS) {
    const all = notebook(p, seed * 104729 + p.name.length)
    const book = bookOf(all)
    for (let m = 0; m < MONTHS; m++) {
      const month = shiftMonth(START, m)
      const actual = monthBook(book, month).spent
      for (let day = 1; day < daysIn(month); day++) {
        const today = dayInMonth(month, day)
        const data = { entries: all.filter((e) => e.date <= today), budget: 0 }
        const f = forecastMonth(data, today, billsOf(data, today))
        const loss = (pinball(actual, f.low, 0.1) + pinball(actual, f.total, 0.5) + pinball(actual, f.high, 0.9)) / 3
        out.push({ month: m, day, miss: (f.total - actual) / actual, held: actual >= f.low && actual <= f.high, width: (f.high - f.low) / actual, pinball: loss / actual, shown: f.trust === "range" })
      }
    }
  }
  return out
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "-").padStart(8)
const missed = (list: Score[]) => pct(mean(list.map((s) => Math.abs(s.miss))))

function row(name: string, list: Score[]): string {
  const later = list.filter((s) => s.day >= 7)
  const stretch = (from: number, to: number) => missed(list.filter((s) => s.day >= from && s.day <= to))
  const held = (of: Score[]) => pct(mean(of.map((s) => +s.held)))
  return [
    name.padEnd(12),
    missed(later),
    pct(mean(later.map((s) => s.miss))),
    stretch(1, 6),
    stretch(7, 13),
    stretch(14, 20),
    stretch(21, 31),
    held(list),
    held(list.filter((s) => s.shown)),
    pct(mean(list.map((s) => +s.shown))),
    pct(mean(list.map((s) => s.width))),
    pct(mean(list.map((s) => s.pinball))),
  ].join(" ")
}

const HEADS = ["7th on", "bias", "1-6", "7-13", "14-20", "21 on", "held", "of shown", "shown", "width", "pinball"]
console.log(`${"".padEnd(12)} ${HEADS.map((h) => h.padStart(8)).join(" ")}`)
const everyone: Score[] = []
for (const p of PERSONAS) {
  const list = scores(p)
  everyone.push(...list)
  // The first two months have a table of their own: bills are still being found then.
  const known = list.filter((s) => s.month >= 2)
  const held = mean(known.map((s) => +s.held))
  const honest = p.gaps || (held >= 0.75 && held <= 0.92)
  if (!honest) process.exitCode = 1
  console.log(row(p.name, known) + (honest ? "" : "   THE RANGE ISN'T HONEST"))
}
console.log(
  row(
    "everyone",
    everyone.filter((s) => s.month >= 2)
  )
)
console.log("\nBy how long the log has run, for everyone")
for (const [name, of] of [
  ["month 1", (m: number) => m === 0],
  ["month 2", (m: number) => m === 1],
  ["month 3", (m: number) => m === 2],
  ["later", (m: number) => m > 2 && m < MONTHS - 1],
  ["December", (m: number) => m === MONTHS - 1],
] as const)
  console.log(row(name, everyone.filter((s) => of(s.month)))) // prettier-ignore
console.log("\nThe miss is |forecast - actual| / actual by day of the month. Held: how often the actual was inside the 80% range.")
