// The Book: everything that adds up money reads this instead of the raw entries. It's built in one pass, sorted once,
// and remembered for as long as the entries don't change, so a screen full of figures costs one walk of the notebook.
// In the Book every spend is already your own share, in its own category (see `spending` in model.ts). What was paid from
// savings isn't one: that money left the month it was put aside in. It still pays a bill, so bills are matched with `payments`.
import { keyOf } from "./categories.ts"
import { fromSavings, isIncome, isSaving, mine, othersShare, spending, type Entry, type ExpenseId } from "./model.ts"
import { daysBetween, daysIn, monthOf } from "./dates.ts"
import { itemKeys } from "./items.ts"

/**
 * One piece of spending. `amount` is negative for a refund. `item` is what it was, without the details ("grab").
 * `category` is a key, so one of your own is apart from the built-in one it's like, which is `base`. `moved` is what left your
 * hand for it: other people's shares are in that, and what savings paid.
 */
export type Spend = { id: string; date: string; amount: number; category: string; base: ExpenseId; note: string; item: string; at: number; whole: boolean; moved: number }
export type Money = { id: string; date: string; amount: number; note: string; item: string; at: number; goal?: string; paid?: boolean }

export type MonthBook = {
  key: string
  days: number
  spends: Spend[]
  incomes: Money[]
  spent: number
  income: number
  saved: number // put into savings minus taken out
  paid: number // bought with savings: not this month's spending, so it's in none of the figures below
  daily: number[] // spending by day, index 0 = the 1st
  byCategory: Map<string, number> // by category key, only the ones with something in them
  bills: number // spent on bills, your own kinds of bill included
}

export type Book = {
  size: number
  first: string | null // the first day with an entry
  spends: Spend[] // oldest first
  payments: Spend[] // the same with what savings paid still in them: what a bill is paid with
  incomes: Money[]
  savings: Money[] // negative when taken out, or (`paid`) when something was bought with it
  months: Map<string, MonthBook>
  logged: Set<string> // days with at least one entry
}

export const emptyMonth = (key: string): MonthBook => ({
  key,
  days: daysIn(key),
  spends: [],
  incomes: [],
  spent: 0,
  income: 0,
  saved: 0,
  paid: 0,
  daily: new Array<number>(daysIn(key)).fill(0),
  byCategory: new Map(),
  bills: 0,
})

/** What a month spent in one category. */
export const spentOn = (month: MonthBook, key: string) => month.byCategory.get(key) ?? 0

function build(entries: readonly Entry[]): Book {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))
  const items = itemKeys(sorted)
  const book: Book = { size: entries.length, first: sorted[0]?.date ?? null, spends: [], payments: [], incomes: [], savings: [], months: new Map(), logged: new Set() }
  let month: MonthBook | undefined
  sorted.forEach((e, i) => {
    const key = monthOf(e.date)
    if (month?.key !== key) book.months.set(key, (month = emptyMonth(key)))
    book.logged.add(e.date)
    const base = { id: e.id, date: e.date, note: e.note, item: items[i], at: e.createdAt }
    if (isSaving(e)) {
      const amount = e.income ? -e.amount : e.amount
      book.savings.push({ ...base, amount, ...(e.goal !== undefined ? { goal: e.goal } : {}) })
      month.saved += amount
      return
    }
    if (isIncome(e)) {
      const amount = mine(e)
      if (!amount) return
      const money = { ...base, amount }
      book.incomes.push(money)
      month.incomes.push(money)
      month.income += amount
      return
    }
    const parts = spending(e)
    // Other people's shares go with the entry's own category.
    let pieces = parts.map((p, i): Spend => ({
      ...base,
      note: p.note ?? e.note,
      amount: p.amount,
      category: keyOf(p),
      base: p.category,
      whole: parts.length === 1,
      moved: p.amount + (i || e.income ? 0 : othersShare(e)),
    }))
    book.payments.push(...pieces)
    let covered = fromSavings(e)
    if (covered) {
      book.savings.push({ ...base, amount: -covered, goal: e.goal, paid: true })
      // What savings paid for comes off the pieces, the biggest first. Other people's share isn't yours to begin with.
      covered = Math.max(0, covered - (e.amount - mine(e)))
      pieces = pieces
        .sort((a, b) => b.amount - a.amount)
        .map((p) => {
          const off = Math.min(p.amount, covered)
          covered -= off
          month!.paid += off
          return { ...p, amount: p.amount - off }
        })
        .filter((p) => p.amount > 0)
    }
    for (const spend of pieces) {
      book.spends.push(spend)
      month.spends.push(spend)
      month.spent += spend.amount
      month.daily[Number(e.date.slice(8, 10)) - 1] += spend.amount
      month.byCategory.set(spend.category, spentOn(month, spend.category) + spend.amount)
      if (spend.base === "bills") month.bills += spend.amount
    }
  })
  return book
}

const built = new WeakMap<readonly Entry[], Book>()

/** The Book for these entries. The same array gives the same Book back, so call it wherever it's needed. */
export function bookOf(entries: readonly Entry[]): Book {
  let book = built.get(entries)
  if (!book) built.set(entries, (book = build(entries)))
  return book
}

/** How many days of a month the notebook has up to a day. One that began on the 27th of April has four of them, not thirty. */
export const daysKept = (book: Book, key: string, to: string) => {
  const from = book.first && book.first > `${key}-01` ? book.first : `${key}-01`
  return Math.max(1, daysBetween(from, to < `${key}-${daysIn(key)}` ? to : `${key}-${daysIn(key)}`) + 1)
}

export const monthBook = (book: Book, key: string): MonthBook => book.months.get(key) ?? emptyMonth(key)

/** The part of a date-sorted list from `from` to `to`, both included, found by binary search. */
export function between<T extends { date: string }>(list: readonly T[], from: string, to: string): T[] {
  const at = (day: string, after: boolean) => {
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[mid].date < day || (after && list[mid].date === day)) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return from > to ? [] : list.slice(at(from, false), at(to, true))
}

export const total = (list: readonly { amount: number }[]) => list.reduce((n, x) => n + x.amount, 0)
