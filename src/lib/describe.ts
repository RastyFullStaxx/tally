// Entries and readings in words, for the line's preview and for every list.
import { BUILT_IN, keyOf, type Categories } from "./categories.ts"
import { formatPeso } from "./format.ts"
import { isExpense, isIncome, isLoan, isRefund, isSaving, mine, spending, type Entry } from "./model.ts"
import { pricesIn, type Draft } from "./parse.ts"
import { fold } from "./words.ts"

type Line = Pick<Entry, "amount" | "income" | "note" | "category" | "own" | "parts" | "people">

const names = (e: Line) =>
  (e.people ?? [])
    .map((p) => p.name || "the others")
    .filter((n, i, all) => all.indexOf(n) === i)
    .join(", ")

const partsOf = (e: Line, categories: Categories) =>
  spending(e)
    .map((s) => `${categories.get(keyOf(s)).name} ${formatPeso(s.amount)}`)
    .join(", ")

/** A line's label: its category, or what kind of money it is. */
export function labelOf(e: Line, categories: Categories = BUILT_IN): string {
  if (isSaving(e)) return e.income ? "From savings" : "To savings"
  if (isLoan(e)) return e.income ? "Paid back or borrowed" : "Lent or paid back"
  if (isRefund(e)) return "Money back"
  return categories.get(keyOf(e)).name
}

/** The extra line under an entry that isn't a plain one, or null. */
export function detailOf(e: Line, categories: Categories = BUILT_IN): string | null {
  const people = e.people?.length ? names(e) : ""
  if (isLoan(e)) return e.income ? `From ${people}` : `To ${people}`
  const bits: string[] = []
  if (people) bits.push(isIncome(e) ? `${formatPeso(e.amount)} in all, some from ${people}` : `Your share of ${formatPeso(e.amount)}, with ${people}`)
  if (e.parts?.length) bits.push(partsOf(e, categories))
  return bits.length ? bits.join(". ") : null
}

/** What counts as yours, with its sign, and how to colour it. */
export function amountOf(e: Line): { text: string; tone: "ink" | "mint" | "lime" | "muted" } {
  if (isSaving(e)) return { text: `${e.income ? "-" : ""}${formatPeso(e.amount)}`, tone: "lime" }
  if (isLoan(e)) return { text: formatPeso(e.amount), tone: "muted" }
  if (isRefund(e)) return { text: `-${formatPeso(mine(e))}`, tone: "mint" }
  if (isIncome(e)) return { text: `+${formatPeso(mine(e))}`, tone: "mint" }
  return { text: formatPeso(mine(e)), tone: "ink" }
}

/** What a line does when it's more than plain spending or income, or null. */
function meaningOf(d: Draft, categories: Categories): string | null {
  const people = d.people?.length ? names(d) : ""
  if (isLoan(d)) return d.income ? `From ${people}, not income` : `To ${people}, not spending`
  if (people) return isExpense(d) ? `Your share of ${formatPeso(d.amount)}, with ${people}` : `The rest of ${formatPeso(d.amount)} was owed to you by ${people}`
  if (d.parts?.length) return partsOf(d, categories)
  if (isRefund(d)) return `Money back in ${categories.get(keyOf(d)).name}`
  // Paying the card is the same money a second time when each thing bought with it was written down.
  return d.category === "bills" && /\b(?:credit card|cc)\b/.test(fold(d.note)) ? "Skip it if you logged the purchases" : null
}

/** What to know about a line before it's saved. Null for a plain one: its chip says enough. */
export function previewOf(d: Draft, today: string, categories: Categories = BUILT_IN): string | null {
  // A number that looks like a price and doesn't count has to say so.
  const prices = pricesIn(d.note, today)
  const left = prices.length ? `${prices.join(" and ")} ${prices.length > 1 ? "stay" : "stays"} in the note` : null
  return [meaningOf(d, categories), left].filter(Boolean).join(". ") || null
}
