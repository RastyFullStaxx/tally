// Money in hand. A log alone can't know it: the notebook starts at zero on its first day, and you didn't. Once you type
// a real balance ("balance 12000"), every figure starts from there, and what the log missed shows up as a difference.
import { longestGap } from "./book.ts"
import { shiftDay } from "./dates.ts"
import { fromSavings, isSaving, type Check, type Data, type Entry } from "./model.ts"

export type Balance = {
  amount: number
  known: boolean // false: only what the log adds up to, which isn't what you have
  since: string | null // the day of the balance you typed
}

/** Whether an entry came after a balance check. On the same day, the order you typed them in decides. */
const after = (e: Entry, c: Check) => e.date > c.date || (e.date === c.date && e.createdAt > c.at)

function balance(data: Pick<Data, "entries" | "checks">, of: Check["of"], today: string, change: (e: Entry) => number): Balance {
  const check = (data.checks ?? []).filter((c) => c.of === of && c.date <= today).reduce<Check | null>((a, b) => (!a || b.date > a.date || (b.date === a.date && b.at > a.at) ? b : a), null)
  let amount = check?.amount ?? 0
  for (const e of data.entries) if (e.date <= today && (!check || after(e, check))) amount += change(e)
  return { amount, known: !!check, since: check?.date ?? null }
}

/** What an entry did to the cash in hand: what came in, less what went out or into savings, whoever it was for. */
const toCash = (e: Entry) => (e.income ? e.amount : fromSavings(e) - e.amount)

export const cashNow = (data: Pick<Data, "entries" | "checks">, today: string) => balance(data, "cash", today, toCash)
/** What's left in hand of everything that came in since a day, for someone who never typed a balance. */
export const cashSince = (data: Pick<Data, "entries">, from: string, today: string) => data.entries.reduce((n, e) => (e.date >= from && e.date <= today ? n + toCash(e) : n), 0)

export const savingsNow = (data: Pick<Data, "entries" | "checks">, today: string) => balance(data, "savings", today, (e) => (isSaving(e) ? (e.income ? -e.amount : e.amount) : -fromSavings(e)))

/** What a new balance says the log missed: above zero, that much went out without being written down. Null the first time. */
export function unlogged(data: Pick<Data, "entries" | "checks">, check: Check, today: string): number | null {
  const before = check.of === "cash" ? cashNow(data, today) : savingsNow(data, today)
  return before.known ? before.amount - check.amount : null
}

/**
 * When money that a balance found missing most likely went out: the middle of the longest stretch nobody wrote down since
 * the balance before it (`since`), from three days on. Without one it's that same day.
 */
export function whenMissing(data: Pick<Data, "entries" | "quiet">, since: string, today: string): string {
  const gap = longestGap(data, shiftDay(since, 1), shiftDay(today, -1))
  return gap.length >= 3 ? gap[gap.length >> 1] : today
}
