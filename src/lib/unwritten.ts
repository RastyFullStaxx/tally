// What a new balance says happened since the last one that nobody wrote down: pay that was due, and money that went out.
import { between, bookOf, gapsIn } from "./book.ts"
import { cashNow } from "./cash.ts"
import { daysBetween, shiftDay } from "./dates.ts"
import type { Check, Data } from "./model.ts"
import { paysOf, usualPay } from "./pay.ts"

export type Unwritten = {
  pays: { date: string; amount: number; note: string }[] // paydays that went by without a line, with what usually comes
  out: number // what went out if they came. Below zero, more is there than all of that explains
  day: string // when that most likely was
}

/** Null when no balance was typed before this one: then nothing says what there should be. */
export function unwritten(data: Data, check: Check): Unwritten | null {
  const { known, amount, since } = cashNow(data, check.date)
  if (!known) return null
  const incomes = between(bookOf(data.entries).incomes, "0000-01-01", check.date)
  const { checks, missed } = paysOf(incomes, check.date)
  const last = checks.at(-1)
  const note = incomes.filter((m) => m.date === last?.date).reduce((a, b) => (b.amount > a.amount ? b : a), { amount: 0, note: "pay" }).note
  const pays = checks.length < 3 ? [] : missed.filter((date) => date > since!).map((date) => ({ date, amount: usualPay(checks, date), note }))
  return { pays, out: amount + pays.reduce((n, p) => n + p.amount, 0) - check.amount, day: whenMissing(data, since!, check.date) }
}

/**
 * The middle of the days nobody wrote down, when you've just come back from three or more of them. Otherwise it went a little
 * at a time, on days that were written down, and there's no telling when: then it's the day it was found.
 */
export function whenMissing(data: Pick<Data, "entries" | "quiet">, since: string, today: string): string {
  const gap = gapsIn(data, shiftDay(since, 1), shiftDay(today, -1)).findLast((run) => run.length >= 3)
  return gap && daysBetween(gap.at(-1)!, today) <= 7 ? gap[gap.length >> 1] : today
}
