// Reading a typed line: "jollibee 245" is ₱245 of Food. A plain line stays plain: the largest number is the amount, the
// other words are the note. A few exact patterns mean more (splits, people, savings, dates, a real balance), and a line
// that doesn't fully match one is read as an ordinary line. Pure, so `npm test` runs it under plain Node.
import { BUILT_IN, filedUnder, type Categories } from "./categories.ts"
import { othersShare, type Entry, type ExpenseId, type Part } from "./model.ts"
import { formatPeso } from "./format.ts"
import { readPeople, takeSplit, type Known } from "./people-line.ts"
import { readDate, takeDate } from "./when.ts"
import { KNOWN, canonical, fold, wordsOf } from "./words.ts"

export type Draft = Pick<Entry, "amount" | "income" | "note" | "category" | "own" | "parts" | "people">

export type Reading =
  | { kind: "entry"; draft: Draft; date: string | null } // date: only when the line names another day
  | { kind: "balance"; of: "cash" | "savings"; amount: number }
  | { kind: "hint"; text: string } // why it can't be saved yet, and what to type instead

/** Picks a category for a note, by its key. */
export type Guess = (note: string, amount: number) => string
export type Context = { today: string; guess?: Guess; people?: Known; categories?: Categories }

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

// Pay, wherever it's said: "december salary", "christmas bonus". The others only count as the first word.
const PAY_WORDS = new Set("salary sweldo sahod payroll bonus".split(" "))
const INCOME_WORDS = new Set("income allowance commission freelance".split(" "))
const RECEIVED = new Set("received natanggap nakatanggap".split(" "))
// Somebody else's pay: "sweldo ni yaya", "driver salary".
const PAID_TO = new Set("to kay ni kina yaya kasambahay katulong maid nanny helper driver".split(" "))
const REFUND_WORDS = new Set("refund refunded cashback".split(" "))
const SAVE_WORDS = new Set("save saved savings ipon".split(" "))
const WITHDRAW_WORDS = new Set("withdraw withdrew".split(" "))
// Joining words left out of a savings note: "2000 to savings" needs none, "ipon para sa laptop" is "laptop".
const SAVING_FILLER = new Set("to into in from for my the put move moved transfer transferred add added deposit deposited sa para ng nag mag ko".split(" "))
const BALANCE_WORDS = new Set("balance bal".split(" "))
const BALANCE_FILLER = new Set("cash hand on in of is now my ko savings saved total left remaining current available wallet pesos peso php na lang nalang".split(" "))
const ACCOUNTS = new Set("gcash maya paymaya bank bpi bdo metrobank unionbank landbank gotyme seabank card atm account".split(" "))
const ONE_BALANCE = "Tally keeps one balance for all your money. Add it up, like balance 12000"

/** The built-in guess: the category of the longest phrase Tally knows in the note, else Other. */
export function keywordCategory(note: string): ExpenseId {
  const words = wordsOf(note)
  for (const n of [3, 2, 1]) {
    for (let i = 0; i + n <= words.length; i++) {
      const found = KNOWN.get(canonical(words.slice(i, i + n).join(" ")))
      if (found) return found
    }
  }
  return "other"
}

/** A category said by name: "food", "bills", "transpo". */
function namedCategory(label: string, categories: Categories): string | null {
  const word = fold(label.trim())
  return categories.all.find((c) => c.key === word || fold(c.name) === word || (word.length >= 5 && fold(c.name).startsWith(word)))?.key ?? null
}

const noteOf = (words: string[]) =>
  words
    .join(" ")
    .replace(/^[+–—:=-]+\s+|^\+/, "")
    .replace(/\s+[–—:=-]+$|[,:;]+$/, "")
    .trim()

type Found = { amount: number; rest: string[]; plus: boolean }

/**
 * The largest amount among the words, the words without it, and whether the line has a plus. A number that is a name
 * doesn't count next to a real price: the year in "planner 2027 350", the store in "711 85", the distance in "fun run 5k 800".
 */
function takeAmount(words: string[], today: string): Found | null {
  const year = Number(today.slice(0, 4))
  const race = words.some((w) => /^(run|runs|running|marathon|race|jog|walk)$/i.test(w))
  const isName = (w: string, i: number) => (i === 0 && w === "711") || (race && /^\d{1,2}k$/i.test(w)) || (/^20\d\d$/.test(w) && Math.abs(Number(w) - year) <= 1)
  const amounts = words.map(parseAmount)
  const priced = amounts.some((n, i) => n !== null && n >= 2000 && !isName(words[i], i))
  let at = -1
  let amount = 0
  amounts.forEach((n, i) => {
    if (n !== null && n > amount && !(priced && isName(words[i], i))) [at, amount] = [i, n]
  })
  if (at < 0) return null
  // The currency may stand apart, on either side: "₱ 250", "250 pesos".
  const money = (i: number) => (i === at - 1 && /^(₱|php)$/i.test(words[i])) || (i === at + 1 && /^(pesos?|php)$/i.test(words[i]))
  // A leading plus is income, except on a phone number: "+639171234567 load 50".
  return { amount, rest: words.filter((_, i) => i !== at && !money(i)), plus: words[at].startsWith("+") || /^\+(?!\d)/.test(words[0]) }
}

/** A number typed in a way Tally can't read, bigger than the amount it did find: "coffee -120 dec 3" isn't ₱3. */
const misread = (words: string[], amount: number) => words.some((w) => /^(-₱?\d[\d,.]*|\d+,\d{1,2})$/.test(w) && Number(w.replace(/[^\d.]/g, "")) * 100 > amount)

/**
 * One receipt over several categories: "puregold 2000: food 1500, health 500". The parts always add up to the total: one
 * part may go without an amount and takes what's left, and anything the parts don't cover belongs to the place itself.
 */
function readParts(text: string, guess: Guess, today: string, categories: Categories): Reading | null {
  const m = /^([^:]+):\s+(.+)$/.exec(text)
  if (!m) return null
  // A comma between digits belongs to a number.
  const pieces = m[2]
    .split(/\s*(?:;|&|,(?!\d)|\s(?:and|at)\s)\s*/i)
    .filter(Boolean)
    .map((label) => {
      const found = takeAmount(label.split(/\s+/), today)
      return found ? { note: noteOf(found.rest), amount: found.amount } : { note: label.trim(), amount: 0 }
    })
  const head = takeAmount(m[1].split(/\s+/), today)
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

  const parts = new Map<string, Part>()
  const put = (key: string, value: number, label: string) => {
    const seen = parts.get(key)
    const note = [seen?.note, label].filter(Boolean).join(", ")
    parts.set(key, { ...filedUnder(key, categories), amount: (seen?.amount ?? 0) + value, ...(note ? { note } : {}) })
  }
  // Money that comes in isn't a part of a receipt.
  const spent = (key: string) => (key === "income" ? "other" : key)
  const home = spent(guess(place, amount))
  for (const p of pieces) {
    const named = namedCategory(p.note, categories)
    put(named ?? spent(guess(p.note, p.amount)), p.amount, named ? "" : p.note)
  }
  if (!blanks.length && given < amount) put(home, amount - given, "")
  // The entry's own category holds the rest: the place's own when it has a part, else the biggest one.
  const main = parts.has(home) ? home : [...parts].reduce((a, b) => (b[1].amount > a[1].amount ? b : a))[0]
  const others = [...parts].filter(([key]) => key !== main).map(([, part]) => part)
  return { kind: "entry", date: null, draft: { amount, income: false, note: place, ...filedUnder(main, categories), ...(others.length ? { parts: others } : {}) } }
}

/** "balance 12000", "cash on hand 5000", "savings balance 0": what you really have. Null when the line is about something else. */
function readBalance(words: string[]): Reading | null {
  const plain = wordsOf(words.join(" "))
  if (!plain.some((w) => BALANCE_WORDS.has(w)) && !/\b(on|in) hand\b/.test(plain.join(" "))) return null
  const value = words.map((w) => (/^₱?0+(\.0+)?$/.test(w) ? 0 : parseAmount(w))).find((n) => n !== null)
  const other = plain.filter((w) => !BALANCE_WORDS.has(w) && !BALANCE_FILLER.has(w) && !isAmount(w) && !/^0+$/.test(w))
  if (value === undefined || !other.every((w) => ACCOUNTS.has(w))) return null
  if (other.length) return { kind: "hint", text: ONE_BALANCE }
  return { kind: "balance", of: plain.some((w) => SAVE_WORDS.has(w)) ? "savings" : "cash", amount: value }
}

/** Whether a note says money came in for you. */
function isEarned(note: string, words: string[]) {
  if (RECEIVED.has(words[0])) return true
  if (words.some((w) => PAID_TO.has(w))) return false
  return words.some((w) => PAY_WORDS.has(w)) || /\b1[34]th month\b/.test(fold(note)) || (INCOME_WORDS.has(words[0]) && !words.includes("for"))
}

/** Reads one typed line. `guess` picks an expense's category: the learned model in the app, the word list by default. */
export function readLine(text: string, { today, guess = keywordCategory, people = [], categories = BUILT_IN }: Context): Reading {
  const spentOn = (note: string, amount: number) => filedUnder(guess(note, amount), categories)
  // Words are cut at 200 characters: a long run of dots makes the patterns below crawl, and this runs on every key.
  const typed = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.slice(0, 200))
  if (!typed.some(isAmount)) return readBalance(typed) ?? { kind: "hint", text: missingAmountHint(typed.join(" ")) }
  const { words, date } = takeDate(typed, today, isAmount)
  const line = words.join(" ")
  const entry = (draft: Draft): Reading => ({ kind: "entry", draft, date })

  const real = readBalance(words)
  if (real) return real

  const parts = readParts(line, guess, today, categories)
  if (parts) return parts.kind === "entry" ? entry(parts.draft) : parts

  const split = takeSplit(line, people, parseAmount)
  const bill = split && takeAmount(split.rest.split(/\s+/), today)
  if (split && bill) {
    const shares = split.share(bill.amount)
    if (othersShare({ people: shares }) > bill.amount) return { kind: "hint", text: `Their share is more than ${formatPeso(bill.amount)}` }
    const note = noteOf(bill.rest)
    return entry({ amount: bill.amount, income: false, note, ...spentOn(note, bill.amount), ...(shares.length ? { people: shares } : {}) })
  }

  const found = takeAmount(words, today)!
  const { amount } = found
  if (misread(words, amount)) return { kind: "hint", text: missingAmountHint(line) }
  const note = noteOf(found.rest)
  const plus = (found.plus ||= RECEIVED.has(wordsOf(note)[0]))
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
    return entry({ amount, income: true, note, ...(about ? spentOn(about, amount) : { category: "other" as const }) })
  }
  // The learned guess can say income too, for a note that was income last time.
  const income = plus || isEarned(note, lower) || guess(note, amount) === "income"
  return entry({ amount, income, note, ...(income ? { category: "income" as const } : spentOn(note, amount)) })
}

type EntryReading = Extract<Reading, { kind: "entry" }>

/** A number after one of these is a label, not a price: "shoes 1200, size 42". */
const LABELS = new Set("size room table gate seat unit floor no number batch part day level lot block for of owe owes split".split(" "))

/**
 * Several entries typed on one line: "lunch 150, coffee 90". Null unless every piece is words with a price, all on the
 * same side, so "gifts 500, 10 kids" and "fish and chips 200" stay one entry. A date at either end is for all of them.
 */
export function readMany(text: string, context: Context): EntryReading[] | null {
  if (text.includes(":")) return null
  const { words, date } = takeDate(text.trim().split(/\s+/), context.today, isAmount)
  for (const between of [/[,;]\s+|\s+(?:and|at)\s+/i, /[,;]\s+/]) {
    const pieces = words
      .join(" ")
      .split(between)
      .map((p) => p.split(" "))
    const priceLast = pieces.every((p) => p.length > 1 && isAmount(p[p.length - 1]) && !LABELS.has(fold(p[p.length - 2])))
    const priceFirst = pieces.every((p) => p.length > 1 && isAmount(p[0]) && !isAmount(p[p.length - 1]))
    if (pieces.length < 2 || (!priceLast && !priceFirst)) continue
    const readings = pieces.map((p) => readLine(p.join(" "), context))
    if (readings.every((r): r is EntryReading => r.kind === "entry" && !r.draft.people)) return readings.map((r) => ({ ...r, date }))
  }
  return null
}

const TOTAL = /^\s*(grand\s+|sub\s*-?)?total\b/i

/**
 * Several lines at once, as pasted from a chat or a note. A line that is only a date says the day of the ones after it.
 * Bullets and numbering come off. Totals, and lines that aren't entries, are left out and counted.
 */
export function readLines(text: string, context: Context) {
  const readings: EntryReading[] = []
  let day: string | null = null
  let skipped = 0
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const heading = readDate(line.replace(/[\s:–—-]+$/, ""), context.today)
    if (heading) {
      day = heading
      continue
    }
    const read = TOTAL.test(line) ? null : readLine(line.replace(/^\s*([-•*]|\d{1,2}[.)])\s+/, ""), context)
    if (read?.kind === "entry") readings.push({ ...read, date: read.date ?? day })
    else skipped++
  }
  return { readings, skipped }
}
