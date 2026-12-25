// Entries and readings in words, for the line's preview and for every list.
import { formatPeso } from "./format.ts"
import { CATEGORIES, isExpense, isIncome, isLoan, isRefund, isSaving, mine, spending, type Entry } from "./model.ts"
import type { Draft } from "./parse.ts"

type Line = Pick<Entry, "amount" | "income" | "note" | "category" | "parts" | "people">

const names = (e: Line) =>
  (e.people ?? [])
    .map((p) => p.name || "the others")
    .filter((n, i, all) => all.indexOf(n) === i)
    .join(", ")

/** A line's label: its category, or what kind of money it is. */
export function labelOf(e: Line): string {
  if (isSaving(e)) return e.income ? "From savings" : "To savings"
  if (isLoan(e)) return e.income ? "Paid back or borrowed" : "Lent or paid back"
  if (isRefund(e)) return "Money back"
  return CATEGORIES[e.category]
}

/** The extra line under an entry that isn't a plain one, or null. */
export function detailOf(e: Line): string | null {
  const people = e.people?.length ? names(e) : ""
  if (isLoan(e)) return e.income ? `From ${people}` : `To ${people}`
  const bits: string[] = []
  if (people) bits.push(isIncome(e) ? `${formatPeso(e.amount)} in all, some from ${people}` : `Your share of ${formatPeso(e.amount)}, with ${people}`)
  if (e.parts?.length)
    bits.push(
      spending(e as Entry)
        .map((s) => `${CATEGORIES[s.category]} ${formatPeso(s.amount)}`)
        .join(", ")
    )
  return bits.length ? bits.join(". ") : null
}

/** What counts as yours, with its sign, and how to colour it. */
export function amountOf(e: Line): { text: string; tone: "ink" | "mint" | "lime" | "muted" } {
  if (isSaving(e)) return { text: formatPeso(e.amount), tone: "lime" }
  if (isLoan(e)) return { text: formatPeso(e.amount), tone: "muted" }
  if (isRefund(e)) return { text: `-${formatPeso(mine(e))}`, tone: "mint" }
  if (isIncome(e)) return { text: `+${formatPeso(mine(e))}`, tone: "mint" }
  return { text: formatPeso(mine(e)), tone: "ink" }
}

/** What a line that means more than it looks will do, before it's saved. Null for a plain one: its chip says enough. */
export function previewOf(d: Draft): string | null {
  const people = (d.people ?? []).map((p) => `${p.name || "The others"} ${formatPeso(p.amount)}`).join(", ")
  if (isLoan(d)) return d.income ? `From ${people}. It doesn't count as income` : `To ${people}. It doesn't count as spending`
  if (people) return isExpense(d) ? `Your share ${formatPeso(mine(d))}. To get back: ${people}` : `${formatPeso(mine(d))} is income, ${people} was owed to you`
  if (d.parts?.length)
    return spending(d as Entry)
      .map((s) => `${CATEGORIES[s.category]} ${formatPeso(s.amount)}`)
      .join(", ")
  if (isRefund(d)) return `Money back in ${CATEGORIES[d.category]}`
  return null
}
