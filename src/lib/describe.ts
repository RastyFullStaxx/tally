// Entries and readings in words, for the line's preview and for every list.
import { BUILT_IN, keyOf, type Categories } from "./categories.ts"
import { formatPeso } from "./format.ts"
import { fromSavings, isExpense, isIncome, isLoan, isRefund, isSaving, mine, spending, type Entry, type SavingGoal } from "./model.ts"
import type { Pots } from "./line/goal-line.ts"
import { pricesIn } from "./line/prices.ts"
import type { Draft } from "./line/reading.ts"
import { fold } from "./words.ts"

type Line = Pick<Entry, "amount" | "income" | "note" | "category" | "own" | "parts" | "people" | "goal" | "covered">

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

/** Which savings an entry went into, or was paid from. Null when it has nothing to do with them, or its note says it. */
function potOf(e: Line, goals: readonly Pick<SavingGoal, "id" | "name">[]): string | null {
  const name = goals.find((g) => g.id === e.goal)?.name
  const from = fromSavings(e)
  if (from) return `${from < e.amount ? `${formatPeso(from)} of it` : "Paid"} from ${name ?? "savings"}`
  return isSaving(e) && name && fold(name) !== fold(e.note) ? `${e.income ? "From" : "For"} ${name}` : null
}

/** The extra line under an entry that isn't a plain one, or null. */
export function detailOf(e: Line, categories: Categories = BUILT_IN, goals: readonly Pick<SavingGoal, "id" | "name">[] = []): string | null {
  const people = e.people?.length ? names(e) : ""
  if (isLoan(e)) return e.income ? `From ${people}` : `To ${people}`
  const bits: string[] = []
  if (people) bits.push(isIncome(e) ? `${formatPeso(e.amount)} in all, some from ${people}` : `Your share of ${formatPeso(e.amount)}, with ${people}`)
  if (e.parts?.length) bits.push(partsOf(e, categories))
  const pot = potOf(e, goals)
  if (pot) bits.push(pot)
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

/** Who paid, when a line is your part of something and as much owed to them (see `paidBy`). */
export function payerOf(drafts: readonly Draft[]): string | null {
  const [owed, bought] = [drafts.at(-1), drafts.slice(0, -1)]
  if (!owed || !bought.length || !isLoan(owed) || !owed.income || owed.people?.length !== 1 || !bought.every((d) => isExpense(d) && !isLoan(d))) return null
  return bought.reduce((n, d) => n + mine(d), 0) === owed.amount && owed.note.endsWith(" paid") ? owed.people[0].name : null
}

/** What a line does when it's more than plain spending or income, or null. */
function meaningOf(d: Draft, categories: Categories, savings: Pots): string | null {
  const pot = savings.goals.find((g) => g.goal.id === d.goal)
  if (pot && isSaving(d)) {
    const { name, amount } = pot.goal
    const then = pot.saved + (d.income ? -d.amount : d.amount)
    return then < 0 && d.income ? `That's ${formatPeso(-then)} more than ${name} holds` : `${name} then has ${formatPeso(Math.max(0, then))}${!d.income && amount ? ` of ${formatPeso(amount)}` : ""}`
  }
  const from = fromSavings(d)
  if (from) return `${potOf(d, savings.goals.map((g) => g.goal))}${from < d.amount ? "" : ", not from your budget"}` // prettier-ignore
  const people = d.people?.length ? names(d) : ""
  if (isLoan(d)) return d.income ? `From ${people}, not income` : `To ${people}, not spending`
  if (people) return isExpense(d) ? `Your share of ${formatPeso(d.amount)}, with ${people}` : `The rest of ${formatPeso(d.amount)} was owed to you by ${people}`
  if (d.parts?.length) return partsOf(d, categories)
  if (isRefund(d)) return `Money back in ${categories.get(keyOf(d)).name}`
  // Paying the card, or the app that let you pay later, is the same money a second time when each thing bought was written down.
  return d.category === "bills" && /\b(?:credit card|cc|\w*paylater|ggives|atome|billease)\b/.test(fold(d.note)) ? "Skip it if you logged the purchases" : null
}

/** What to know about a line before it's saved. Null for a plain one: its chip says enough. */
export function previewOf(d: Draft, today: string, categories: Categories = BUILT_IN, savings: Pots = { total: 0, goals: [] }): string | null {
  // A number that looks like a price and doesn't count has to say so.
  const prices = pricesIn(d.note, today)
  const left = prices.length ? `${prices.join(" and ")} ${prices.length > 1 ? "stay" : "stays"} in the note` : null
  return [meaningOf(d, categories, savings), left].filter(Boolean).join(". ") || null
}
