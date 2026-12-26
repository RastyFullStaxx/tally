// Budgets: how much a month has, what came over from the month before, limits for some categories, and what's left.
// Carry-over is worked out from the entries every time and never stored, so an entry added late for last month
// corrects this month by itself.
import { type BudgetRow, type Data } from "./model.ts"
import { between, blankDays, bookOf, gapsIn, lastWritten, monthBook, spentOn, type Book, type Spend } from "./book.ts"
import { categoriesOf } from "./categories.ts"
import { dayOf, daysBetween, daysIn, monthOf, shiftDay, shiftMonth } from "./dates.ts"
import { keptFor } from "./goals.ts"
import { stamp } from "./ledger.ts"

/** The budget in force that month: the latest one set at or before it. Null when there's none. */
export function budgetFor(data: Pick<Data, "budget" | "budgets">, month: string): BudgetRow | null {
  const starts = Object.keys(data.budgets ?? {}).filter((m) => m <= month)
  if (starts.length) {
    const row = data.budgets![starts.reduce((a, b) => (b > a ? b : a))]
    return row.amount > 0 ? row : null
  }
  // Before any month had its own: the one number there was.
  return !data.budgets && data.budget > 0 ? { amount: data.budget, at: 0 } : null
}

/**
 * Sets the budget from `month` on. Months before it keep what they had: the first change writes the old number down
 * under the first month of the notebook. Limits that no longer fit inside the total are trimmed from the smallest up.
 */
export function setBudget(data: Data, month: string, amount: number, limits: BudgetRow["limits"], now: number): Data {
  const budgets = { ...data.budgets }
  const first = bookOf(data.entries).first
  const since = first ? monthOf(first) : shiftMonth(month, -1)
  if (!data.budgets && data.budget > 0 && since < month) budgets[since] = { amount: data.budget, at: 0 }
  const kept = Object.entries(limits ?? {}).filter(([, n]) => n > 0)
  while (amount > 0 && kept.reduce((n, [, x]) => n + x, 0) > amount) kept.splice(kept.indexOf(kept.reduce((a, b) => (b[1] < a[1] ? b : a))), 1)
  const { limits: _, ...row } = budgets[month] ?? {}
  budgets[month] = { ...row, amount, at: stamp(now, budgets[month]?.at), ...(kept.length && amount > 0 ? { limits: Object.fromEntries(kept) } : {}) }
  return { ...data, budget: budgets[Object.keys(budgets).reduce((a, b) => (b > a ? b : a))].amount, budgets }
}

/** The first day written down: with a line on it, or marked as one with nothing spent. */
const firstDay = (data: Pick<Data, "entries" | "quiet">) => [bookOf(data.entries).first, data.quiet?.[0]].filter((d) => typeof d === "string").sort().at(0) // prettier-ignore
/** Whether the notebook began in this month, more than a week into it: what came before was spent, and nobody wrote it down. */
const beganLate = (first: string | undefined, month: string) => !!first && monthOf(first) === month && dayOf(first) > 7

/**
 * What a first budget comes to in the month it's set in, when that's when the notebook began: the part for the days from then
 * on, to the nearest ₱100. A whole month's money for the last six days would make each of them look five times too rich, and
 * leave something over on the 1st that nobody has. Null when the month gets all of it.
 */
export function firstShare(data: Data, month: string, amount: number, today: string): number | null {
  const first = firstDay(data) ?? today
  if (data.budgets || data.budget > 0 || month !== monthOf(today) || !beganLate(first, month)) return null
  return Math.round((amount * (daysIn(month) - dayOf(first) + 1)) / daysIn(month) / 10000) * 10000
}

/** A month can pass on at most one month's budget, and an overspent one takes back at most half of the next. */
export const MOST_BACK = 0.5

/** What was left (or overspent) as far as a month with this budget can take it. */
export const carryable = (left: number, budget: number) => Math.max(-Math.round(budget * MOST_BACK), Math.min(left, budget))

/** What `month` starts with on top of its budget: left over from the month before, or (negative) overspent in it. */
export function carryInto(data: Data, month: string): number {
  const book = bookOf(data.entries)
  if (!book.first) return 0
  // From the first month that had entries: walking forward keeps a long history linear.
  let carried = 0
  for (let m = shiftMonth(monthOf(book.first), 1); m <= month; m = shiftMonth(m, 1)) {
    const before = shiftMonth(m, -1)
    const had = budgetFor(data, before)
    const has = budgetFor(data, m)
    const said = data.carry?.months?.[m]
    const answer = said ?? (data.carry?.auto ? "carry" : "fresh")
    // A month with nothing logged says nothing about what was left.
    if (!had || !has || answer === "fresh" || !book.months.has(before)) carried = 0
    else {
      // What went to a goal that comes first was put aside, so it isn't left over.
      const left = had.amount + carried - monthBook(book, before).spent - keptFor(data, before, `${m}-01`)
      // Days nobody wrote down look like money left over. That's carried only when you say so yourself.
      carried = left > 0 && !said && blankDays(data, before) ? 0 : carryable(left, has.amount)
    }
  }
  return carried
}

/** What the month before left behind, before anyone decides what to do with it. Null when it can't be known. */
export function leftFrom(data: Data, month: string): number | null {
  const book = bookOf(data.entries)
  const before = shiftMonth(month, -1)
  const had = budgetFor(data, before)
  if (!had || !book.months.has(before)) return null
  const left = had.amount + carryInto(data, before) - monthBook(book, before).spent - keptFor(data, before, `${month}-01`)
  // A first month that had a whole month's budget for its last days.
  return left > 0 && beganLate(firstDay(data), before) && had.amount === budgetFor(data, month)?.amount ? null : left
}

export type LimitRow = { category: string | null; limit: number; spent: number; left: number } // null: everything else

export type BudgetPlan = {
  month: string
  amount: number
  carried: number
  available: number // amount + carried, less what's kept back for goals
  kept: number // for goals that come first
  spent: number
  left: number
  days: number
  day: number // days gone, today included; all of a past month, 0 for a future one
  daysLeft: number // today included; 0 unless it's this month
  due: number // bills still to come this month
  perDay: number // what each day left can take, after bills. Can be negative
  pace: number // where even spending would be by now, bills apart
  blank: { days: number; cost: number } // days that were forgotten, and what they likely took of this month so far
  limits: LimitRow[]
}

/**
 * What a day itself cost. Paying a bill isn't in it: that was set aside for, and it's gone whichever day it's paid. Money
 * back undoes what was bought in its category that day, like an order that was cancelled. The rest of it belongs to the
 * month, and is shared over the days left.
 */
export function everyday(day: readonly Spend[]): number {
  const cost = new Map<string, number>()
  for (const s of day) if (s.base !== "bills") cost.set(s.category, (cost.get(s.category) ?? 0) + s.amount)
  return [...cost.values()].reduce((n, x) => n + Math.max(0, x), 0)
}

/**
 * What a day costs you, bills apart, going by the 28 before this one: the middle one, one of the lightest, and how many of
 * them had anything on them. Null before there are 7.
 */
export function usualDays(book: Book, date: string): { usual: number; light: number; share: number } | null {
  const byDay = new Map<string, Spend[]>()
  const from = shiftDay(date, -28)
  for (const s of between(book.spends, from, shiftDay(date, -1))) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s])
  const days = [...byDay.values()]
    .map(everyday)
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  if (days.length < 7) return null
  return { usual: days[days.length >> 1], light: days[days.length >> 2], share: days.length / daysBetween(book.first! > from ? book.first! : from, date) }
}

/** This many days in a row without a line weren't all quiet ones. */
export const AWAY = 4

/**
 * The days of this month nobody wrote down, four or more in a row, and what they likely cost: what a day took in the four
 * weeks before them. Without that, every blank day would add its share to today's. A balance typed since settles them,
 * because it said what was missing.
 */
function forgotten(data: Data, today: string): BudgetPlan["blank"] {
  const book = bookOf(data.entries)
  const counted = (data.checks ?? []).reduce((last, c) => (c.of === "cash" && c.date <= today && c.date >= last ? shiftDay(c.date, 1) : last), "")
  const from = [`${monthOf(today)}-01`, book.first ?? today, counted].sort()[2]
  const gaps = gapsIn(data, from, shiftDay(today, -1)).filter((run) => run.length >= AWAY)
  const cost = gaps.map((run) => {
    // It may have begun in the month before.
    const last = lastWritten(data, run[0])
    const each = last && usualDays(book, shiftDay(last, 1))
    return each ? run.length * each.usual * each.share : 0
  })
  return { days: gaps.reduce((n, run) => n + run.length, 0), cost: Math.round(cost.reduce((a, b) => a + b, 0)) }
}

/** What each day after today can take, bills set aside. Null on the last day of the month. */
export const fromTomorrow = (plan: BudgetPlan) => (plan.daysLeft > 1 ? Math.max(0, (plan.left - plan.blank.cost - plan.due) / (plan.daysLeft - 1)) : null)

/** Everything the Budget screen and the advisor need about one month's budget. Null without a budget. */
export function budgetPlan(data: Data, month: string, today: string, due = 0): BudgetPlan | null {
  const row = budgetFor(data, month)
  if (!row) return null
  const book = bookOf(data.entries)
  const m = monthBook(book, month)
  const current = month === monthOf(today)
  const days = daysIn(month)
  const day = current ? dayOf(today) : month < monthOf(today) ? days : 0
  const carried = carryInto(data, month)
  const kept = keptFor(data, month, today)
  const available = row.amount + carried - kept
  const daysLeft = current ? days - day + 1 : 0
  const { bills } = m
  // Even spending starts with the notebook.
  const first = firstDay(data)
  const before = beganLate(first, month) ? Math.min(dayOf(first!), day) - 1 : 0
  const spentToday = current ? everyday(between(m.spends, today, today)) : 0
  const blank = current ? forgotten(data, today) : { days: day && available > m.spent ? blankDays(data, month) : 0, cost: 0 }
  const limits: LimitRow[] = []
  let limited = 0
  let inLimits = 0
  for (const { key: category } of categoriesOf(data.categories).all) {
    const limit = row.limits?.[category]
    if (!limit) continue
    const spent = spentOn(m, category)
    limits.push({ category, limit, spent, left: limit - spent })
    limited += limit
    inLimits += spent
  }
  if (limits.length) {
    // After an overspent month the limits can add up to more than there is. The rest has nothing then, not less than that.
    const rest = Math.max(0, available - limited)
    limits.push({ category: null, limit: rest, spent: m.spent - inLimits, left: rest - (m.spent - inLimits) })
  }
  return {
    month,
    amount: row.amount,
    carried,
    available,
    kept,
    spent: m.spent,
    left: available - m.spent,
    days,
    day,
    daysLeft,
    due,
    perDay: daysLeft ? Math.floor((available - (m.spent - spentToday) - blank.cost - due) / daysLeft) : 0,
    pace: Math.round(bills + (Math.max(0, available - bills - due) * (day - before)) / (days - before)),
    blank,
    limits,
  }
}
