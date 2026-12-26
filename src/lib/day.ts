// The two lines at the top of Today: what's left for the day showing, and for its month. Small on purpose: it loads
// with the app, before anything else.
import { billWord, comingBills, dueThisMonth, type Bill } from "./bills.ts"
import { between, bookOf, total, type Book, type Spend } from "./book.ts"
import { budgetPlan, everyday, fromTomorrow } from "./budget.ts"
import { cashNow } from "./cash.ts"
import { monthName, monthOf, shiftDay, shortDate } from "./dates.ts"
import { count, formatPesoWhole as pesos, roundDown } from "./format.ts"
import type { Data } from "./model.ts"
import { dayOfNeeds, unusual } from "./needs.ts"
import { aheadOf, paysOf } from "./pay.ts"

/** `over` opens the detail, and is the only part that's ever a warning: how far past the budget the month really is. */
export type DayLine = { main: string; amount: string | null; detail: string; over?: string }

/** What a day costs you, bills apart, going by the 28 before this one: the middle one, and one of the lightest. Null before there are 7. */
function usualDays(book: Book, date: string): { usual: number; light: number } | null {
  const byDay = new Map<string, Spend[]>()
  for (const s of between(book.spends, shiftDay(date, -28), shiftDay(date, -1))) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s])
  const days = [...byDay.values()]
    .map(everyday)
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  return days.length >= 7 ? { usual: days[days.length >> 1], light: days[days.length >> 2] } : null
}

/**
 * What a day can take of the money in hand until pay comes, with today's spending (`spent`) as part of its share. Null without
 * a balance to count from, or with a count that can't be right.
 */
function inHand(data: Data, book: Book, today: string, coming: readonly Bill[], needs: number | null, spent: number) {
  const cash = cashNow(data, today)
  if (!cash.known || cash.amount <= -5000) return null
  const { rhythm } = paysOf(between(book.incomes, "0000-01-01", today), today)
  const { days, dueTotal, need, after, likely } = aheadOf(coming, today, rhythm, needs)
  // The bills right after two weeks without a payday are kept for as well, while there's enough to.
  const later = total(after)
  const free = cash.amount - dueTotal - (cash.amount - need >= later ? later : 0)
  const until = !rhythm ? `for the next ${days + 1} days` : `until ${rhythm.due <= today ? "pay comes" : shortDate(rhythm.next)}`
  const bills = `${pesos(dueTotal)} ${dueTotal > cash.amount ? "of" : "of it for"} ${billWord(dueTotal, likely)}`
  return {
    each: Math.floor((free + spent) / (days + 1)),
    next: days ? free / days : Infinity,
    says: `${pesos(Math.max(0, cash.amount))} in hand${!dueTotal ? ` ${until}` : dueTotal > cash.amount ? `, and ${bills} to come` : ` ${until}, ${bills}`}`,
  }
}

export function dayLine(data: Data, date: string, today: string): DayLine {
  const book = bookOf(data.entries)
  const day = between(book.spends, date, date)
  if (date !== today) {
    const spent = total(day)
    const usual = usualDays(book, date)?.usual
    // Bills apart, like the usual it's held against.
    const cost = everyday(day)
    // What savings paid for isn't the day's spending, and a day with only that isn't one with nothing on it.
    const paid = between(book.savings, date, date).some((m) => m.paid)
    if (spent < 0) return { main: "came back", amount: pesos(-spent), detail: cost ? `After ${pesos(cost)} spent` : "Nothing spent" }
    const detail = !spent
      ? day.length
        ? "Nothing spent in the end"
        : paid
          ? "Paid from savings"
          : "Nothing spent"
      : !usual
        ? "That day"
        : !cost
          ? "Bills only"
          : cost >= usual * 1.5
            ? `About ${Math.round((cost / usual) * 2) / 2} times a usual day`
            : cost <= usual * 0.6
              ? "Lighter than a usual day"
              : "About a usual day"
    return { main: spent ? "spent" : "", amount: spent ? pesos(spent) : null, detail }
  }
  const month = monthName(today)
  const all = comingBills(data, today)
  const coming = dueThisMonth(all, today)
  const plan = budgetPlan(data, monthOf(today), today, total(coming))
  if (!plan) return { main: `spent in ${month}`, amount: pesos(book.months.get(monthOf(today))?.spent ?? 0), detail: "Set a budget to see what's safe each day" }
  const spent = everyday(day)
  const needs = dayOfNeeds(
    data,
    today,
    unusual(
      data,
      today,
      all.filter((b) => b.sure)
    )
  )
  const hand = inHand(data, book, today, all, needs, spent)
  if (plan.left < 0) {
    // The month has nothing left to share out, and the day still has to be lived. One of your own light days is a figure to
    // hold to that isn't zero.
    const light = usualDays(book, today)?.light
    const over = `${pesos(-plan.left)} over`
    const detail = `${month}'s budget, ${count(plan.daysLeft, "day")} to go`
    return light
      ? { main: "left for a light day", amount: pesos(roundDown(Math.max(0, Math.min(light, hand?.each ?? light) - spent))), over, detail }
      : { main: "left for today", amount: pesos(0), over, detail }
  }
  const rest = `${pesos(plan.left)} left in ${month}`
  const bills = billWord(plan.due, total(coming.filter((d) => !d.bill.sure)))
  const withBills = `${rest}${plan.due ? `, ${pesos(plan.due)} of it for ${bills}` : ""}`
  // The budget or the money itself, whichever is less.
  const byHand = !!hand && hand.each < plan.perDay
  const left = (byHand ? hand.each : plan.perDay) - spent
  if (left >= 0) return { main: "left for today", amount: pesos(roundDown(left)), detail: byHand ? hand.says : withBills }
  // The big figure always means what's left. Over the day's share isn't over the budget, so it says what tomorrow looks like.
  if (!byHand && plan.due > plan.left) return { main: "left for today", amount: pesos(0), detail: `${rest}, and ${pesos(plan.due)} of ${bills} to come` }
  // Less than a day of needs isn't an amount that works, by the figure the advisor goes by too. Before that's known, what's left
  // is all there is to say.
  const next = fromTomorrow(plan) ?? 0
  const lasts = !byHand && (!hand || hand.next >= next)
  const works = lasts && needs !== null && next >= needs && roundDown(next) > 0
  return {
    main: "left for today",
    amount: pesos(0),
    detail: byHand && hand.each < 0 ? hand.says : `${pesos(-left)} past it. ${works ? `${pesos(roundDown(next))} a day from tomorrow still works` : lasts ? withBills : hand!.says}`,
  }
}
