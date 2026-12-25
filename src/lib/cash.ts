// Money in hand. A log alone can't know it: the notebook starts at zero on its first day, and you didn't. Once you type
// a real balance ("balance 12000"), every figure starts from there, and what the log missed shows up as a difference.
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

/** Cash in hand: everything that came in, less everything that went out or into savings, whoever it was for. */
export const cashNow = (data: Pick<Data, "entries" | "checks">, today: string) => balance(data, "cash", today, (e) => (e.income ? e.amount : fromSavings(e) - e.amount))

export const savingsNow = (data: Pick<Data, "entries" | "checks">, today: string) => balance(data, "savings", today, (e) => (isSaving(e) ? (e.income ? -e.amount : e.amount) : -fromSavings(e)))

/** What a new balance says the log missed: above zero, that much went out without being written down. Null the first time. */
export function unlogged(data: Pick<Data, "entries" | "checks">, check: Check, today: string): number | null {
  const before = check.of === "cash" ? cashNow(data, today) : savingsNow(data, today)
  return before.known ? before.amount - check.amount : null
}
