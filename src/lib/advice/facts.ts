// What the advisor knows, worked out once per look at Insights. Every figure here comes from the notebook, and the ones
// that need more history than there is are null, so a rule can't speak from numbers it doesn't have.
import { between, bookOf, gapsIn, monthBook, spentOn, total, type Book, type Money, type MonthBook, type Spend } from "../book.ts"
import { comingBills, dueBetween, dueThisMonth, dueTotal, installmentPaid, type Bill, type Due } from "../bills.ts"
import { AWAY, budgetPlan, type BudgetPlan, type LimitRow } from "../budget.ts"
import { categoriesOf, type Categories } from "../categories.ts"
import { cashNow, savingsNow, type Balance } from "../cash.ts"
import { completeness, forecastMonth, type Completeness, type Forecast } from "../forecast.ts"
import { dayInMonth, dayOf, daysBetween, monthOf, shiftDay, shiftMonth } from "../dates.ts"
import { savingsOf, type Savings } from "../goals.ts"
import type { Data, Entry } from "../model.ts"
import { basicsIn, dayOfNeeds, everydaysOf, median, MONTH, unusual } from "../needs.ts"
import { aheadOf, nextAfter, paysOf, usualPay, type Ahead } from "../pay.ts"
import { peopleOf, type Person } from "../people.ts"
import { oldLoans } from "../tidy.ts"

/** Your usual month: middles over the last full months, never averages, so one wild month doesn't set the standard. */
export type Usual = { months: number; spent: number; income: number; lean: number; essentials: number }

export type Pay = {
  last: Money
  sinceDays: number
  gap: number | null // usual days between paydays, once there's a rhythm
  next: string | null // the next payday that rhythm gives, always after today
  due: string | null // when it should come, or should have: up to three days ago
  coming: string[] // that one and the paydays after it, up to the first one past the next four months
  usual: number | null // what comes on a middling payday of the last half year, from 3 of them on
  usualNext: number | null // the same for the next payday: the 15th and the 30th often bring different amounts
}

export type Window = { days: number; income: number; spent: number; saved: number }

export type Facts = {
  data: Data
  categories: Categories
  today: string
  month: string
  book: Book
  now: MonthBook
  plan: BudgetPlan | null
  lastLimits: (LimitRow & { old: number | null })[] // last month's, with what the category cost a month before it had one
  bills: Bill[] // the sure ones
  due: Due[] // still to come this month, the sure ones. `plan.due` has the likely ones in it too
  daysAfter: number // days left in the month after today
  ahead: Ahead
  odd: Spend[] // big buys that aren't part of everyday life, oldest first
  forecast: Forecast
  complete: Completeness
  unwritten: number // the most days in a row without a line since the money was last counted, or since pay came
  cash: Balance
  savings: Balance
  pots: Savings // the same money, by goal
  people: Person[]
  usual: Usual | null
  lastMonth: { key: string; spent: number } | null // the last full month and what it cost
  basics: number | null // what a day of needs costs, bills and one-offs apart
  pace: number | null // what a day costs, bills apart, over the last 4 weeks or since the first line, from a week on
  window: Window | null // the last 90 days, once there are 28
  pay: Pay | null
  short: number // what the next pay can't carry of the bills and needs up to the pay after it. 0 until its usual amount is known
}

/** Last month's limits. `old` is the middle of up to three whole months before the category's first limit. */
function limitsBefore(data: Data, book: Book, month: string, today: string): Facts["lastLimits"] {
  const rows = budgetPlan(data, shiftMonth(month, -1), today)?.limits.filter((l) => l.category !== null) ?? []
  return rows.map((l) => {
    const since = Object.keys(data.budgets ?? {})
      .sort()
      .find((m) => data.budgets![m].limits?.[l.category!])
    const before = since ? fullMonths(book, since, 3) : []
    return { ...l, old: before.length >= 2 ? median(before.map((m) => spentOn(m, l.category!))) : null }
  })
}

/** The part of a month's days that has to have an entry before it says anything about a usual month. */
const KEPT_UP = 0.4
const loggedIn = (book: Book, m: MonthBook) => m.daily.filter((_, i) => book.logged.has(dayInMonth(m.key, i + 1))).length

/**
 * Full months before this one, newest first: tracking had begun by the 5th, and it went on. A month that was given up after
 * three days isn't a cheap one.
 */
export function fullMonths(book: Book, month: string, most = 6): MonthBook[] {
  const months: MonthBook[] = []
  for (let i = 1; i <= most; i++) {
    const key = shiftMonth(month, -i)
    if (!book.first || book.first > `${key}-05`) break
    const m = book.months.get(key)
    if (m && m.spent > 0 && loggedIn(book, m) >= m.days * KEPT_UP) months.push(m)
  }
  return months
}

function payFacts(book: Book, today: string): Pay | null {
  const incomes = between(book.incomes, "0000-01-01", today)
  const { checks, rhythm } = paysOf(incomes, today)
  const coming: string[] = []
  if (rhythm) for (let day = rhythm.next; coming.push(day) < 2 || day <= shiftDay(today, 120);) day = nextAfter(checks, rhythm.gap, day)
  const usual = checks.length ? median(checks.map((c) => c.amount)) : 0
  // A small reward that came after pay isn't the last pay.
  const last = incomes.findLast((m) => m.amount >= usual * 0.4) ?? incomes.at(-1)
  if (!last) return null
  return {
    last,
    sinceDays: daysBetween(last.date, today),
    gap: rhythm?.gap ?? null,
    next: rhythm?.next ?? null,
    due: rhythm?.due ?? null,
    coming,
    usual: checks.length >= 3 ? usual : null,
    usualNext: checks.length >= 3 && rhythm ? usualPay(checks, rhythm.due) : null,
  }
}

/** What spending comes to without old lines that were really loans (`lent`): they aren't what a month costs, or a big buy. */
export function costOf(entries: readonly Entry[]) {
  const lent = new Set(oldLoans(entries).map((e) => e.id))
  return { lent, cost: (spends: readonly Spend[]) => total(spends.filter((s) => !lent.has(s.id))) }
}

/** What a day costs, bills apart and one-offs included. Null before there's a week to go by, or with half of it missing. */
export function paceOf(data: Data, today: string, bills: readonly Bill[]): number | null {
  const { spent, logged } = everydaysOf(data, today, bills)
  const [days, kept] = [spent.slice(-MONTH), logged.slice(-MONTH).filter(Boolean).length]
  return days.length < 7 || kept * 2 < days.length ? null : Math.round(days.reduce((n, x) => n + x, 0) / kept)
}

/** Paydays seldom meet the bills evenly: rent and power can both wait for one of the two. Said while there's still pay to keep some of. */
function shortNext(bills: readonly Bill[], pay: Pay | null, basics: number | null, today: string): number {
  const [next, then] = pay?.coming ?? []
  if (!next || !then || !pay?.usualNext || basics === null) return 0
  const due = dueBetween(bills, today, shiftDay(then, -1)).filter((d) => d.date >= next)
  const over = due.reduce((n, d) => n + d.hand, 0) + basics * daysBetween(next, then) - pay.usualNext
  return over >= Math.max(50000, pay.usualNext * 0.05) ? Math.round(over) : 0
}

export function factsOf(data: Data, today: string): Facts {
  const book = bookOf(data.entries)
  const categories = categoriesOf(data.categories)
  const month = monthOf(today)
  const now = monthBook(book, month)
  const coming = comingBills(data, today)
  const bills = coming.filter((b) => b.sure)
  const full = fullMonths(book, month)
  const first = book.first ?? today

  const from = [first, shiftDay(today, -89)].sort()[1]
  const days = daysBetween(from, today) + 1
  const { lent, cost } = costOf(data.entries)
  const window: Window | null =
    book.first && days >= 28 ? { days, income: total(between(book.incomes, from, today)), spent: cost(between(book.spends, from, today)), saved: total(between(book.savings, from, today)) } : null

  const big = unusual(data, today, bills)
  const strange = new Set(big)
  const odd = big.filter((s) => !lent.has(s.id))
  const basics = dayOfNeeds(data, today, big)

  const usual: Usual | null =
    full.length >= 2
      ? {
          months: full.length,
          spent: median(full.map((m) => cost(m.spends))),
          income: median(full.map((m) => m.income)),
          lean: Math.min(...full.map((m) => m.income)),
          essentials: median(full.map((m) => m.bills + basicsIn(m.spends, 1, categories, strange))),
        }
      : null

  const pay = payFacts(book, today)
  const ahead = aheadOf(coming, today, pay?.next && pay.due ? { next: pay.next, due: pay.due } : null, basics)
  const cash = cashNow(data, today)
  const counted = cash.since ?? pay?.last.date ?? shiftDay(today, -28)

  return {
    data,
    categories,
    today,
    month,
    book,
    now,
    plan: budgetPlan(data, month, today, dueTotal(coming, today)),
    lastLimits: dayOf(today) <= 7 ? limitsBefore(data, book, month, today) : [],
    bills,
    due: dueThisMonth(bills, today),
    daysAfter: now.days - dayOf(today),
    ahead,
    odd,
    forecast: forecastMonth(data, today, bills),
    complete: completeness(data, today),
    unwritten: Math.max(0, ...gapsIn(data, [shiftDay(counted, 1), book.first ?? today].sort()[1], shiftDay(today, -1)).map((run) => run.length)),
    cash,
    savings: savingsNow(data, today),
    pots: savingsOf(data, today),
    people: peopleOf(data.entries).filter((p) => p.balance !== 0),
    usual,
    lastMonth: full[0] ? { key: full[0].key, spent: cost(full[0].spends) } : null,
    basics,
    pace: paceOf(data, today, bills),
    window,
    pay,
    short: shortNext(bills, pay, basics, today),
  }
}

/**
 * Whether days were forgotten since the money was counted. What they cost is still in that count, so nothing can be promised
 * from it, though what it can't cover it still can't.
 */
export const isStale = (f: Pick<Facts, "unwritten">) => f.unwritten >= AWAY

export type Compared = { category: string; spent: number; usual: number }

/**
 * Each category against its usual amount by this day of the month, installments apart. Empty before there are 2 full months
 * to compare with.
 */
export function againstUsual(f: Facts): Compared[] {
  const months = byThisDay(f)
  if (!months) return []
  return f.categories.all.map(({ key: category }) => {
    const [spent, ...before] = months.map((spends) => total(spends.filter((s) => s.category === category)))
    return { category, spent, usual: median(before) }
  })
}

/** This month's spending, then the same days of up to 3 full months before it, without installments. Null before there are 2. */
function byThisDay(f: Facts): Spend[][] | null {
  const { book, month, now, today } = f
  const full = fullMonths(book, month, 3)
  if (full.length < 2) return null
  const owed = installmentPaid(f.data, f.today)
  return [now.spends, ...full.map((m) => between(m.spends, `${m.key}-01`, dayInMonth(m.key, dayOf(today))))].map((spends) => spends.filter((s) => !owed(s)))
}

export type ItemTotal = { item: string; count: number; total: number }

/** What the spending was on, biggest total first. */
export function topItems(spends: readonly Spend[], most = 3): ItemTotal[] {
  const items = new Map<string, ItemTotal>()
  for (const s of spends) {
    const seen = items.get(s.item) ?? { item: s.item, count: 0, total: 0 }
    seen.count++
    seen.total += s.amount
    items.set(s.item, seen)
  }
  return [...items.values()].sort((a, b) => b.total - a.total).slice(0, most)
}

/**
 * What took a category above its usual: what cost more than it usually does by this day, the biggest rise first. The rent is
 * most of the bills every month, so it's never what made them more.
 */
export function risen(f: Facts, category: string, most = 1): ItemTotal[] {
  const [now = [], ...before] = (byThisDay(f) ?? []).map((spends) =>
    topItems(
      spends.filter((s) => s.category === category),
      Infinity
    )
  )
  const more = new Map(now.map((i) => [i, i.total - median(before.map((items) => items.find((x) => x.item === i.item)?.total ?? 0))]))
  const up = now.filter((i) => more.get(i)! > 0).sort((a, b) => more.get(b)! - more.get(a)!)
  return (up.length ? up : now).slice(0, most)
}
