// What a piece of advice is, and the small words every rule uses to write one.
import { capitalize, formatPesoWhole as pesos } from "../format.ts"
import type { Bill } from "../bills.ts"
import { goalNamed } from "../goals.ts"
import type { BudgetRow, SavingGoal } from "../model.ts"
import type { Facts } from "./facts.ts"
import type { FactId } from "./sources.ts"

/** What a goal's form starts with. */
export type GoalDraft = Pick<SavingGoal, "name" | "amount" | "by" | "again"> & {
  loose?: string[] // savings that were for it before it had a goal, by entry
}

export type Action =
  | { type: "budget"; amount?: number; limits?: BudgetRow["limits"] } // the budget sheet, filled in
  | { type: "bills" }
  | { type: "stop"; key: string } // a subscription you no longer pay
  | { type: "goals"; id?: string; goal?: GoalDraft } // a goal, or the form for one, filled in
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
  figure?: number // the one it turns on: a card that was seen comes back when this moves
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
/** The line that pays a bill, out of its goal when there's money for it in one. */
export function payLine(bill: Bill, rest = "") {
  const goal = bill.pot?.holds ? bill.pot.goal : null
  const from = goal && ` from ${goalNamed(bill.name, [goal]) ? "savings" : goal.name.toLowerCase()}`
  return line(bill.name.toLowerCase(), bill.amount, `${rest}${from ?? ""}`.trim())
}
/** Names in a card stay short: a note can be a whole sentence. */
export const short = (name: string, most = 18) => capitalize(name.length > most ? `${name.slice(0, most - 1).trimEnd()}…` : name)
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
/** What the bills until a date take. The ones Tally isn't sure of yet are always called likely. */
export const billRows = ({ ahead }: Facts, until: string): Line[] => [
  ...row(`Bills until ${until}`, ahead.dueTotal - ahead.likely),
  ...row(`Likely bills until ${until}`, ahead.likely),
  ...row("Paid from goals, so not counted", ahead.held),
]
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
export const SUBSCRIPTION = /\b(netflix|spotify|youtube|icloud|disney|hbo|max|prime|viu|vivamax|apple|chatgpt|claude|canva|adobe|capcut|xbox|playstation|notion|dropbox|google one|gym)\b/i
/** Lending apps, which have rules of their own. A home loan or a loan from SSS doesn't fall under those. */
export const LENDING_APP = /\b(gloan|sloan|billease|tala|cashalo|juanhand|digido|mocamoca)\b/i
export const CREDIT_CARD = /\bcredit card\b/i
