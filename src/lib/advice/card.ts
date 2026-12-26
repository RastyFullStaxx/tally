// What a piece of advice is, and the small words every rule uses to write one.
import { formatPesoWhole as pesos, roundDown } from "../format.ts"
import type { Bill, Due } from "../bills.ts"
import { shiftDay, shortDate } from "../dates.ts"
import { goalNamed } from "../goals.ts"
import { itemName } from "../items.ts"
import { othersShare, type BudgetRow, type Entry, type SavingGoal } from "../model.ts"
import type { Facts } from "./facts.ts"
import type { FactId } from "./sources.ts"

/** What a goal's form starts with. */
export type GoalDraft = Pick<SavingGoal, "name" | "amount" | "by" | "each" | "again"> & {
  loose?: string[] // savings that were for it before it had a goal, by entry
}

export type Action =
  | { type: "budget"; amount?: number; limits?: BudgetRow["limits"] } // the budget sheet, filled in
  | { type: "bills"; add?: boolean }
  | { type: "stop"; key: string } // a subscription you no longer pay
  | { type: "goals"; id?: string; goal?: GoalDraft } // a goal, or the form for one, filled in
  | { type: "loosen"; id: string; amount: number } // moves money out of a goal, and leaves it in savings for none
  | { type: "entry"; id: string } // one entry, to change it
  | { type: "calendar" }
  | { type: "person"; key: string }
  | { type: "search"; text: string; category?: string }
  | { type: "write"; text: string } // puts a line in the entry field, ready to save
  | { type: "ask"; id: string } // opens the answer to a question
  | { type: "loans" } // marks old lines as money lent

/** What a card is about, which is also what can be switched off. */
export const TOPICS = {
  bills: ["Bills", "What's due, new prices, subscriptions"],
  budget: ["Budget", "Where the month is heading, limits"],
  saving: ["Saving", "Paydays, goals, big bills ahead"],
  habits: ["Habits", "Big days, what's above your usual"],
  people: ["People", "Who owes you, and who you owe"],
} as const
export type Topic = keyof typeof TOPICS

export type Card = {
  id: string // the same card on another day keeps its id, so an answer on it lasts
  kind: string
  topic: Topic | "safety"
  /** now: it hurts if it waits. soon: a date coming up. look: worth knowing. good: going well. */
  group: "now" | "soon" | "look" | "good"
  headline: string
  reason: string
  action: { label: string; do: Action } | null
  why: Line[]
  figure?: number // the one in the headline, which the rows behind it have to add up to
  saves?: boolean // it asks to put money aside. Only one such card shows at a time
  fact?: FactId
  bill?: string // the bill it's about, so two cards don't say the same one
}
export type Line = [label: string, value: string]
export type Rule = (f: Facts) => Omit<Card, "kind" | "topic"> | null

/** The most a card may hold. Longer isn't clearer. Held by tests over many notebooks. */
export const LIMITS = { headline: 48, reason: 120, label: 24 }

export const up = (centavos: number, to: number) => Math.ceil(centavos / (to * 100)) * to * 100
export const down = (centavos: number, to: number) => Math.floor(centavos / (to * 100)) * to * 100
/** A typed line: "save 1850 laptop". */
export const line = (word: string, centavos: number, rest = "") => `${word} ${Math.round(centavos / 100)}${rest && ` ${rest}`}`
/** How a bill was shared the last time, in the words that share it again: "split with ben", "ana owes 3000 ben owes 4000". */
function sharedAs(bill: Bill, entries: readonly Entry[]): string {
  const last = bill.whole ? entries.findLast((e) => e.date === bill.last && !e.income && !!e.people?.length && e.amount - othersShare(e) > 0) : undefined
  const people = last?.people ?? []
  const names = people.map((p) => p.name.toLowerCase())
  if (!last || !people.length) return ""
  const even = people.every((p) => Math.abs(p.amount - last.amount / (people.length + 1)) < 100)
  if (names.some((name) => !name)) return even ? `split ${people.length + 1}` : ""
  return even ? `split with ${names.join(", ")}` : people.map((p, i) => line(`${names[i]} owes`, p.amount)).join(" ")
}
/** The line that pays a bill: all that leaves your hand and who owes a part of it, out of its goal when there's money in one. */
export function payLine(bill: Bill, entries: readonly Entry[], day = "") {
  const goal = bill.pot?.holds ? bill.pot.goal : null
  const from = goal ? `from ${goalNamed(bill.name, [goal]) ? "savings" : goal.name.toLowerCase()}` : ""
  const shared = sharedAs(bill, entries)
  return line(bill.name.toLowerCase(), shared ? bill.whole! : bill.amount, [day, shared, from].filter(Boolean).join(" "))
}
/** Names in a card stay short: a note can be a whole sentence. Cut after a word, unless that leaves next to nothing. */
export const short = (name: string, most = 18) => {
  const whole = itemName(name)
  if (whole.length <= most) return whole
  const cut = whole.slice(0, most)
  const at = cut.lastIndexOf(" ")
  return `${at >= most / 2 ? cut.slice(0, at) : cut.slice(0, most - 1).trimEnd()}…`
}
/** Ends a sentence, also one that ends in a shortened name. */
export const stop = (text: string) => (text.endsWith("…") ? text : `${text}.`)
export const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`
export const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)
export const nameOf = (f: Facts, category: string) => f.categories.get(category).name
/** A category inside a sentence: the built-in ones in small letters, yours as you wrote them. */
export const label = (f: Facts, category: string) => {
  const { own, name } = f.categories.get(category)
  return own ? short(name) : name.toLowerCase()
}
/** What a person can choose to spend less on. Other isn't one thing, so there's nothing to say about it. */
export const isChoice = (f: Facts, category: string) => category !== "other" && !f.categories.get(category).need
/** A row for "Why?", left out when there's nothing in it. */
export const row = (name: string, centavos: number): Line[] => (centavos ? [[name, pesos(centavos)]] : [])
/** Pay that's due today or late, said so. Null while its day is still to come, or not known. */
export const payWaits = ({ ahead, today }: Facts): string | null =>
  !ahead.expected || ahead.expected > today ? null : ahead.expected === today ? "Pay is due today" : `Pay was due on ${shortDate(ahead.expected)}`
/** Until when the money has to last, as it's said after "until". */
export const untilPay = (f: Facts) => (payWaits(f) ? "pay comes" : shortDate(f.ahead.payday ?? shiftDay(f.ahead.end, 1)))
/** What a day can take in the month's budget. Null without one. */
export const budgetDay = ({ plan }: Facts): number | null => plan && roundDown(Math.max(0, plan.left < 0 ? 0 : plan.perDay))

/** What the bills until a date take. The ones Tally isn't sure of yet are always called likely. */
export const billRows = ({ ahead }: Facts, until: string): Line[] => [
  ...row(`Bills until ${until}`, ahead.dueTotal - ahead.likely),
  ...row(`Likely bills until ${until}`, ahead.likely),
  ...row("Paid from goals, so not counted", ahead.held),
]
/** A payment to come as a row: "Rent, 5 Jan, likely". */
export const dueRow = ({ bill, date, amount }: Due) => ({ name: `${short(bill.name, 20)}, ${shortDate(date)}${bill.sure ? "" : ", likely"}`, amount })
/** The same in a sentence: "Rent, likely on 5 Jan". */
export const dueOn = ({ bill, date }: Pick<Due, "bill" | "date">) => `${short(bill.name, 16)}${bill.sure ? "" : ", likely"} on ${shortDate(date)}`
/** The bills that come right after the days looked at: "Rent on 5 Jan", "2 bills by 12 Jan". */
export const thenDue = (after: readonly Due[]) => (after.length === 1 ? dueOn(after[0]) : `${after.length} bills by ${shortDate(after.at(-1)!.date)}`)
/** "Rent on 5 Jan is kept apart", said beside an amount that has them taken off. */
export const keptApart = (after: readonly Due[]) => `${thenDue(after)}${after.length === 1 ? `${after[0].bill.sure ? "" : ","} is` : " are"} kept apart`
/** Opens the list of bills. It holds only the sure ones, so there's no button when all that's due is likely. */
export const seeDue = ({ ahead }: Facts): Card["action"] => (ahead.due.some((d) => d.bill.sure) ? { label: "See what's due", do: { type: "bills" } } : null)

/** A row for each, and when there are more than `most`, one for all the others: what's shown still adds up. */
export function rows(all: readonly { name: string; amount: number }[], most: number): Line[] {
  const shown = all.length > most ? all.slice(0, most - 1) : all
  const rest = all.slice(shown.length)
  return [
    ...shown.map((x): Line => [x.name, pesos(x.amount)]),
    ...row(
      `${rest.length} more`,
      rest.reduce((n, x) => n + x.amount, 0)
    ),
  ]
}

/** Bills that are easy to stop. */
export const SUBSCRIPTION =
  /\b(netflix|spotify|youtube|icloud|disney|hbo|prime|viu|vivamax|crunchyroll|apple music|apple tv|microsoft|figma|grammarly|chatgpt|claude|canva|adobe|capcut|xbox|playstation|notion|dropbox|google one|gym)\b/i
/** Lending and pay-later apps, which have rules of their own. A home loan or a loan from SSS doesn't fall under those. */
export const LENDING_APP = /\b(gloan|ggives|sloan|\w*paylater|billease|atome|tala|cashalo|juanhand|digido|mocamoca)\b/i
export const CREDIT_CARD = /\bcredit card\b/i
