// A new expense far from what the same thing usually costs, which is most often a typo ("coffee 1200" for 120).
import { between, bookOf, type Spend } from "./book.ts"
import { shiftDay } from "./dates.ts"
import { formatPeso, formatPesoWhole } from "./format.ts"
import { keyOf } from "./categories.ts"
import { isExpense, mine, type Entry } from "./model.ts"

export type OddAmount = { item: string; usual: number; times: number; high: boolean }

const middle = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1]

/**
 * "The same thing" is the same item in the same category, logged at least 5 times in the 180 days before. High means 4
 * times the usual, more than half again the most ever paid, and ₱200 over; low means a quarter of the usual, well under
 * the least ever paid, and ₱100 under. So a ₱15 jeep ride that becomes ₱60, or a pricier ride across town, isn't flagged.
 */
export function oddAmount(entries: readonly Entry[], entry: Entry): OddAmount | null {
  if (!isExpense(entry) || entry.parts || entry.people || !entry.note) return null
  const { spends } = bookOf(entries)
  const me = spends.find((s) => s.id === entry.id)
  if (!me) return null
  const past = between<Spend>(spends, shiftDay(entry.date, -180), entry.date).filter((s) => s.id !== entry.id && s.whole && s.amount > 0 && s.item === me.item && s.category === keyOf(entry))
  if (past.length < 5) return null
  const amounts = past.map((s) => s.amount)
  const usual = middle([...amounts])
  const amount = mine(entry)
  const times = amount / usual
  if (times >= 4 && amount > Math.max(...amounts) * 1.5 && amount - usual >= 20000) return { item: me.item, usual, times, high: true }
  if (times <= 0.25 && amount * 1.5 < Math.min(...amounts) && usual - amount >= 10000) return { item: me.item, usual, times, high: false }
  return null
}

/** What the notice says, in plain words. A factor near 10 is usually one zero too many or too few. */
export function describeOdd({ item, usual, times, high }: OddAmount, amount: number): string {
  const tenfold = high ? times >= 8 && times <= 12 : times >= 1 / 12 && times <= 1 / 8
  const what = high ? `is ${Math.round(times)}× the usual ${formatPesoWhole(usual)}` : `is far below the usual ${formatPesoWhole(usual)}`
  return `${formatPeso(amount)} for ${item} ${what}.${tenfold ? (high ? " An extra zero?" : " A zero missing?") : ""}`
}
