// Changing an entry that's saved: what other people's parts do when its amount is corrected, and what to say about it after.
import { keyOf } from "./categories.ts"
import { fullDate } from "./dates.ts"
import { capitalize, formatPeso } from "./format.ts"
import type { Draft } from "./line/reading.ts"
import { isExpenseId, isLoan, isSaving, type Data, type Entry } from "./model.ts"
import { balanceWith } from "./people.ts"

/** How the parts of other people follow the amount: `whole` when all of it is theirs, and never more than `most`. */
export type Shares = { whole: boolean; most: number }

/**
 * How the parts stood when the entry was opened. A loan or a payback is theirs whole, a payback only up to what was owed. A
 * dinner may be split evenly. Null when somebody typed the parts: those stay as they are.
 */
export function sharesOf(entry: Entry, entries: readonly Entry[]): Shares | null {
  const { people = [], amount, income } = entry
  if (!people.length) return { whole: income, most: Infinity }
  const each = people[0].amount
  if (people.some((p) => p.amount !== each)) return null
  if (!income && each === Math.floor(amount / (people.length + 1))) return { whole: false, most: Infinity }
  if (people.length === 1) {
    const before = balanceWith(people[0].name, entries.filter((e) => e.id !== entry.id)) // prettier-ignore
    const owed = income ? before : -before
    if (owed > 0 && each === Math.min(amount, owed)) return { whole: true, most: owed }
  }
  return each === Math.floor(amount / people.length) ? { whole: true, most: Infinity } : null
}

/** What each of `n` people's part is when nobody types it, once `typed` of the amount is someone's already. */
export const partEach = (amount: number, typed: number, n: number, { whole, most }: Shares) => Math.max(0, Math.min(most, Math.floor((amount - typed) / (n + (whole ? 0 : 1)))))

/** What an edit changed, in the one sentence that matters most. `place` is the name of its category now. */
export function whatChanged(was: Entry, now: Entry, place: string): string {
  if (now.date !== was.date) return `Moved to ${fullDate(now.date)}.`
  if (now.amount !== was.amount) {
    const [share, more] = now.people ?? []
    const theirs = share?.name && !more && !isLoan(now) ? ` ${share.name}'s part is ${formatPeso(share.amount)}.` : ""
    return `${formatPeso(was.amount)} is now ${formatPeso(now.amount)}.${theirs}`
  }
  if (isExpenseId(now.category) && isExpenseId(was.category) && keyOf(now) !== keyOf(was)) return `${now.note && now.note.length < 30 ? capitalize(now.note) : "It"} is in ${place} now.`
  return "Saved."
}

/** The same thing once more. A saving goes to the same goal. What savings paid for once isn't paid by them again. */
export function again({ goals }: Pick<Data, "goals">, same: Entry): Draft {
  const { amount, income, note, category, own, parts, people, goal } = same
  const kept = isSaving(same) && goal && goals?.some((g) => g.id === goal && !g.done)
  return { amount, income, note, category, ...(own ? { own } : {}), ...(parts ? { parts } : {}), ...(people ? { people } : {}), ...(kept ? { goal } : {}) }
}
