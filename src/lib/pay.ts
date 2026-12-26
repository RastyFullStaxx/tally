// When pay comes, and what has to last until then. Apart from the advisor, because Today goes by it too and loads before it.
import { between, total, type Money } from "./book.ts"
import { dueBetween, nearest, usualDay, type Bill, type Due } from "./bills.ts"
import { dayNumber, dayOf, daysBetween, fromDayNumber, shiftDay } from "./dates.ts"
import { median } from "./needs.ts"

/** Pay by one of its names. */
export const SALARY = /\b(salary|sweldo|suweldo|payroll|sahod|sumahod|nagsahod|sumweldo|paycheck|paycheque|wages?|kinsenas|payday)\b/i
/** Money that comes beside pay. On one line with pay it's pay: "salary and 13th month". */
export const EXTRA = /\b1[34]th month|\bbonus/i
const isExtra = ({ note }: Money) => EXTRA.test(note) && !SALARY.test(note)

type Paycheck = { date: string; amount: number }
type Rhythm = { gap: number; next: string; due: string }

function byDay(incomes: readonly Money[]): Paycheck[] {
  const days = new Map<string, number>()
  for (const m of incomes) days.set(m.date, (days.get(m.date) ?? 0) + m.amount)
  return [...days].map(([date, amount]) => ({ date, amount }))
}

/**
 * The payments of about the size that brings most of the money. Small ones are left out by the money and not by how many
 * there are: a reward every week outnumbers the paydays.
 */
function sized(incomes: readonly Money[]): Paycheck[] {
  const days = byDay(incomes)
  // Half of all that came in came in payments of this size or bigger.
  let half = total(days) / 2
  const size = [...days].sort((a, b) => b.amount - a.amount).find((d) => (half -= d.amount) <= 0)?.amount ?? 0
  return days.filter((d) => d.amount >= size * 0.4)
}

const gapsOf = (days: readonly Paycheck[]) => days.slice(1).map((d, i) => daysBetween(days[i].date, d.date)).slice(-6) // prettier-ignore

/**
 * The usual days between payments, or null when they keep no rhythm: that needs two payments a half month or a month apart,
 * or three with steady gaps.
 */
function rhythmOf(days: readonly Paycheck[]): number | null {
  const gaps = gapsOf(days)
  if (!gaps.length) return null
  const gap = Math.round(median(gaps))
  // Money that comes every few days is sales or favours, not pay.
  if (gap < 6) return null
  if (gaps.length === 1) return (gap >= 28 && gap <= 31) || (gap >= 13 && gap <= 16) ? gap : null
  return median(gaps.map((g) => Math.abs(g - gap))) > Math.max(2, gap * 0.25) ? null : gap
}

/** The day pay should come after a payment, going by the days it came before. */
export function nextAfter(checks: readonly Paycheck[], gap: number, date: string): string {
  const at = dayNumber(date) + gap
  const days = checks.slice(-8).map((c) => dayNumber(c.date))
  const monthly = gap >= 28 && gap <= 31
  // Every two weeks keeps a weekday. Twice a month keeps two dates, and every other payment shares the next one's.
  const gaps = gapsOf(checks)
  const twice = gap >= 13 && gap <= 17 && !(gaps.length > 2 && gaps.every((g) => g % 7 === 0))
  const alike = monthly ? days.slice(-4) : twice ? days.filter((d) => Math.abs(dayNumber(nearest(at, dayOf(fromDayNumber(d)))) - at) <= 7) : []
  // The day of the month it keeps to, so the 30th is still the 30th after a November, and the 28th after a February.
  return alike.length ? nearest(at, usualDay(alike)) : shiftDay(date, gap)
}

/**
 * The days pay came in the last half year, with what came, and when it should come next.
 *
 * - **The rhythm comes from sources that come back,** so a gift doesn't move it, unless those are hardly any of the money:
 *   pay can have another note each time. When the biggest payments keep none (commissions, a scholarship), it's the smaller
 *   source with the most money that does (a weekly wage).
 * - **From there on any payment of about that size on a day pay is due is that pay,** whatever its note. A bonus or 13th
 *   month pay a little early isn't, because pay is still to come.
 * - Pay that's due today or up to 3 days late counts as coming tomorrow, and `due` keeps the day it should have come.
 *
 * `missed` are the days it was due, before today, with nothing written down about then.
 */
export function paysOf(incomes: readonly Money[], today: string): { checks: Paycheck[]; rhythm: Rhythm | null; missed: string[] } {
  const recent = between(incomes, shiftDay(today, -180), today)
  const plain = recent.filter((m) => !isExtra(m))
  const sources = new Map<string, Money[]>()
  for (const m of plain) sources.set(m.item, [...(sources.get(m.item) ?? []), m])
  const again = plain.filter((m) => sources.get(m.item)!.length > 1)
  const most = sized(total(again) * 4 >= total(plain) ? again : plain)
  const smaller = [...sources.values()].filter((list) => list.length > 1 && total(list) * 10 >= total(plain)).sort((a, b) => total(b) - total(a))
  const checks = [most, ...smaller.map(sized)].find((days) => rhythmOf(days) !== null)
  if (!checks) return { checks: most, rhythm: null, missed: [] }

  const gap = rhythmOf(checks)!
  const size = median(checks.map((c) => c.amount)) * 0.4
  const off = gap < 13 ? 1 : 3
  /** The payment nearest to a day pay is due, when there's one about then. */
  const cameBy = (due: string, last: string): Paycheck | undefined =>
    byDay(between(recent, shiftDay(due, -off), shiftDay(due, off)).filter((m) => m.date > last && (m.date >= due || !isExtra(m))))
      .filter((d) => d.amount >= size)
      .sort((a, b) => Math.abs(daysBetween(a.date, due)) - Math.abs(daysBetween(b.date, due)))[0]
  let last = checks[checks.length - 1].date
  const missed: string[] = []
  for (let late = false; ;) {
    const next = nextAfter(checks, gap, last)
    const came = cameBy(next, last)
    if (!came && next < today) missed.push(next)
    if (came) checks.push(came)
    else if (next > today) return { checks, rhythm: { gap, next, due: next }, missed }
    else if (!late && daysBetween(next, today) <= 3) return { checks, rhythm: { gap, next: shiftDay(today, 1), due: next }, missed }
    last = came?.date ?? next
    late = !came
  }
}

/** What usually comes on a payday about this day of the month: the 15th and the 30th often bring different amounts. */
export function usualPay(checks: readonly Paycheck[], date: string): number {
  const apart = (c: Paycheck) => Math.abs(((dayOf(c.date) - dayOf(date) + 46) % 31) - 15)
  const alike = checks.filter((c) => apart(c) <= 5)
  return median((alike.length >= 2 ? alike : checks).map((c) => c.amount))
}

/** From today to the day before the next payday, or for two weeks when nobody knows when that is. */
export type Ahead = {
  payday: string | null // always after today
  expected: string | null // the day pay should come, or should have: pay that's due today or late can still come tomorrow
  end: string
  days: number // after today
  due: Due[] // what leaves your hand for each bill, all of one that others pay a part of, and the likely ones too
  dueTotal: number
  likely: number // the part of that for bills that aren't sure yet
  held: number // what goals pay of those bills on top of that
  need: number // bills and basics until then
  after: Due[] // the bills of the two weeks after `end` when no payday is known: nothing says that money comes before them
}

/** What has to last until pay comes: `coming` are the bills, likely ones included, and `basics` is what a day of needs costs. */
export function aheadOf(coming: readonly Bill[], today: string, rhythm: Pick<Rhythm, "next" | "due"> | null, basics: number | null): Ahead {
  const payday = rhythm?.next ?? null
  // The same two weeks on every day. Up to the month's end they would grow overnight on the 1st, and turn a yes into a no.
  const end = payday ? shiftDay(payday, -1) : shiftDay(today, 13)
  const all = dueBetween(coming, today, payday ? end : shiftDay(end, 14))
  const inFull = all.filter((d) => d.hand > 0).map((d): Due => ({ ...d, amount: d.hand }))
  // Pay that's due today pays what's due today as well, like the day before said. What was late already waits for nothing.
  const paysToday = rhythm?.due === today
  const counts = (d: Due) => d.date <= end && (!paysToday || d.bill.late)
  const due = inFull.filter(counts)
  const days = daysBetween(today, end)
  return {
    payday,
    expected: rhythm?.due ?? null,
    end,
    days,
    due,
    dueTotal: total(due),
    likely: total(due.filter((d) => !d.bill.sure)),
    held: all.reduce((n, d) => (counts(d) ? n + d.held : n), 0),
    need: total(due) + (basics ?? 0) * days,
    after: inFull.filter((d) => d.date > end),
  }
}
