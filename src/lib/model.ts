// Tally's data model: what an entry is, the categories, and what's stored in `tally:v1`.
// Money is integer centavos everywhere. Dates are the phone's local day as YYYY-MM-DD.
// The stored shape only ever grows by optional fields, so an older build still opens a newer notebook. What an older build
// doesn't know in it, it keeps as it came: see `unknownIn` below and `readData` in merge.ts.
import { isRealDay } from "./dates.ts"

export const CATEGORIES = {
  food: "Food",
  groceries: "Groceries",
  transport: "Transport",
  bills: "Bills",
  shopping: "Shopping",
  health: "Health",
  leisure: "Leisure",
  other: "Other",
  income: "Income",
  savings: "Savings",
} as const

export type CategoryId = keyof typeof CATEGORIES
/** The categories money can be spent in. */
export type ExpenseId = Exclude<CategoryId, "income" | "savings">

/** The order every list of categories uses: neighbours stay distinct for colourblind eyes (see DESIGN.md). */
export const EXPENSES: readonly ExpenseId[] = ["food", "bills", "groceries", "transport", "shopping", "leisure", "health", "other"]

export const isExpenseId = (x: unknown): x is ExpenseId => typeof x === "string" && x !== "income" && x !== "savings" && Object.hasOwn(CATEGORIES, x)

/**
 * What you changed about a category: a name for a built-in one ("Leisure" is "Gala"), whether you use it, whether it's a
 * need. Or one of your own, whose id starts with "own:". Each of those is `like` a built-in one (see categories.ts).
 */
export type CategorySetting = { id: string; name: string; like?: ExpenseId; art?: string; need?: boolean; hidden?: boolean; at: number }

/** A piece of one expense that belongs to another category: the ₱500 of medicine on a ₱2,000 grocery receipt. */
export type Part = { category: ExpenseId; own?: string; amount: number; note?: string }

/** Someone else's share of the money that moved. An empty name is "the others" on a bill split without names. */
export type Share = { name: string; amount: number }

/**
 * One line in the notebook: money that went out (`income: false`) or came in (`income: true`).
 *
 * - **Expense:** out, in a spending category. `parts` puts pieces of it in other categories; the entry's own category
 *   keeps the rest, so the pieces always add up. `people` holds what others will pay back, which isn't spending.
 * - **Lent, or a debt paid back:** out, and `people` covers the whole amount.
 * - **Income:** in, category "income". `people` holds money that was only coming back, or was borrowed: not income.
 * - **Refund:** in, in a spending category. It lowers that category's spending.
 * - **Savings:** category "savings", put aside (out) or taken back out (in). Neither spending nor income.
 * - **Paid from savings:** an expense with a `goal`. That money was put aside before, so it isn't this month's spending.
 */
export type Entry = {
  id: string
  date: string
  amount: number
  income: boolean
  note: string
  category: CategoryId
  own?: string // the category of your own it's in. `category` then says what that one is like
  createdAt: number
  updatedAt?: number // last saved edit: the category learner counts it as fresh, and a merge keeps the newest
  parts?: Part[]
  people?: Share[]
  goal?: string // the goal savings go to or come from. On an expense: what it was paid from, "" for savings in general
  covered?: number // how much of an expense with a `goal` was paid from it, when that isn't all of it
}

/** The one goal there used to be. Still written for as long as it's there, for versions that know no other (see `goals`). */
export type Goal = { name: string; amount: number }

/** The id that goal was given once there could be several, and what `Data.goal` mirrors. A new goal gets an id of its own. */
export const FIRST_GOAL = "goal"

/**
 * Something you're saving for. Only the name has to be there: an `amount` of 0 is a goal without a target.
 *
 * - `by` or `each`: a date to have it by, or an amount a month. Never both.
 * - `from`: the day this plan began. Changing the amount or the date begins it again, so nobody is behind for that.
 * - `since`: the day from which what was bought for it counts as reached. Without one all of it does, unless most of the
 *   amount was bought before `from`.
 * - `first`: kept back from the month's budget before anything is spent.
 * - `again`: what happens after it's paid from. Every year (tuition), or topped back up (an emergency fund).
 * - `rest`: takes every saving that names no goal. `start`: what was there before Tally.
 */
export type SavingGoal = {
  id: string
  name: string
  amount: number
  by?: string
  each?: number
  from?: string
  since?: string
  first?: boolean
  again?: "year" | "refill"
  rest?: boolean
  start?: number
  art?: string
  done?: string
  at: number
}

/** An answer on a tip, helpful or not. `features` is always empty: older versions don't read a vote without it. */
export type TipVote = { id: string; kind: string; vote: 1 | -1; at: number; features: Record<string, number> }

/** Your answer on a bill Tally detected, by its item ("meralco"): it is one, or it isn't. Nothing is added either way. */
export type BillDecision = "bill" | "not"

export const CADENCES = { week: "week", fortnight: "2 weeks", halfmonth: "half month", month: "month", quarter: "3 months", year: "year" } as const
export type Cadence = keyof typeof CADENCES
export const PER_YEAR: Record<Cadence, number> = { week: 52, fortnight: 26, halfmonth: 24, month: 12, quarter: 4, year: 1 }

/**
 * A bill you added yourself: what, how much, how often, and one date it falls on. An installment also has how many payments
 * there are, counted from that date; without it the bill goes on. `item` is what its payments are about when that isn't the
 * name: entries for "meralco" pay a bill renamed "Electricity".
 */
export type PlannedBill = { id: string; name: string; amount: number; category: ExpenseId; own?: string; every: Cadence; from: string; times?: number; item?: string; at: number }

/** A month's budget, and optional limits for some categories (by key) inside it. It holds until a later month sets another. */
export type BudgetRow = { amount: number; limits?: Record<string, number>; at: number }

/** What happens to a month's leftover: `auto` for every month, and an answer for single months. */
export type Carry = { auto: boolean; months?: Record<string, "carry" | "fresh"> }

/** A real balance you typed in ("balance 12000"), so what's in hand starts from the truth and not from zero. */
export type Check = { id: string; of: "cash" | "savings"; date: string; at: number; amount: number }

export type Data = {
  entries: Entry[]
  budget: number // centavos a month, 0 = not set. Kept equal to this month's budget, for older builds
  budgets?: Record<string, BudgetRow> // by the month it starts (YYYY-MM)
  carry?: Carry
  goal?: Goal
  goals?: SavingGoal[]
  aside?: number // the part of what comes in to suggest putting aside, in percent. Without it Tally picks what fits
  muted?: string[] // what the advisor was told not to bring up, by topic
  categories?: CategorySetting[]
  votes?: TipVote[]
  bills?: Record<string, BillDecision>
  planned?: PlannedBill[]
  checks?: Check[]
  quiet?: string[] // days marked "nothing spent": a zero, not a gap
  deleted?: Record<string, number> // ids removed and when, so a merge doesn't bring them back
  stamps?: Record<string, number> // when each setting last changed ("goal", "carry", "bill:meralco"), for merging
  unread?: unknown[] // what this version can't read, damaged or from a newer one: kept as it came, never counted as money
}

export const EMPTY: Data = { entries: [], budget: 0 }

/** Whether the notebook holds anything worth keeping. */
export const isEmpty = (d: Data) => !d.entries.length && !d.budget && !d.goal && !d.goals?.length && !d.planned?.length && !d.checks?.length && !d.unread?.length

/** The items you said aren't bills: insights stop treating them as bills. */
export const notBills = (data: Pick<Data, "bills">) => Object.keys(data.bills ?? {}).filter((item) => data.bills![item] === "not")

type Kind = Pick<Entry, "income" | "category">
export const isSaving = (e: Pick<Entry, "category">) => e.category === "savings"
export const isIncome = (e: Pick<Entry, "category">) => e.category === "income"
/** How much of it was paid with money that was put aside before. */
export const fromSavings = (e: Kind & Pick<Entry, "amount" | "goal" | "covered">) => (isExpense(e) && e.goal !== undefined ? Math.min(e.covered ?? e.amount, e.amount) : 0)
/** Money back in a spending category: a return, a cashback. */
export const isRefund = (e: Kind) => e.income && isExpenseId(e.category)
/** Money that went out and wasn't put aside, whoever it was for. */
export const isExpense = (e: Kind) => !e.income && isExpenseId(e.category)

/** What of this entry belongs to other people. */
export const othersShare = (e: Pick<Entry, "people">) => (e.people ?? []).reduce((n, p) => n + p.amount, 0)
/** What of this entry is really yours: spent, received or refunded. */
export const mine = (e: Pick<Entry, "amount" | "people">) => e.amount - othersShare(e)
/** What savings paid of your own share. Other people's is what they cover first, and it was never your spending. */
export const paidOfMine = (e: Entry) => Math.max(0, fromSavings(e) - othersShare(e))
/** Money that only passed through: lent, borrowed, or paid back. */
export const isLoan = (e: Pick<Entry, "amount" | "people">) => !!e.people?.length && mine(e) === 0

/** Your spending on this entry, one piece per category. Refunds are negative; loans and savings give nothing. */
export function spending(e: Pick<Entry, "amount" | "income" | "category" | "own" | "parts" | "people">): Part[] {
  if (!isExpenseId(e.category)) return []
  const yours = mine(e)
  const piece = (amount: number): Part => (e.own ? { category: e.category as ExpenseId, own: e.own, amount } : { category: e.category as ExpenseId, amount })
  if (e.income) return yours ? [piece(-yours)] : []
  const parts = e.parts ?? []
  const rest = yours - parts.reduce((n, p) => n + p.amount, 0)
  return rest > 0 ? [piece(rest), ...parts] : [...parts]
}

export const isAmountLike = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0
/** A date a notebook can have. A damaged one from year 1 or 9999 would break every sum that walks the calendar. */
export const isDay = (x: unknown): x is string => typeof x === "string" && x > "1970" && x < "2200" && isRealDay(x)
/** An id of one of your own categories. */
export const isOwnId = (x: unknown): x is string => typeof x === "string" && /^own:./.test(x)
const isTime = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x)
export const isMonth = (x: unknown): x is string => typeof x === "string" && isDay(`${x}-01`)

/** Every field a thing can have, so leaving one out here doesn't compile. */
export const fields = <T>(all: Record<keyof T, 1>): ReadonlySet<string> => new Set(Object.keys(all))
const ENTRY = fields<Entry>({ id: 1, date: 1, amount: 1, income: 1, note: 1, category: 1, own: 1, createdAt: 1, updatedAt: 1, parts: 1, people: 1, goal: 1, covered: 1 })

/**
 * What's in `x` under names this version doesn't know. A newer version put it there, so it's carried along untouched: this
 * one can be open in another tab, or be what a rollback goes back to, and must not erase what the other added.
 */
export function unknownIn(x: object, known: ReadonlySet<string>): Record<string, unknown> {
  const names = Object.keys(x).filter((name) => !known.has(name))
  // Built from pairs, never by assigning: a field called "__proto__" is then a field like any other.
  return Object.fromEntries(names.map((name) => [name, (x as Record<string, unknown>)[name]]))
}
export const unknownInEntry = (e: Entry) => unknownIn(e, ENTRY)
const KNOWN: ReadonlySet<string> = new Set([
  ...fields<PlannedBill>({ id: 1, name: 1, amount: 1, category: 1, own: 1, every: 1, from: 1, times: 1, item: 1, at: 1 }),
  ...fields<SavingGoal>({ id: 1, name: 1, amount: 1, by: 1, each: 1, from: 1, first: 1, again: 1, rest: 1, start: 1, since: 1, art: 1, done: 1, at: 1 }),
  ...fields<CategorySetting>({ id: 1, name: 1, like: 1, art: 1, need: 1, hidden: 1, at: 1 }),
])
/** The same for a bill, a goal or a category. */
export const unknownInItem = (x: object) => unknownIn(x, KNOWN)

/**
 * An entry from outside (a backup, another tab, a synced copy), rebuilt from the fields Tally knows with the others beside
 * them, or null when it can't be one. Shares or parts that don't add up are dropped and the entry is kept: the money that
 * moved is certain.
 */
export function readEntry(x: unknown): Entry | null {
  if (!x || typeof x !== "object") return null
  const e = x as Record<string, unknown>
  // An id that names what every object already has couldn't be marked as deleted.
  if (typeof e.id !== "string" || !e.id || e.id === "__proto__" || !isDay(e.date) || !isAmountLike(e.amount) || typeof e.income !== "boolean" || typeof e.note !== "string") return null
  if (typeof e.category !== "string" || !Object.hasOwn(CATEGORIES, e.category) || !isTime(e.createdAt)) return null
  const entry: Entry = { ...unknownIn(e, ENTRY), id: e.id, date: e.date, amount: e.amount, income: e.income, note: e.note, category: e.category as CategoryId, createdAt: e.createdAt }
  if (isTime(e.updatedAt)) entry.updatedAt = e.updatedAt
  if (typeof e.goal === "string" && (isSaving(entry) || isExpense(entry))) {
    entry.goal = e.goal
    if (isExpense(entry) && isAmountLike(e.covered) && e.covered < entry.amount) entry.covered = e.covered
  }
  if (isSaving(entry)) return entry
  if (isOwnId(e.own) && isExpenseId(entry.category)) entry.own = e.own
  if (Array.isArray(e.people)) {
    const people = e.people.filter((p): p is Share => !!p && typeof p.name === "string" && isAmountLike(p.amount)).map((p) => ({ ...p }))
    if (people.length && people.length === e.people.length && othersShare({ people }) <= entry.amount) entry.people = people
  }
  if (Array.isArray(e.parts) && isExpense(entry)) {
    const parts = e.parts
      .filter((p): p is Part => !!p && isExpenseId(p.category) && isAmountLike(p.amount))
      .map(({ category, own, amount, note, ...unknown }) => ({ ...unknown, category, ...(isOwnId(own) ? { own } : {}), amount, ...(typeof note === "string" && note ? { note } : {}) }))
    if (parts.length && parts.length === e.parts.length && parts.reduce((n, p) => n + p.amount, 0) < mine(entry)) entry.parts = parts
  }
  return entry
}
