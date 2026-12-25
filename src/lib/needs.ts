// What a day of needs costs, and the big buys that aren't part of everyday life. Apart from the advisor and the forecast,
// because Today goes by them too and loads before either.
import { endedBills, installmentPaid, middle, paymentOf, type Bill } from "./bills.ts"
import { between, bookOf, type Spend } from "./book.ts"
import { categoriesOf, type Categories } from "./categories.ts"
import { dayNumber, daysBetween, fromDayNumber, shiftDay } from "./dates.ts"
import type { Data } from "./model.ts"

export const MONTH = 28 // four weeks, so every weekday counts the same
export const ONE_OFF = 2.5 // a big buy is over 2.5 times a usual day
const HISTORY = 490 // days looked at: a year of finished months, and the three before last December

export const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Whether a day is written down. One marked quiet is: it's a zero, not a gap. */
export function loggedOn(data: Data): (date: string) => boolean {
  const { logged } = bookOf(data.entries)
  const quiet = new Set(data.quiet)
  return (date) => logged.has(date) || quiet.has(date)
}

/** Everyday spending, day by day up to today. Bills are left out: they come on their own dates. */
export type Days = {
  start: number // the day number of index 0
  spent: number[]
  logged: boolean[]
  // Money that may be a one-off: something not bought in the 4 weeks before, or a refund.
  fresh: { at: number; amount: number; spend: Spend }[]
}

export function everydaysOf(data: Data, today: string, bills: readonly Bill[]): Days {
  const book = bookOf(data.entries)
  const end = dayNumber(today)
  const start = book.first && book.first <= today ? Math.max(dayNumber(book.first), end - HISTORY) : end
  const isLogged = loggedOn(data)
  const spent = new Array<number>(end - start + 1).fill(0)
  const logged = spent.map((_, i) => isLogged(fromDayNumber(start + i)))
  const fresh: Days["fresh"] = []
  // An installment can share its name with other buys, so it has its own way to tell.
  const pays = [...bills, ...endedBills(data, today)].filter((b) => !b.times || b.times === 1).map(paymentOf)
  const isInstallment = installmentPaid(data, today)
  const seen = new Map<string, { at: number; isNew: boolean }>()
  for (const s of between(book.spends, fromDayNumber(start), today)) {
    if (s.base === "bills" || isInstallment(s) || pays.some((is) => is(s))) continue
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
 * Big buys that aren't part of everyday life: over 2.5 times a usual day, and not bought in the 4 weeks before. A hospital
 * bill, a laptop. Oldest first.
 */
export function unusual(data: Data, today: string, bills: readonly Bill[]): Spend[] {
  const { spent, fresh } = everydaysOf(data, today, bills)
  return fresh
    .filter(({ at, amount }) => {
      const before = spent.slice(Math.max(0, at - MONTH), at)
      const usual = middle(before.length >= 7 ? before : spent.slice(0, MONTH).filter((_, i) => i !== at))
      return amount > 0 && usual > 0 && amount > usual * ONE_OFF
    })
    .map((f) => f.spend)
}

/**
 * Needs without bills over a stretch of days: what's marked as a need, and food up to a usual day's. A hospital bill is a
 * need too, but it isn't what a day costs, so big one-offs stay out.
 */
export function basicsIn(spends: readonly Spend[], days: number, categories: Categories, odd: ReadonlySet<Spend>): number {
  const food = new Map<string, number>()
  let other = 0
  for (const s of spends) {
    if (s.base === "bills" || odd.has(s)) continue
    if (categories.get(s.category).need) other += s.amount
    else if (s.category === "food") food.set(s.date, (food.get(s.date) ?? 0) + s.amount)
  }
  const meals = [...food.values()]
  // A birthday dinner isn't a need, and neither is it a reason to call every lunch a treat.
  const usual = meals.length ? median(meals) : 0
  return Math.max(0, other + meals.reduce((n, x) => n + Math.min(x, usual), 0)) / days
}

/** What a day of needs costs by the last 28 days, bills and big one-offs (`odd`) apart. Null before there are 7 days to go by. */
export function dayOfNeeds(data: Data, today: string, odd: readonly Spend[]): number | null {
  const book = bookOf(data.entries)
  const start = [book.first ?? today, shiftDay(today, -MONTH)].sort()[1]
  const days = daysBetween(start, today)
  return days < 7 ? null : Math.round(basicsIn(between(book.spends, start, shiftDay(today, -1)), days, categoriesOf(data.categories), new Set(odd)))
}
