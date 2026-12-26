// Setting a budget, and what the month before left. Apart from `budget.ts`, which Today needs to say what's left.
import type { BudgetRow, Data } from "./model.ts"
import { bookOf, monthBook } from "./book.ts"
import { beganLate, budgetFor, carryInto, firstDay } from "./budget.ts"
import { dayOf, daysIn, monthOf, shiftMonth } from "./dates.ts"
import { keptFor } from "./goals.ts"
import { stamp } from "./ledger.ts"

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
