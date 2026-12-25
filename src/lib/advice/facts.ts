// What the advisor knows, worked out once per look at Insights. Every figure here comes from the notebook, and the ones
// that need more history than there is are null, so a rule can't speak from numbers it doesn't have.
import { between, bookOf, monthBook, spentOn, total, type Book, type Money, type MonthBook, type Spend } from "../book.ts"
import { billsOf, dueBetween, dueThisMonth, likelyBills, type Bill, type Due } from "../bills.ts"
import { budgetPlan, type BudgetPlan, type LimitRow } from "../budget.ts"
import { categoriesOf, type Categories } from "../categories.ts"
import { cashNow, savingsNow, type Balance } from "../cash.ts"
import { completeness, forecastMonth, unusual, type Completeness, type Forecast } from "../forecast.ts"
import { dayInMonth, dayOf, daysBetween, daysIn, monthOf, shiftDay, shiftMonth } from "../dates.ts"
import { savingsOf, type Savings } from "../goals.ts"
import type { Data } from "../model.ts"
import { peopleOf, type Person } from "../people.ts"
import { oldLoans } from "../tidy.ts"

export const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Your usual month: middles over the last full months, never averages, so one wild month doesn't set the standard. */
export type Usual = { months: number; spent: number; income: number; lean: number; essentials: number }

export type Pay = {
  last: Money
  sinceDays: number
  gap: number | null // usual days between paydays, once there's a rhythm
  next: string | null // the next payday that rhythm gives, always after today
  usual: number | null // the middle-sized payment of the last half year, from 3 payments on
  expected: number // still to come this month from sources that come back
  salary: { item: string; thisYear: number; months: number; month: number } | null // a source called salary, for 13th month pay
}

/** From today to the day before the next payday, or for two weeks at least when nobody knows when that is. */
export type Ahead = {
  payday: string | null
  end: string
  days: number // after today
  due: Due[]
  dueTotal: number
  likely: number // bills that are probably coming too
  need: number // bills and basics until then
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
  bills: Bill[]
  due: Due[] // still to come this month
  dueTotal: number
  daysAfter: number // days left in the month after today
  ahead: Ahead
  odd: Spend[] // big buys that aren't part of everyday life, oldest first
  forecast: Forecast
  complete: Completeness
  cash: Balance
  savings: Balance
  pots: Savings // the same money, by goal
  people: Person[]
  usual: Usual | null
  basics: number | null // what a day of needs costs, bills and one-offs apart
  window: Window | null // the last 90 days, once there are 28
  pay: Pay | null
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

/**
 * Needs without bills over a stretch of days: what's marked as a need, and food up to a usual day's. A hospital bill is a
 * need too, but it isn't what a day costs, so big one-offs stay out.
 */
function basicsIn(spends: readonly Spend[], days: number, categories: Categories, odd: ReadonlySet<Spend>): number {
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

const isLastDay = (date: string) => dayOf(date) === daysIn(monthOf(date))

/**
 * When pay usually comes, and when it should come next. Small amounts between paydays don't count, and a rhythm needs
 * two payments a half month or a month apart, or three with steady gaps. Pay that's up to 3 days late is due tomorrow.
 */
export function paydays(incomes: readonly Money[], today: string): { gap: number; next: string } | null {
  const byDay = new Map<string, number>()
  for (const m of between(incomes, shiftDay(today, -180), today)) byDay.set(m.date, (byDay.get(m.date) ?? 0) + m.amount)
  if (byDay.size < 2) return null
  const big = median([...byDay.values()]) * 0.4
  const days = [...byDay].filter(([, sum]) => sum >= big).map(([date]) => date)
  const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d)).slice(-6) // prettier-ignore
  if (!gaps.length) return null
  const gap = Math.round(median(gaps))
  // Money that comes every few days is sales or favours, not pay.
  if (gap < 6) return null
  const monthly = gap >= 28 && gap <= 31
  const twice = gap >= 13 && gap <= 17
  if (gaps.length === 1 ? !(monthly || (twice && gap <= 16)) : median(gaps.map((g) => Math.abs(g - gap))) > Math.max(2, gap * 0.25)) return null
  const last = days[days.length - 1]
  const after = (date: string): string => {
    if (monthly) return dayInMonth(shiftMonth(monthOf(date), 1), isLastDay(date) ? 31 : dayOf(date))
    // Twice a month keeps to the same two dates: the next one is a date pay has come on before.
    const known = days.slice(-5)
    if (twice && known.length >= 4)
      for (let k = 9; k <= 20; k++) {
        const d = shiftDay(date, k)
        if (known.some((x) => dayOf(x) === dayOf(d) || (isLastDay(x) && isLastDay(d)))) return d
      }
    return shiftDay(date, Math.max(1, gap))
  }
  let next = after(last)
  if (next <= today && daysBetween(next, today) <= 3) return { gap, next: shiftDay(today, 1) }
  while (next <= today) next = after(next)
  return { gap, next }
}

function payFacts(book: Book, today: string, full: MonthBook[]): Pay | null {
  const incomes = between(book.incomes, "0000-01-01", today)
  const last = incomes.at(-1)
  if (!last) return null
  const recent = between(incomes, shiftDay(today, -180), today)
  const rhythm = paydays(incomes, today)
  // A source comes back when it showed up in at least 2 of the last 3 full months.
  const lately = full.slice(0, 3)
  const month = monthBook(book, monthOf(today))
  let expected = 0
  for (const item of new Set(lately.flatMap((m) => m.incomes.map((i) => i.item)))) {
    const each = lately.map((m) => total(m.incomes.filter((i) => i.item === item))).filter((n) => n > 0)
    if (lately.length >= 2 && each.length >= 2) expected += Math.max(0, median(each) - total(month.incomes.filter((i) => i.item === item)))
  }
  const year = between(incomes, `${today.slice(0, 4)}-01-01`, today).filter((m) => /\b(salary|sweldo|payroll|sahod)\b/i.test(m.note) && !/13th/i.test(m.note))
  // By month, finished ones first: this month's pay may still be coming.
  const byMonth = [...new Set(year.map((m) => monthOf(m.date)))].map((key) => ({ key, sum: total(year.filter((m) => monthOf(m.date) === key)) }))
  const done = byMonth.filter((m) => m.key < monthOf(today))
  const salary = year.length ? { item: year.at(-1)!.item, thisYear: total(year), months: byMonth.length, month: Math.round(median((done.length ? done : byMonth).map((m) => m.sum))) } : null
  return {
    last,
    sinceDays: daysBetween(last.date, today),
    gap: rhythm?.gap ?? null,
    next: rhythm?.next ?? null,
    usual: recent.length >= 3 ? median(recent.map((m) => m.amount)) : null,
    expected: Math.round(expected),
    salary,
  }
}

export function factsOf(data: Data, today: string): Facts {
  const book = bookOf(data.entries)
  const categories = categoriesOf(data.categories)
  const month = monthOf(today)
  const now = monthBook(book, month)
  const bills = billsOf(data, today)
  const due = dueThisMonth(bills, today)
  const dueTotal = total(due)
  const full = fullMonths(book, month)
  const first = book.first ?? today

  const from = [first, shiftDay(today, -89)].sort()[1]
  const days = daysBetween(from, today) + 1
  const window: Window | null =
    book.first && days >= 28 ? { days, income: total(between(book.incomes, from, today)), spent: total(between(book.spends, from, today)), saved: total(between(book.savings, from, today)) } : null

  const start = [first, shiftDay(today, -28)].sort()[1]
  const lately = daysBetween(start, today)
  // An old line that was really a loan isn't a big buy. The card about those comes first.
  const lent = new Set(oldLoans(data.entries).map((e) => e.id))
  const odd = unusual(data, today, bills).filter((s) => !lent.has(s.id))
  const strange = new Set(odd)
  const basics = lately >= 7 ? Math.round(basicsIn(between(book.spends, start, shiftDay(today, -1)), lately, categories, strange)) : null

  const usual: Usual | null =
    full.length >= 2
      ? {
          months: full.length,
          spent: median(full.map((m) => m.spent)),
          income: median(full.map((m) => m.income)),
          lean: Math.min(...full.map((m) => m.income)),
          essentials: median(full.map((m) => m.bills + basicsIn(m.spends, 1, categories, strange))),
        }
      : null

  const pay = payFacts(book, today, full)
  const payday = pay?.next ?? null
  const later = (a: string, b: string) => (a > b ? a : b)
  // Pay that isn't expected for months says nothing about this week.
  const end = payday ? [shiftDay(payday, -1), shiftDay(today, 35)].sort()[0] : later(dayInMonth(month, 31), shiftDay(today, 13))
  const coming = dueBetween(bills, today, end)
  const until = daysBetween(today, end)
  const ahead: Ahead = {
    payday,
    end,
    days: until,
    due: coming,
    dueTotal: total(coming),
    likely: total(dueBetween(likelyBills(data, today), today, end)),
    need: total(coming) + (basics ?? 0) * until,
  }

  return {
    data,
    categories,
    today,
    month,
    book,
    now,
    plan: budgetPlan(data, month, today, dueTotal),
    lastLimits: dayOf(today) <= 7 ? limitsBefore(data, book, month, today) : [],
    bills,
    due,
    dueTotal,
    daysAfter: now.days - dayOf(today),
    ahead,
    odd,
    forecast: forecastMonth(data, today, bills),
    complete: completeness(data, today),
    cash: cashNow(data, today),
    savings: savingsNow(data, today),
    pots: savingsOf(data, today),
    people: peopleOf(data.entries).filter((p) => p.balance !== 0),
    usual,
    basics,
    window,
    pay,
  }
}

export type Compared = { category: string; spent: number; usual: number }

/** Each category against its usual amount by this day of the month. Empty before there are 2 full months to compare with. */
export function againstUsual({ book, month, now, today, categories }: Facts): Compared[] {
  const full = fullMonths(book, month, 3)
  if (full.length < 2) return []
  const day = dayOf(today)
  const byThen = full.map((m) => between(m.spends, `${m.key}-01`, `${m.key}-${String(Math.min(day, m.days)).padStart(2, "0")}`))
  return categories.all.map(({ key: category }) => ({
    category,
    spent: spentOn(now, category),
    usual: median(byThen.map((spends) => total(spends.filter((s) => s.category === category)))),
  }))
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
