// What this month will come to: what's spent, the bills still to come, and everyday spending at its daily rate for the
// days left, with a range that should hold 8 times in 10. Measured with `npm run eval:forecast`.
import { comingBills, dueThisMonth, middle, paymentOf, type Bill } from "./bills.ts"
import { between, bookOf, monthBook, total, type Spend } from "./book.ts"
import { dayNumber, dayOf, daysIn, fromDayNumber, monthOf, shiftMonth } from "./dates.ts"
import type { Data } from "./model.ts"

/** How much of the last 28 days is written down. A day marked quiet counts: it's a zero, not a gap. */
export type Completeness = { days: number; logged: number; share: number }

export type Forecast = {
  spent: number
  due: number // bills still to come, the likely ones included, less what their goals pay
  likely: number // of those, the ones Tally hasn't seen often enough to be sure of
  rate: number // everyday spending a day
  total: number
  low: number
  high: number
  warm: number // what December adds to everyday spending, as a part of it: 0.15 is 15% more
  trust: "range" | "point" | "none" // how much of it can be shown: the range, the total alone, or nothing yet
}

/**
 * The part of the last 4 weeks that has to be logged for a forecast at all, and before it may say a month is under
 * budget. Forgotten days can only add spending, so "over" holds with fewer.
 */
export const ENOUGH_DAYS = 0.5
export const MOST_DAYS = 0.8
const MONTH = 28 // four weeks, so every weekday counts the same
const ONE_OFF = 2.5 // a big buy is over 2.5 times a usual day
const LEAN = 14 // how many days' worth of the last 4 weeks the rate leans on
/** Households here spend 15 to 18% more from October to December than in the three months before (PSA, 2017 to 2025). */
const DECEMBER = 0.15
const HISTORY = 490 // days looked at: a year of finished months, and the three before last December

const sum = (xs: readonly number[]) => xs.reduce((n, x) => n + x, 0)
const mean = (xs: readonly number[]) => sum(xs) / xs.length

function loggedOn(data: Data): (date: string) => boolean {
  const { logged } = bookOf(data.entries)
  const quiet = new Set(data.quiet)
  return (date) => logged.has(date) || quiet.has(date)
}

/** The last 28 days, or the days since the first entry. Today only counts once something is logged: it isn't over. */
export function completeness(data: Data, today: string): Completeness {
  const { first } = bookOf(data.entries)
  if (!first || first > today) return { days: 0, logged: 0, share: 0 }
  const isLogged = loggedOn(data)
  const end = dayNumber(today) - (isLogged(today) ? 0 : 1)
  const days = Math.min(MONTH, end - dayNumber(first) + 1)
  let logged = 0
  for (let i = 0; i < days; i++) if (isLogged(fromDayNumber(end - i))) logged++
  return { days, logged, share: logged / days }
}

/** Everyday spending, day by day up to today. Bills are left out: they come on their own dates. */
type Days = {
  start: number // the day number of index 0
  spent: number[]
  logged: boolean[]
  // Money that may be a one-off: something not bought in the 4 weeks before, or a refund.
  fresh: { at: number; amount: number; spend: Spend }[]
}

function everyday(data: Data, today: string, bills: readonly Bill[]): Days {
  const book = bookOf(data.entries)
  const end = dayNumber(today)
  const start = book.first && book.first <= today ? Math.max(dayNumber(book.first), end - HISTORY) : end
  const isLogged = loggedOn(data)
  const spent = new Array<number>(end - start + 1).fill(0)
  const logged = spent.map((_, i) => isLogged(fromDayNumber(start + i)))
  const fresh: Days["fresh"] = []
  const pays = bills.map(paymentOf)
  const seen = new Map<string, { at: number; isNew: boolean }>()
  for (const s of between(book.spends, fromDayNumber(start), today)) {
    if (s.base === "bills" || pays.some((is) => is(s))) continue
    const at = Math.min(dayNumber(s.date) - start, spent.length - 1)
    const before = seen.get(s.item)
    const isNew = !before || (before.at === at ? before.isNew : at - before.at > MONTH)
    spent[at] += s.amount
    if (isNew || s.amount < 0) fresh.push({ at, amount: s.amount, spend: s })
    seen.set(s.item, { at, isNew })
  }
  return { start, spent, logged, fresh }
}

/**
 * Everyday spending per day, as it looked on day `at`, the `day`th of its month:
 * - **One-offs count once.** A big buy of something new is in what's spent, but isn't projected onto the days left. A
 *   weekly grocery run still is. A big refund is left out the same way.
 * - **It leans on the last 4 weeks**, as if they were 14 more days of this month, so a payday splurge on the 1st doesn't
 *   set the pace. Only when half of those days are logged: a gap isn't a day without spending.
 */
function rateOn({ spent, logged, fresh }: Days, at: number, day: number): number {
  const first = Math.max(0, at - day + 1)
  const from = at - MONTH
  const steady = from >= 0 && logged.slice(from, at).filter(Boolean).length >= MONTH / 2
  const usual = middle(spent.slice(steady ? from : first, at + 1))
  const oneOffs = usual > 0 ? fresh.filter((f) => Math.abs(f.amount) > usual * ONE_OFF) : []
  const ongoing = (a: number, b: number) => sum(spent.slice(a, b)) - oneOffs.reduce((n, f) => (f.at >= a && f.at < b ? n + f.amount : n), 0)
  const month = ongoing(first, at + 1)
  const days = at - first + 1
  return Math.max(0, steady ? (month + (LEAN * ongoing(from, at)) / MONTH) / (days + LEAN) : month / days)
}

/**
 * How much spending jumps around by chance, as the variance of one day next to the rate. It's read from how much each of
 * the last 12 weeks differs from the one before: day by day, a grocery run every Saturday would count as chance, and so
 * would a habit that changed for good. Under 4 weeks there's nothing to compare, and days have to do.
 */
function noise({ spent }: Days, at: number, rate: number): number {
  const weeks: number[] = []
  for (let end = at + 1; end >= 7 && weeks.length < 12; end -= 7) weeks.push(sum(spent.slice(end - 7, end)) / (rate * 7))
  const variance = weeks.length < 4 ? mean(spent.slice(0, at + 1).map((x) => (x / rate - 1) ** 2)) : (7 / 2) * mean(weeks.slice(1).map((week, i) => (week - weeks[i]) ** 2))
  return Math.min(4, variance)
}

/**
 * How far whole months stray from their rate, beyond what chance explains: a hot month, a trip, December. Learned by
 * forecasting each finished month from its 5th, 13th and 21st. It starts from 25% either way (0.0625 as a variance), worth
 * 4 months, so one odd month can't set it. A month logged less than half the time says nothing.
 */
function strayMonths(days: Days, today: string): number {
  const strays: number[] = []
  for (let month = shiftMonth(monthOf(today), -1); ; month = shiftMonth(month, -1)) {
    const first = dayNumber(`${month}-01`) - days.start
    if (first < 0) break
    const end = first + daysIn(month)
    if (days.logged.slice(first, end).filter(Boolean).length < (end - first) / 2) continue
    const found: number[] = []
    for (const day of [5, 13, 21]) {
      const at = first + day - 1
      const left = end - at - 1
      const rate = rateOn(days, at, day)
      if (rate > 0) found.push((sum(days.spent.slice(at + 1, end)) / (rate * left) - 1) ** 2 - noise(days, at, rate) / left)
    }
    if (found.length) strays.push(Math.min(0.5, Math.max(0, mean(found))))
  }
  return Math.min(0.36, (4 * 0.0625 + sum(strays)) / (4 + strays.length))
}

/** Everyday spending a day in a finished month, or null when the log doesn't hold most of it. */
function everydayIn(days: Days, month: string): number | null {
  const first = dayNumber(`${month}-01`) - days.start
  const end = first + daysIn(month)
  if (first < 0 || end > days.spent.length || days.logged.slice(first, end).filter(Boolean).length < daysIn(month) * 0.6) return null
  return mean(days.spent.slice(first, end))
}

/** What December adds to everyday spending: what it added for you last year, halfway to what it adds for most people. */
function december(days: Days, today: string): number {
  if (!monthOf(today).endsWith("-12")) return 0
  const last = shiftMonth(monthOf(today), -12)
  const then = everydayIn(days, last)
  const before = [1, 2, 3].map((k) => everydayIn(days, shiftMonth(last, -k))).filter((n): n is number => !!n)
  return then === null || !before.length ? DECEMBER : Math.min(0.6, Math.max(0, (then / middle(before) - 1 + DECEMBER) / 2))
}

/**
 * Big buys that aren't part of everyday life: over 2.5 times a usual day, and not bought in the 4 weeks before. A hospital
 * bill, a laptop. Oldest first.
 */
export function unusual(data: Data, today: string, bills: readonly Bill[]): Spend[] {
  const { spent, fresh } = everyday(data, today, bills)
  return fresh
    .filter(({ at, amount }) => {
      const before = spent.slice(Math.max(0, at - MONTH), at)
      const usual = middle(before.length >= 7 ? before : spent.slice(0, MONTH).filter((_, i) => i !== at))
      return amount > 0 && usual > 0 && amount > usual * ONE_OFF
    })
    .map((f) => f.spend)
}

/** The forecast for today's month. `bills` are the ones from `billsOf`. */
export function forecastMonth(data: Data, today: string, bills: readonly Bill[]): Forecast {
  const book = bookOf(data.entries)
  const month = monthOf(today)
  const day = dayOf(today)
  const days = everyday(data, today, bills)
  const at = days.spent.length - 1
  const { spent } = monthBook(book, month)
  const coming = dueThisMonth(comingBills(data, today), today)
  const due = total(coming)
  const likely = total(coming.filter((d) => !d.bill.sure))
  const rate = rateOn(days, at, day)
  const left = daysIn(month) - day

  // What's still to come can't go below zero and has a long upper tail, so its range is log-normal around the middle.
  const rest = rate * left
  const warm = december(days, today)
  const more = rest + due
  const variance = (rest > 0 ? rest ** 2 * (strayMonths(days, today) + noise(days, at, rate) / left) : 0) + (0.1 * due) ** 2
  const reach = more > 0 ? Math.exp(1.28 * Math.sqrt(Math.log(1 + variance / more ** 2))) : 1

  // A week of this month, or 4 weeks of history: with less, one lunch would set the whole month.
  const { share } = completeness(data, today)
  const early = at < MONTH && Math.min(day, at + 1) < 7
  // Before two finished months there can be bills nobody has told Tally about, and a range would promise too much.
  const blind = !bills.length && (!book.first || book.first > `${shiftMonth(month, -2)}-05`)
  const trust = early || share < ENOUGH_DAYS ? "none" : share < MOST_DAYS || blind ? "point" : "range"
  // The low end leaves December out, and the high end counts it twice: how much it adds is the least sure part.
  const [low, high] = [spent + more / reach, spent + (more + rest * warm * 2) * reach]
  return { spent, due, likely, rate: Math.round(rate), warm, total: Math.round(spent + more + rest * warm), low: Math.round(low), high: Math.round(high), trust }
}
