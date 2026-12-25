// Reading a typed line: "jollibee 245" is ₱245 of Food. A plain line stays plain: the largest number is the amount, the
// other words are the note. A few exact patterns mean more (splits, people, savings, dates, a real balance), and a line
// that doesn't fully match one is read as an ordinary line. Pure, so `npm test` runs it under plain Node.
import { CATEGORIES, EXPENSES, isExpenseId, othersShare, type CategoryId, type Entry, type ExpenseId, type Part } from "./model.ts"
import { formatPeso } from "./format.ts"
import { readPeople, takeSplit, type Known } from "./people-line.ts"
import { takeDate } from "./when.ts"
import { KNOWN, fold, wordsOf } from "./words.ts"

export type Draft = Pick<Entry, "amount" | "income" | "note" | "category" | "parts" | "people">

export type Reading =
  | { kind: "entry"; draft: Draft; date: string | null } // date: only when the line names another day
  | { kind: "balance"; of: "cash" | "savings"; amount: number }
  | { kind: "hint"; text: string } // why it can't be saved yet, and what to type instead

export type Guess = (note: string, amount: number) => CategoryId
export type Context = { today: string; guess?: Guess; people?: Known }

/** The largest amount a line can hold: ₱999,999,999. Past that it's a typo, and money stops being exact. */
export const MAX_AMOUNT = 99_999_999_900
/** Over this (₱1,000,000), a line asks before it's saved. */
export const BIG_AMOUNT = 100_000_000

// Commas only where thousands go ("1,250", not "1,2,3"); any decimals, rounded to centavos.
const AMOUNT = /^\+?(?:₱|php|p)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(k?)(?:php|pesos?)?$/i

/** "1,250.50" → 125050, "p150" → 15000, "25k" → 2500000, "120+80" → 20000; anything else, or past the maximum → null. */
export function parseAmount(word: string): number | null {
  const text = word.trim().replace(/[,:;.)]+$/, "")
  if (/^\d[\d,.]*(\+\d[\d,.]*)+$/.test(text)) {
    const sum = text.split("+").reduce<number>((n, part) => n + (parseAmount(part) ?? NaN), 0)
    return sum <= MAX_AMOUNT ? sum : null
  }
  const m = AMOUNT.exec(text)
  if (!m) return null
  const centavos = Math.round(Number(`${m[1].replace(/,/g, "")}.${m[2] ?? "0"}`) * (m[3] ? 1000 : 1) * 100)
  return centavos > 0 && centavos <= MAX_AMOUNT ? centavos : null
}

const isAmount = (word: string) => parseAmount(word) !== null

/** Why a line has no amount Tally can use, in words that say what to type instead. */
export function missingAmountHint(text: string): string {
  if (/(^|\s)-\s*\d/.test(text)) return "For money back, type refund: refund 50 lazada"
  if (/\d{10,}|\d{1,3}(,\d{3}){3,}/.test(text.replace(/\.\d*/g, ""))) return "That's more than ₱999,999,999. Check the zeros."
  if (/\d,\d{1,2}(?!\d)/.test(text)) return "Commas go between thousands, like 1,250"
  return "Add an amount, like coffee 120"
}

const INCOME_WORDS = new Set("salary sweldo payroll income bonus allowance commission freelance".split(" "))
const REFUND_WORDS = new Set("refund refunded cashback".split(" "))
const SAVE_WORDS = new Set("save saved savings ipon".split(" "))
const WITHDRAW_WORDS = new Set("withdraw withdrew".split(" "))
// Joining words left out of a savings note: "2000 to savings" needs none, "ipon para sa laptop" is "laptop".
const SAVING_FILLER = new Set("to into in from for my the put move moved transfer transferred add added deposit deposited sa para ng nag mag ko".split(" "))
const BALANCE_WORDS = new Set("balance bal".split(" "))
const BALANCE_FILLER = new Set("cash hand on in of is now my ko savings saved".split(" "))

/** The built-in guess: the category of the longest phrase Tally knows in the note, else Other. */
export function keywordCategory(note: string): ExpenseId {
  const words = wordsOf(note)
  for (const n of [3, 2, 1]) {
    for (let i = 0; i + n <= words.length; i++) {
      const found = KNOWN.get(words.slice(i, i + n).join(" "))
      if (found) return found
    }
  }
  return "other"
}

/** A category said by name: "food", "bills", "transpo". */
function namedCategory(label: string): ExpenseId | null {
  const word = fold(label.trim())
  return EXPENSES.find((c) => c === word || (word.length >= 5 && fold(CATEGORIES[c]).startsWith(word))) ?? null
}

const asExpense = (c: CategoryId): ExpenseId => (isExpenseId(c) ? c : "other")
const noteOf = (words: string[]) =>
  words
    .join(" ")
    .replace(/^\+\s*/, "")
    .replace(/[,:;]+$/, "")
    .trim()

/** The largest amount among the words, the words without it, and whether the line has a plus. */
function takeAmount(words: string[]): { amount: number; rest: string[]; plus: boolean } | null {
  let at = -1
  let amount = 0
  words.forEach((w, i) => {
    const n = parseAmount(w)
    if (n !== null && n > amount) [at, amount] = [i, n]
  })
  if (at < 0) return null
  const rest = words.filter((_, i) => i !== at)
  if (/^(pesos?|php)$/i.test(rest[at] ?? "")) rest.splice(at, 1)
  return { amount, rest, plus: words[0].startsWith("+") || words[at].startsWith("+") }
}

/**
 * One receipt over several categories: "puregold 2000: food 1500, health 500". The parts always add up to the total: one
 * part may go without an amount and takes what's left, and anything the parts don't cover belongs to the place itself.
 */
function readParts(text: string, guess: Guess): Reading | null {
  const m = /^([^:]+):\s+(.+)$/.exec(text)
  if (!m) return null
  // A comma between digits belongs to a number.
  const pieces = m[2]
    .split(/\s*(?:;|&|,(?!\d)|\s(?:and|at)\s)\s*/i)
    .filter(Boolean)
    .map((label) => {
      const found = takeAmount(label.split(/\s+/))
      return found ? { note: noteOf(found.rest), amount: found.amount } : { note: label.trim(), amount: 0 }
    })
  const head = takeAmount(m[1].split(/\s+/))
  const place = head ? noteOf(head.rest) : m[1].trim()
  const blanks = pieces.filter((p) => !p.amount)
  if (pieces.some((p) => !p.note) || blanks.length === pieces.length || (pieces.length < 2 && !head)) return null

  const given = pieces.reduce((n, p) => n + p.amount, 0)
  const amount = head?.amount ?? given
  if (blanks.length > 1) return { kind: "hint", text: "Only one part can go without an amount" }
  if (blanks.length && !head) return { kind: "hint", text: `Add the total before the colon, like ${place} 2000:` }
  if (given > amount) return { kind: "hint", text: `The parts are ${formatPeso(given - amount)} more than ${formatPeso(amount)}` }
  if (blanks.length && given === amount) return { kind: "hint", text: `Nothing is left of ${formatPeso(amount)} for ${blanks[0].note}` }
  if (blanks.length) blanks[0].amount = amount - given

  const parts = new Map<ExpenseId, Part>()
  const put = (category: ExpenseId, value: number, label: string) => {
    const seen = parts.get(category)
    const note = [seen?.note, label].filter(Boolean).join(", ")
    parts.set(category, { category, amount: (seen?.amount ?? 0) + value, ...(note ? { note } : {}) })
  }
  const home = asExpense(guess(place, amount))
  for (const p of pieces) {
    const named = namedCategory(p.note)
    put(named ?? asExpense(guess(p.note, p.amount)), p.amount, named ? "" : p.note)
  }
  if (!blanks.length && given < amount) put(home, amount - given, "")
  // The entry's own category holds the rest: the place's own when it has a part, else the biggest one.
  const own = parts.has(home) ? home : [...parts.values()].reduce((a, b) => (b.amount > a.amount ? b : a)).category
  const others = [...parts.values()].filter((p) => p.category !== own)
  return { kind: "entry", date: null, draft: { amount, income: false, note: place, category: own, ...(others.length ? { parts: others } : {}) } }
}

/** Reads one typed line. `guess` picks an expense's category: the learned model in the app, the word list by default. */
export function readLine(text: string, { today, guess = keywordCategory, people = [] }: Context): Reading {
  const typed = text.trim().split(/\s+/).filter(Boolean)
  if (!typed.some(isAmount)) return { kind: "hint", text: missingAmountHint(text) }
  const { words, date } = takeDate(typed, today, isAmount)
  const line = words.join(" ")
  const entry = (draft: Draft): Reading => ({ kind: "entry", draft, date })

  const plain = wordsOf(line)
  if (plain.some((w) => BALANCE_WORDS.has(w)) && plain.every((w) => BALANCE_WORDS.has(w) || BALANCE_FILLER.has(w) || isAmount(w))) {
    return { kind: "balance", of: plain.some((w) => SAVE_WORDS.has(w)) ? "savings" : "cash", amount: takeAmount(words)!.amount }
  }

  const parts = readParts(line, guess)
  if (parts) return parts.kind === "entry" ? entry(parts.draft) : parts

  const split = takeSplit(line, people, parseAmount)
  const bill = split && takeAmount(split.rest.split(/\s+/))
  if (split && bill) {
    const shares = split.share(bill.amount)
    if (othersShare({ people: shares }) > bill.amount) return { kind: "hint", text: `Their share is more than ${formatPeso(bill.amount)}` }
    const note = noteOf(bill.rest)
    if (shares.length) return entry({ amount: bill.amount, income: false, note, category: asExpense(guess(note, bill.amount)), people: shares })
  }

  const found = takeAmount(words)!
  const { amount, plus } = found
  const note = noteOf(found.rest)
  const moved = found.rest.length ? readPeople(found, note, people) : null
  if (moved) return entry(moved)

  const lower = wordsOf(note)
  const moves = (w: string) => SAVE_WORDS.has(w) || WITHDRAW_WORDS.has(w)
  // "save more" is SaveMore, the supermarket.
  if (lower.some(moves) && !/\bsave\s+more\b/i.test(note)) {
    const label = note.split(/\s+/).filter((w) => {
      const word = wordsOf(w)[0] ?? ""
      return !moves(word) && !SAVING_FILLER.has(word)
    })
    return entry({ amount, income: lower.some((w) => WITHDRAW_WORDS.has(w)), note: label.join(" "), category: "savings" })
  }
  if (lower.some((w) => REFUND_WORDS.has(w))) {
    const about = lower.filter((w) => !REFUND_WORDS.has(w)).join(" ")
    return entry({ amount, income: true, note, category: about ? asExpense(guess(about, amount)) : "other" })
  }
  // The learned guess can say income too, for a note that was income last time.
  const category = plus || INCOME_WORDS.has(lower[0] ?? "") ? "income" : guess(note, amount)
  return entry({ amount, income: category === "income", note, category })
}

/** Several lines at once, as pasted from a chat or a note. Lines that aren't entries are left out and counted. */
export function readLines(text: string, context: Context) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const readings = lines.map((l) => readLine(l.replace(/^\s*[-•*]\s+/, ""), context)).filter((r) => r.kind === "entry")
  return { readings, skipped: lines.length - readings.length }
}
