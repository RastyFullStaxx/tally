// Finding an entry again: "grab last month", "over 500", "medicine". The typed text is read into words, amounts, dates
// and categories, and all of them have to match. Everything slow is done once per notebook, in the index, so a keystroke
// only walks short lists.
import { between, bookOf } from "./book.ts"
import { BUILT_IN, keyOf, type Categories } from "./categories.ts"
import { dayInMonth, dayOf, daysBetween, isRealDay, monthName, monthOf, shiftDay, shiftMonth, shortDate, weekday } from "./dates.ts"
import { capitalize, count, formatPeso } from "./format.ts"
import { itemName } from "./items.ts"
import { fromSavings, isLoan, isRefund, isSaving, mine, paidOfMine, spending, type Entry, type SavingGoal } from "./model.ts"
import { parseAmount } from "./line/amounts.ts"
import { isShared, peopleOf } from "./people.ts"
import { readDate } from "./line/when.ts"
import { KNOWN, alsoCalled, canonical, fold, wordsOf } from "./words.ts"

/** One filter. Amounts are centavos and dates are days, both ends included. */
export type Token =
  | { kind: "category"; category: string }
  | { kind: "amount"; min: number; max: number; label: string }
  | { kind: "date"; from: string; to: string; label: string }
  | { kind: "person"; name: string }
  | { kind: "weekday"; days: readonly number[]; label: string }
  | { kind: "type"; type: "refund" | "shared" | "split" | "drawn" }

/**
 * An entry that was found, and what of it counts: your own share, or only the part of a split receipt that matched.
 * Below zero for a refund and for money taken out of savings, as in the Book. For a loan or a payback it's the amount
 * that moved. `part` names the category when a single part matched.
 */
export type Hit = { entry: Entry; amount: number; part: string | null }

/**
 * `corrected` is the text that was really searched, when a misspelt word had to be replaced. `ignored` are the words left
 * out of it, because nothing in the notebook has them and the rest was enough to go on. `paid` is what savings covered of
 * `spent`: bought all the same, and not out of any month's budget.
 */
export type Result = Totals & { hits: Hit[]; paid: number; corrected: string | null; ignored: string[]; order: Order | null }
/** What hits come to. `average` is for one purchase, so money back stays out of it. */
export type Totals = { spent: number; income: number; saved: number; average: number }
/** By amount, when that's what was asked: "biggest", "cheapest lunch". */
export type Order = "big" | "small"

/** Picking one adds `token` to the filters, when it has one, and leaves `text` in the box (nothing when it's missing). */
export type Suggestion = { id: string; label: string; detail?: string; token?: Token; text?: string }

// What a row is, one bit each.
const INCOME = 1 << 0
const SAVED = 1 << 1
const REFUND = 1 << 2
const SHARED = 1 << 3
const SPLIT = 1 << 4
const LENT = 1 << 5
const BORROWED = 1 << 6
const LOAN = 1 << 7
const DRAWN = 1 << 8

const TYPES = {
  drawn: { flag: DRAWN, label: "From savings" },
  refund: { flag: REFUND, label: "Money back" },
  shared: { flag: SHARED, label: "Shared" },
  split: { flag: SPLIT, label: "Split" },
} as const
/** The same said in a search. A bill split with friends is a split too, and lent and borrowed have no filter of their own. */
const TYPE_WORDS = new Map<string, { flags: number; type?: keyof typeof TYPES }>([
  ["refund", { flags: REFUND, type: "refund" }],
  ["refunds", { flags: REFUND, type: "refund" }],
  ["refunded", { flags: REFUND, type: "refund" }],
  ["shared", { flags: SHARED, type: "shared" }],
  ["split", { flags: SPLIT | SHARED, type: "split" }],
  ["lent", { flags: LENT }],
  ["borrowed", { flags: BORROWED }],
  ["owes", { flags: LENT | BORROWED }],
  ["owe", { flags: LENT | BORROWED }],
  ["owes me", { flags: LENT }],
  ["owe me", { flags: LENT }],
  ["i owe", { flags: BORROWED }],
  ...["from savings", "from my savings", "paid from savings", "used savings", "kuha sa ipon", "galing sa ipon"].map((said): [string, { flags: number; type: "drawn" }] => [
    said,
    { flags: DRAWN, type: "drawn" },
  ]),
])
/** What puts the list in another order than the newest first. */
const ORDER_WORDS = new Map<string, Order>([
  ...["biggest", "largest", "highest", "priciest", "most expensive", "pinakamahal", "pinakamalaki"].map((w): [string, Order] => [w, "big"]),
  ...["smallest", "lowest", "cheapest", "least expensive", "pinakamura", "pinakamaliit"].map((w): [string, Order] => [w, "small"]),
])
/** Days of the week as filters. "Linggo" is left out: it's a week as often. */
const WEEKDAYS = new Map<string, { days: readonly number[]; label: string }>([
  ...["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((d, i): [string, { days: number[]; label: string }] => [d, { days: [i], label: `${capitalize(d)}s` }]),
  ...["", "lunes", "martes", "miyerkules", "huwebes", "biyernes", "sabado"].flatMap((d, i): [string, { days: number[]; label: string }][] => (d ? [[d, { days: [i], label: capitalize(d) }]] : [])),
  ["weekend", { days: [0, 6], label: "Weekends" }],
  ["weekday", { days: [1, 2, 3, 4, 5], label: "Weekdays" }],
])

/** Words that only make it a question: "how much did I spend on grab", "magkano yung kape ngayong buwan". */
const FILLER = new Set("how much did i spend spent on in for the that my total magkano ilan ang yung ung iyong sa ng mga ko gastos nagastos nung noong every each tuwing expense expenses".split(" "))
/** Filler too beside a word that says more: "that shopee order", "binili sa lazada". */
const ASIDE = new Set("order orders bought buy binili bumili nabili".split(" "))

const PERIODS = ["today", "yesterday", "this week", "last week", "this month", "last month", "last 30 days"]
/** What a phrase starts with. Half typed at the end of the text, it isn't a word to look for yet. */
const OPENINGS = [
  ...PERIODS,
  ...ORDER_WORDS.keys(),
  ...TYPE_WORDS.keys(),
  "before",
  "since",
  "after",
  "until",
  "between",
  "over",
  "above",
  "under",
  "below",
  "more than",
  "less than",
  ...["linggo", "buwan", "taon"].flatMap((t) => [`ngayong ${t}`, `nakaraang ${t}`]),
]
/** "Ngayong taon" is this year, and "nakaraang buwan" and "noong isang buwan" are last month. */
const TAGALOG: [RegExp, string][] = [
  [/^(?:ngayong|itong) /, "this "],
  [/^(?:nakaraang|n(?:oo|u)ng (?:nakaraang|isang)) /, "last "],
  [/ linggo$/, " week"],
  [/ buwan$/, " month"],
  [/ taon$/, " year"],
]

/** The words of a text, with each emoji as a word of its own. */
const terms = (text: string) => [...wordsOf(text), ...(text.match(/\p{Extended_Pictographic}/gu) ?? [])]

// ---- Reading what was typed

type Period = { from: string; to: string; label: string }

const wholeMonth = (month: string): Period => ({ from: `${month}-01`, to: dayInMonth(month, 31), label: `${monthName(month)} ${month.slice(0, 4)}` })
const wholeYear = (year: number): Period => ({ from: `${year}-01-01`, to: `${year}-12-31`, label: `${year}` })
/** "3 Oct", with the year when it isn't this one. */
const dayText = (date: string, today: string) => (date.slice(0, 4) === today.slice(0, 4) ? shortDate(date) : `${shortDate(date)} ${date.slice(0, 4)}`)
const oneDay = (date: string, today: string): Period => ({ from: date, to: date, label: date === today ? "Today" : date === shiftDay(today, -1) ? "Yesterday" : dayText(date, today) })

/** "last week", "october", "oct 2026", "oct 3", "2026", "last 30 days", "kahapon". A month or a day is the latest one that isn't ahead. */
function readPeriod(phrase: string, today: string): Period | null {
  const text = TAGALOG.reduce((t, [said, means]) => t.replace(said, means), phrase)
  if (isRealDay(text)) return oneDay(text, today)
  const thisYear = Number(today.slice(0, 4))
  const near = /^(this|last) (week|month|year)$/.exec(text)
  if (near) {
    const back = near[1] === "last" ? 1 : 0
    const label = capitalize(text)
    if (near[2] === "month") return { ...wholeMonth(shiftMonth(monthOf(today), -back)), label }
    if (near[2] === "year") return { ...wholeYear(thisYear - back), label }
    const sunday = shiftDay(today, -weekday(today) - 7 * back)
    return { from: sunday, to: shiftDay(sunday, 6), label }
  }
  const past = /^(?:last|past) ([1-9]\d{0,2}) (day|week|month)s?$/.exec(text)
  if (past) {
    const n = Number(past[1])
    const before = past[2] === "month" ? dayInMonth(shiftMonth(monthOf(today), -n), dayOf(today)) : shiftDay(today, past[2] === "week" ? -7 * n : -n)
    return { from: shiftDay(before, 1), to: today, label: capitalize(text) }
  }
  // Only a year the notebook could be about: 2000 is far more often an amount.
  if (/^20\d\d$/.test(text)) return Number(text) >= thisYear - 10 && Number(text) <= thisYear + 1 ? wholeYear(Number(text)) : null
  // With a year, a month or a day is read as if it were that year's last day.
  const dated = /^(?:(.+) (20\d\d)|(20\d\d) (.+))$/.exec(text)
  const [said, year] = dated ? [dated[1] ?? dated[4], dated[2] ?? dated[3]] : [text, ""]
  const asOf = year ? `${year}-12-31` : today
  if (/^[a-z]+$/.test(said)) {
    const first = readDate(`${said} 1`, asOf)
    if (first) return wholeMonth(monthOf(first))
  }
  if (year && !/^(?=.*\d)\S+(?: \S+)?$/.test(said)) return null
  const day = readDate(said, asOf)
  return day?.startsWith(year) ? oneDay(day, today) : null
}

/** "before december", "since dec 10", "after dec 20", "dec 20 onwards": a period with one end open. */
const OPEN = /^(before|bago|until|up to|hanggang|since|mula|simula|after) (.+)$/
const [EARLIEST, LATEST] = ["1970-01-01", "2999-12-31"]
function openPeriod(phrase: string, today: string): Period | null {
  const [, way, said] = OPEN.exec(phrase.replace(/^(?:from )?(.+) (?:onwards?|pataas)$/, "since $1")) ?? []
  const p = said ? readPeriod(said, today) : null
  if (!p) return null
  if (/^(?:before|bago)$/.test(way)) return { from: EARLIEST, to: shiftDay(p.from, -1), label: `Before ${dayText(p.from, today)}` }
  if (/^(?:until|up to|hanggang)$/.test(way)) return { from: EARLIEST, to: p.to, label: `Until ${dayText(p.to, today)}` }
  return way === "after" ? { from: shiftDay(p.to, 1), to: LATEST, label: `After ${dayText(p.to, today)}` } : { from: p.from, to: LATEST, label: `Since ${dayText(p.from, today)}` }
}
/** "between 100 and 200", as a range is written. */
const between2 = (phrase: string) => phrase.replace(/^between (.+) and (.+)$/, "$1 to $2")

const RANGE = /^(.+?)(?: (?:to|-|hanggang) |(?<=\w)-(?=\w))(.+)$/

/** A period, or two with everything between them: "oct 3 to oct 10", "oct 3-10", "october to december". */
function readDates(phrase: string, today: string): Period | null {
  const open = openPeriod(phrase, today)
  if (open) return open
  const text = between2(phrase.replace(/^from /, ""))
  const range = isRealDay(text) ? null : RANGE.exec(text)
  if (!range) return readPeriod(text, today)
  // The month may be said once: "oct 3 to 10", "3 to 10 oct".
  const borrow = (side: string, other: string) => (/^\d{1,2}$/.test(side) ? other.replace(/\d{1,2}/, side) : side)
  const first = readPeriod(borrow(range[1], range[2]), today)
  const last = first && readPeriod(borrow(range[2], range[1]), today)
  if (!last) return null
  let { from } = first
  let { to } = last
  if (from > to) {
    // "dec 20 to jan 5" starts the year before. "oct 10 to oct 3" is only the wrong way round. The shorter one is meant.
    const yearBefore = `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`
    if (yearBefore <= to && daysBetween(yearBefore, to) < daysBetween(last.from, first.to)) from = yearBefore
    else [from, to] = [last.from, first.to]
  }
  return { from, to, label: `${dayText(from, today)} to ${dayText(to, today)}` }
}

type AmountToken = Extract<Token, { kind: "amount" }>
const amountToken = (min: number, max: number, label: string): AmountToken => ({ kind: "amount", min, max, label })
const exactly = (n: number) => amountToken(n, n, `Exactly ${formatPeso(n)}`)
const over = (n: number) => amountToken(n + 1, Number.MAX_SAFE_INTEGER, `Over ${formatPeso(n)}`)
const under = (n: number) => amountToken(1, n - 1, `Under ${formatPeso(n)}`)

/** "245", "over 500", "<200", "500-1000", "500 to 1000". */
function readAmount(phrase: string): AmountToken | null {
  const text = between2(phrase.replace(/ (?:pesos?|php)$/, ""))
  const edge = /^(over |above |more than |>|under |below |less than |<)(=?)(.+)$/.exec(text)
  if (edge) {
    const n = parseAmount(edge[3])
    if (n === null) return null
    const up = /^[oam>]/.test(edge[1])
    if (edge[2]) return up ? amountToken(n, Number.MAX_SAFE_INTEGER, `${formatPeso(n)} or more`) : amountToken(1, n, `${formatPeso(n)} or less`)
    return up ? over(n) : under(n)
  }
  const [a, b = a] = (RANGE.exec(text)?.slice(1) ?? [text]).map(parseAmount)
  if (a === null || b === null) return null
  return a === b ? exactly(a) : amountToken(Math.min(a, b), Math.max(a, b), `${formatPeso(Math.min(a, b))} to ${formatPeso(Math.max(a, b))}`)
}

/**
 * One thing the text asks for. With only a `word`, the notes must have it. With only a `token`, it's a filter. With both,
 * `either` says that both kinds of match count, and without it the word wins if the notebook uses it (see `isWord`).
 */
type Clause = { at: number; end: number; word?: string; token?: Token; flags?: number; either?: boolean; unfinished?: boolean; order?: Order }
type Found = Omit<Clause, "at" | "end">

function readPhrase(phrase: string, today: string, names: Names): Found | null {
  const word = phrase.includes(" ") ? undefined : phrase.replace(/^[^\p{L}\p{N}]+/u, "")
  const dates = readDates(phrase, today)
  if (dates) return { token: { kind: "date", ...dates }, word }
  const order = ORDER_WORDS.get(phrase)
  if (order) return { order, word }
  const amount = readAmount(phrase)
  if (amount) return { token: amount, word, either: !!word && amount.min === amount.max }
  const said = TYPE_WORDS.get(phrase)
  if (!word) {
    const whole = names.find((n) => n.name === phrase)
    if (whole) return { token: { kind: "category", category: whole.key } }
    return said ? { token: said.type && { kind: "type", type: said.type }, flags: said.flags } : null
  }
  const day = WEEKDAYS.get(word) ?? WEEKDAYS.get(word.replace(/s$/, ""))
  if (day) return { token: { kind: "weekday", ...day }, word, either: true }
  const category = /^saved?$/.test(word) ? "savings" : named(names, word)
  if (category) return { token: { kind: "category", category }, word, either: true }
  return said ? { token: said.type && { kind: "type", type: said.type }, flags: said.flags, word, either: true } : null
}

/** The categories a search can name, by folded name: yours first, so your own Coffee wins. */
type Names = readonly { key: string; name: string }[]
const NONE = 255
const namesOf = (categories: Categories): Names => [...categories.all, categories.get("income"), categories.get("savings")].map((c) => ({ key: c.key, name: fold(c.name) }))
const BUILT_IN_KEYS: ReadonlySet<string> = new Set(namesOf(BUILT_IN).map((n) => n.key))
/** The category a word names, whole or by at least its first four letters. */
const named = (names: Names, word: string) => names.find((n) => n.name === word || (word.length >= 4 && n.name.startsWith(word)))?.key

/** The typed words. A sign stays with its number: "> 500". */
const split = (text: string) =>
  text
    .replace(/([<>]=?)\s+/g, "$1")
    .split(/\s+/)
    .filter(Boolean)

/** Typed words as they're compared: folded, without the punctuation around them. A dash alone stays, for ranges. */
const plainWords = (typed: string[]) =>
  typed.map((w) => {
    const word = fold(w).replace(/[–—]/g, "-")
    return word === "-" ? word : word.replace(/^[^\p{L}\p{N}<>₱]+|[^\p{L}\p{N}]+$/gu, "")
  })

/** The most words a phrase can have: "from oct 3 2026 to oct 10 2026". */
const LONGEST = 8

/** Reads the text from the left, the longest phrase first. */
function read(text: string, today: string, names: Names): { typed: string[]; clauses: Clause[] } {
  const typed = split(text)
  const plain = plainWords(typed)
  const clauses: Clause[] = []
  for (let i = 0; i < plain.length;) {
    let next = Math.min(plain.length, i + LONGEST)
    let found: Found | null = null
    for (; next > i; next--) {
      const phrase = plain.slice(i, next).join(" ")
      found = readPhrase(phrase, today, names)
      // "grab last m": nothing to look for until the phrase is finished.
      if (!found && next === plain.length && phrase.length >= 4 && OPENINGS.some((o) => o.startsWith(phrase))) found = { word: phrase, unfinished: true }
      if (found) break
    }
    const end = Math.max(next, i + 1)
    if (found) clauses.push({ at: i, end, ...found })
    else for (const word of terms(typed[i])) clauses.push({ at: i, end, word })
    i = end
  }
  const asked = clauses.filter((c) => c.token || c.flags || c.order || !FILLER.has(c.word!))
  return { typed, clauses: asked.length ? asked : clauses }
}

/** "may" is also a Tagalog word. */
const isMay = (c: Clause) => c.word === "may"

/**
 * What a text says before looking at the notebook: the filters in it, and the words left to look for. For the tests, which
 * hold how a text is read. `search` also checks the notebook, so there a category's name or a bare number matches notes that
 * have it as well.
 */
export function readQuery(text: string, today: string, categories: Categories = BUILT_IN): { tokens: Token[]; words: string[] } {
  const { clauses } = read(text, today, namesOf(categories))
  return { tokens: clauses.flatMap((c) => (c.token && !isMay(c) ? [c.token] : [])), words: clauses.flatMap((c) => (c.word && !c.order && (!c.token || isMay(c)) ? [c.word] : [])) }
}

type DateToken = Extract<Token, { kind: "date" }>
/** What a text says about when, and the text without it: "food december 2026" is food, in December. */
export function datesIn(text: string, today: string, categories: Categories = BUILT_IN): { dates: DateToken[]; rest: string } {
  const { typed, clauses } = read(text, today, namesOf(categories))
  const dated = clauses.filter((c): c is Clause & { token: DateToken } => c.token?.kind === "date" && !isMay(c))
  return { dates: dated.map((c) => c.token), rest: typed.filter((_, i) => !dated.some((c) => i >= c.at && i < c.end)).join(" ") }
}
/** The month a filter is for, when it's a whole one. */
export const monthIn = ({ from, to }: DateToken): string | null => (from.endsWith("-01") && to === dayInMonth(monthOf(from), 31) ? monthOf(from) : null)
export const monthToken = (month: string): DateToken => ({ kind: "date", ...wholeMonth(month) })

// ---- The index

/**
 * Words that open the name of something in another category: the "electric" of "electric fan", the "milk" of "milk tea".
 * The last word names the thing, so "bottled water" still is water. So are groceries by their first: "water refill", "coffee beans".
 */
const OPENERS: ReadonlyMap<string, RegExp> = (() => {
  const all = new Map<string, string[]>()
  for (const [phrase, category] of KNOWN) {
    for (const word of phrase.split(" ").slice(0, -1)) {
      const own = KNOWN.get(canonical(word))
      if (own && own !== category && category !== "groceries") all.set(word, [...(all.get(word) ?? []), phrase])
    }
  }
  return new Map([...all].map(([word, phrases]) => [word, new RegExp(` (?:${phrases.join("|")})(?:e?s)?(?= )`, "g")]))
})()

/** Whether a word of a note is only there as part of another thing's name. */
function opensAnother(words: readonly string[], word: string): boolean {
  const names = OPENERS.get(word)
  return !!names && !` ${words.join(" ")} `.replace(names, "").includes(` ${word} `)
}

type Vocabulary = { word: string; rows: number[] }[]

/**
 * One row for each thing that can be found, newest first. A split receipt has a row for the whole of it and then one for
 * each part, so a part is found by its own words, category and amount. What a keystroke reads for every row is in flat
 * arrays: opening 40,000 entries to look inside takes longer than all the rest of a search.
 */
type Index = {
  rows: Hit[]
  flags: Uint16Array
  category: Uint8Array // where in `labels` each row's category is, NONE for a row without one
  labels: Names
  own: Float64Array // the amount of each hit
  moved: Float64Array // all the money that moved, or a part's own amount
  words: Map<string, number[]> // the rows each word is on, in order
  inNames: Map<string, Set<number>> // the rows where a word only opens another thing's name: "electric" in "electric fan"
  vocabulary: Vocabulary
  people: Map<string, { name: string; rows: number[] }> // by folded name
  names: Set<string> // the words in people's names
  used: Map<string, number> // entries in each category
  items: [item: string, times: number][] // what entries are about (see items.ts), most used first
}

function build(entries: readonly Entry[], categories: Categories, goals: readonly SavingGoal[]): Index {
  const goalNames = new Map(goals.map((g) => [g.id, g.name]))
  const labels = namesOf(categories)
  const placeOf = new Map(labels.map((n, i) => [n.key, i]))
  const newest = [...entries].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt))
  const everyone = peopleOf(entries)
  // Lending and being paid back look the same on their own. What was owed before tells them apart.
  const lending = new Map<Entry, number>()
  for (const person of everyone) {
    let owed = person.balance
    for (const { entry, amount } of person.lines) {
      owed -= amount
      if (isLoan(entry) && owed * amount >= 0) lending.set(entry, amount > 0 ? LENT : BORROWED)
    }
  }

  const rows: Hit[] = []
  const flags: number[] = []
  const places: number[] = []
  const words = new Map<string, number[]>()
  const inNames: Index["inNames"] = new Map()
  const people: Index["people"] = new Map(everyone.map((p) => [p.key, { name: p.name, rows: [] }]))
  const used: Index["used"] = new Map()
  const seen = new Map<string, string[]>() // notes repeat
  const termsOf = (note: string) => {
    let list = seen.get(note)
    if (!list) seen.set(note, (list = terms(note)))
    return list
  }
  const add = (hit: Hit, flag: number, key: string | null, texts: string[]) => {
    const row = rows.push(hit) - 1
    flags.push(flag)
    places.push(key === null ? NONE : (placeOf.get(key) ?? placeOf.get("other")!))
    for (const text of texts) {
      const said = termsOf(text)
      for (const word of said) {
        const list = words.get(word)
        if (!list) words.set(word, [row])
        else if (list[list.length - 1] !== row) list.push(row)
        if (opensAnother(said, word)) inNames.set(word, (inNames.get(word) ?? new Set()).add(row))
      }
    }
    for (const share of hit.entry.people ?? []) people.get(fold(share.name.trim()))!.rows.push(row)
  }

  for (const entry of newest) {
    const loan = isLoan(entry)
    const people = (entry.people ?? []).map((p) => p.name)
    const pieces = entry.parts?.length ? spending(entry) : []
    const kind =
      (loan ? LOAN : entry.category === "income" ? INCOME : entry.category === "savings" ? SAVED : 0) |
      (isRefund(entry) ? REFUND : 0) |
      (isShared(entry) && !entry.income ? SHARED : 0) |
      (pieces.length ? SPLIT : 0) |
      (fromSavings(entry) > 0 || (isSaving(entry) && entry.income) ? DRAWN : 0) |
      (lending.get(entry) ?? 0)
    const amount = loan ? entry.amount : entry.income && entry.category !== "income" ? -mine(entry) : mine(entry)
    const whole: Hit = { entry, amount, part: null }
    // What a goal paid for is found by the goal: "baguio trip" finds the bus too.
    const goal = entry.goal ? (goalNames.get(entry.goal) ?? "") : ""
    // Money that only passed through isn't in any category.
    const keys = loan ? [] : pieces.length ? pieces.map(keyOf) : [keyOf(entry)]
    for (const c of new Set(keys)) used.set(c, (used.get(c) ?? 0) + 1)
    if (!pieces.length) {
      add(whole, kind, loan ? null : keys[0], [entry.note, goal, ...people, ...keys.map((c) => categories.get(c).name)])
      continue
    }
    // The whole receipt has the words of every part but no category: "health over 1000" is about the health part.
    add(whole, kind, null, [entry.note, goal, ...people, ...pieces.map((p) => p.note ?? "")])
    for (const p of pieces) add({ entry, amount: p.amount, part: keyOf(p) }, kind, keyOf(p), [entry.note, goal, ...people, p.note ?? "", categories.get(keyOf(p)).name])
  }

  const book = bookOf(entries)
  return {
    rows,
    flags: Uint16Array.from(flags),
    category: Uint8Array.from(places),
    labels,
    own: Float64Array.from(rows, (hit) => hit.amount),
    moved: Float64Array.from(rows, (hit) => (hit.part ? hit.amount : hit.entry.amount)),
    words,
    inNames,
    vocabulary: Array.from(words, ([word, list]) => ({ word, rows: list })),
    people,
    names: new Set(everyone.flatMap((p) => terms(p.name))),
    used,
    items: tally([book.spends, book.incomes, book.savings]),
  }
}

/** How often each item comes up, most first. Parts of one receipt are one time, and a category's own name isn't an item. */
function tally(lists: { id: string; item: string }[][]): Index["items"] {
  const times = new Map<string, number>()
  for (const list of lists) {
    list.forEach(({ id, item }, i) => {
      if (id !== list[i - 1]?.id && !BUILT_IN_KEYS.has(item)) times.set(item, (times.get(item) ?? 0) + 1)
    })
  }
  return [...times].sort((a, b) => b[1] - a[1])
}

const NO_GOALS: readonly SavingGoal[] = []
const indexes = new WeakMap<readonly Entry[], { categories: Categories; goals: readonly SavingGoal[]; index: Index }>()
function indexOf(entries: readonly Entry[], categories: Categories, goals: readonly SavingGoal[]): Index {
  let found = indexes.get(entries)
  if (found?.categories !== categories || found.goals !== goals) indexes.set(entries, (found = { categories, goals, index: build(entries, categories, goals) }))
  return found.index
}

// ---- Matching

/** How well each row matches: 0 not at all, 1 a whole word or a filter, 2 the start of a word, 3 somewhere inside one. */
type Ranks = Uint8Array

const marks = (index: Index, rows: readonly number[] = []): Ranks => {
  const found = new Uint8Array(index.rows.length)
  for (const row of rows) found[row] = 1
  return found
}

function lookUp(index: Index, word: string): Ranks | null {
  let found: Ranks | null = null
  for (const known of index.vocabulary) {
    const at = known.word.indexOf(word)
    if (at < 0) continue
    found ??= new Uint8Array(index.rows.length)
    const rank = at ? 3 : known.word.length === word.length ? 1 : 2
    for (const row of known.rows) if (!found[row] || found[row] > rank) found[row] = rank
  }
  return found
}

/**
 * Adds the rows that have another name for the word: "kape" finds coffee, and "mcdo" finds McDonald's. "Kuryente" doesn't
 * find an electric fan.
 */
function withOtherNames(index: Index, word: string, own: Ranks | null): Ranks | null {
  let found = own
  for (const name of alsoCalled(word)) {
    const rows = name === word ? undefined : index.words.get(name)
    if (!rows) continue
    found ??= new Uint8Array(index.rows.length)
    const other = index.inNames.get(name)
    for (const row of rows) if (!other?.has(row)) found[row] = 1
  }
  return found
}

/**
 * The fewest edits that turn `typed` into the start of `known`, and into all of it. An edit adds, drops or changes a
 * letter, or swaps two neighbours. Null past `most`. The three rows of `table` are written over each time, because this
 * runs for every word of the notebook.
 */
function edits(typed: string, known: string, most: number, table: Uint16Array[]): [start: number, whole: number] | null {
  const width = Math.min(known.length, typed.length + most)
  for (let j = 0; j <= width; j++) table[0][j] = j
  for (let i = 1; i <= typed.length; i++) {
    const row = table[i % 3]
    const last = table[(i + 2) % 3]
    const before = table[(i + 1) % 3]
    let least = (row[0] = i)
    for (let j = 1; j <= width; j++) {
      let n = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (typed[i - 1] === known[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && typed[i - 1] === known[j - 2] && typed[i - 2] === known[j - 1]) n = Math.min(n, before[j - 2] + 1)
      row[j] = n
      if (n < least) least = n
    }
    if (least > most) return null
  }
  const ends = table[typed.length % 3].subarray(0, width + 1)
  return [Math.min(...ends), known.length > width ? most + 1 : ends[width]]
}

/** The word of the notebook a misspelt one was most likely meant to be. Short words and ones with digits aren't guessed at. */
function closest(index: Index, word: string): string | null {
  const most = word.length < 4 || /\d/.test(word) ? 0 : word.length < 8 ? 1 : 2
  if (!most) return null
  const table = [0, 1, 2].map(() => new Uint16Array(word.length + most + 1))
  let best: { word: string; score: [number, number, number] } | null = null
  for (const known of index.vocabulary) {
    if (known.word.length < word.length - most) continue
    const found = edits(word, known.word, most, table)
    if (!found) continue
    const score: [number, number, number] = [...found, -known.rows.length]
    const by = best ? score.findIndex((n, i) => n !== best!.score[i]) : 0
    if (!best || (by >= 0 && score[by] < best.score[by])) best = { word: known.word, score }
  }
  return best?.word ?? null
}

/** Periods that overlap narrow each other ("2026" and "oct"). Ones apart both count ("october november"). */
function joinDates(dates: Period[]): Period[] {
  const out: Period[] = []
  for (const d of dates) {
    const at = out.findIndex((o) => o.from <= d.to && d.from <= o.to)
    if (at < 0) out.push(d)
    else out[at] = { ...d, from: d.from > out[at].from ? d.from : out[at].from, to: d.to < out[at].to ? d.to : out[at].to }
  }
  return out
}

/** The first row on or before a day: rows are newest first. */
function firstUpTo(rows: readonly Hit[], day: string): number {
  let lo = 0
  let hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid].entry.date > day) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Whether a word that could be a date or a range is really a word here: "may" or "7-11" in a note, a friend called Jun. */
const isWord = (index: Index, word: string) => (word === "may" || /[-/]/.test(word) ? index.words.has(word) : index.names.has(word))

/**
 * How well each row matches everything that was asked, from `lo` up to `hi`. Amounts are apart, because a receipt can fit
 * one as a whole.
 */
type Ask = { about: Ranks; amounts: Ranks; lo: number; hi: number; corrected: string | null; ignored: string[]; order: Order | null }

/** Null when nothing was asked, or when nothing in the notebook has any of it. */
function ask(index: Index, text: string, tokens: readonly Token[], today: string): Ask | null {
  const { typed, clauses: all } = read(text, today, index.labels)
  if (!all.length && !tokens.length) return null
  const { rows, flags, own, moved, category, labels } = index
  // A note can have the word too: "cheapest" is an order until something is called that.
  const orders = all.filter((c) => c.order && !(c.word && index.words.has(c.word)))
  const order = orders.at(-1)?.order ?? null
  const clauses = all.filter((c) => !orders.includes(c))
  const isFilter = ({ token, either, word }: Clause) => !!token && !either && !(word && isWord(index, word))
  const filters = [...tokens, ...clauses.filter(isFilter).map((c) => c.token!)]

  // Dates first: nothing outside them is looked at again.
  const periods = joinDates(filters.filter((t) => t.kind === "date"))
  const lo = periods.length ? Math.min(...periods.map((d) => firstUpTo(rows, d.to))) : 0
  const hi = periods.length ? Math.max(...periods.map((d) => firstUpTo(rows, shiftDay(d.from, -1)))) : rows.length

  /** The rows that pass, added to the ones `found` already. */
  const test = (passes: (row: number) => boolean, found: Ranks | null = null): Ranks => {
    const ranks = found ?? new Uint8Array(rows.length)
    for (let row = lo; row < hi; row++) if (passes(row)) ranks[row] = 1
    return ranks
  }
  const fits = ({ min, max }: AmountToken, found?: Ranks | null) =>
    test((row) => {
      const yours = Math.abs(own[row])
      return (yours >= min && yours <= max) || (moved[row] >= min && moved[row] <= max)
    }, found)

  // Rows of one day stand together, so each day is only looked up once.
  const onDays = (days: readonly number[], found: Ranks | null = null) => {
    let [date, is] = ["", false]
    return test((row) => {
      const day = rows[row].entry.date
      if (day !== date) [date, is] = [day, days.includes(weekday(day))]
      return is
    }, found)
  }

  const about: Ranks[] = []
  const amounts: Ranks[] = []
  const wanted = new Set<string>() // categories
  if (periods.length > 1) about.push(test((row) => periods.some((d) => rows[row].entry.date >= d.from && rows[row].entry.date <= d.to)))
  for (const token of filters) {
    if (token.kind === "category") wanted.add(token.category)
    else if (token.kind === "amount") amounts.push(fits(token))
    else if (token.kind === "weekday") about.push(onDays(token.days))
    else if (token.kind === "type") about.push(test((row) => (flags[row] & TYPES[token.type].flag) > 0))
    else if (token.kind === "person") about.push(marks(index, index.people.get(fold(token.name.trim()))?.rows))
  }

  const picked = new Set(wanted)
  const withName: number[][] = [] // rows with a category's name in the note
  let corrected: string | null = null
  const ignored: string[] = []
  let known = filters.length
  for (const clause of clauses) {
    if (isFilter(clause)) continue
    const { at, word = "", token, flags: kinds, either, unfinished } = clause
    if (token?.kind === "category") {
      // Already a filter: "food" typed next to Food adds nothing.
      if (picked.has(token.category)) continue
      wanted.add(token.category)
      withName.push(index.words.get(word) ?? [])
    } else if (ASIDE.has(word) && clauses.some((c) => !isFilter(c) && !ASIDE.has(c.word!))) continue
    else if (token?.kind === "weekday") about.push(onDays(token.days, marks(index, index.words.get(word))))
    else if (kinds) about.push(test((row) => (flags[row] & kinds) > 0, marks(index, index.words.get(word))))
    else {
      const own = lookUp(index, word)
      const found = withOtherNames(index, word, own)
      if (either && token?.kind === "amount") amounts.push(fits(token, found))
      else if (own) about.push(found!)
      else {
        if (unfinished && clauses.length + tokens.length > 1) continue
        const meant = unfinished ? null : closest(index, word)
        if (meant && (!found || alsoCalled(word).includes(meant))) {
          about.push(withOtherNames(index, meant, lookUp(index, meant))!)
          typed[at] = meant
          corrected = typed.join(" ")
        } else if (found) about.push(found)
        else {
          // One word nobody wrote shouldn't hide what the others find. A number is too exact to leave out.
          if (/\d/.test(word)) return null
          ignored.push(typed[at])
          continue
        }
      }
    }
    known++
  }
  // "Biggest december" is about what was bought. Pay and savings are only in it when they're asked for.
  if (order && !about.length && !wanted.size) about.push(test((row) => !(flags[row] & (LOAN | INCOME | SAVED))))
  else if (!known) return null
  // Several categories are a choice between them. Everything else has to hold.
  if (wanted.size) {
    const fitting = Uint8Array.from({ length: NONE + 1 }, (_, i) => Number(i < labels.length && wanted.has(labels[i].key)))
    about.push(test((row) => fitting[category[row]] > 0, marks(index, withName.flat())))
  }

  /** The weakest of each row's ranks, or 0 when one of them is missing. */
  const weakest = (list: Ranks[]): Ranks => {
    const out = new Uint8Array(rows.length).fill(1, lo, hi)
    for (const ranks of list) for (let row = lo; row < hi; row++) out[row] = out[row] && ranks[row] && Math.max(out[row], ranks[row])
    return out
  }
  return { about: weakest(about), amounts: weakest(amounts), lo, hi, corrected, ignored, order }
}

const rankOf = ({ about, amounts }: Ask, row: number) => about[row] && amounts[row] && Math.max(about[row], amounts[row])

/**
 * How a split receipt was found: as a whole when what was asked is about all of it, else only by the parts that match.
 * `row` is the receipt's own row, and `parts` are the ones after it.
 */
function foundReceipt({ rows }: Index, asked: Ask, row: number, parts: number[]): { hit: Hit; rank: number } | null {
  const near = parts.filter((r) => asked.about[r])
  const amount = near.length === parts.length && asked.amounts[row]
  if (amount) return { hit: rows[row], rank: Math.max(amount, asked.about[near[0]]) }
  const matched = near.filter((r) => rankOf(asked, r))
  if (matched.length) {
    const { entry, part } = rows[matched[0]]
    const one = matched.every((r) => rows[r].part === part)
    return { hit: { entry, amount: matched.reduce((n, r) => n + rows[r].amount, 0), part: one ? part : null }, rank: Math.min(...matched.map((r) => rankOf(asked, r))) }
  }
  const rank = rankOf(asked, row)
  return rank ? { hit: rows[row], rank } : null
}

/** What a hit is counted in. Loans and paybacks are in nothing: that money only passed through. */
const sideOf = ({ entry }: Hit) => (isLoan(entry) ? null : isSaving(entry) ? "saved" : entry.category === "income" ? "income" : "spent")

export function totalsOf(hits: readonly Hit[]): Totals {
  const sums = { spent: 0, income: 0, saved: 0 }
  let [bought, purchases] = [0, 0]
  for (const hit of hits) {
    const side = sideOf(hit)
    if (side) sums[side] += hit.amount
    if (side === "spent" && hit.amount > 0) {
      bought += hit.amount
      purchases++
    }
  }
  return { ...sums, average: purchases ? Math.round(bought / purchases) : 0 }
}

/**
 * What the hits come to month by month, from the first one with any to the last. It's what was spent on them. Only when
 * there's no spending among them is it what came in, or what was put aside.
 */
export function byMonth(hits: readonly Hit[]): { of: "spent" | "income" | "saved"; months: { month: string; amount: number }[] } {
  const sums = { spent: new Map<string, number>(), income: new Map<string, number>(), saved: new Map<string, number>() }
  for (const hit of hits) {
    const side = sideOf(hit)
    if (!side) continue
    const month = monthOf(hit.entry.date)
    sums[side].set(month, (sums[side].get(month) ?? 0) + hit.amount)
  }
  const of = sums.spent.size ? "spent" : sums.income.size ? "income" : "saved"
  const known = [...sums[of].keys()].sort()
  const months: { month: string; amount: number }[] = []
  for (let month = known[0]; month && month <= known.at(-1)!; month = shiftMonth(month, 1)) months.push({ month, amount: sums[of].get(month) ?? 0 })
  return { of, months }
}

/** Hits by amount, the newest first among equals. */
export function inOrder(hits: readonly Hit[], order: Order): Hit[] {
  const size = (h: Hit) => Math.abs(h.amount)
  return hits.map((h, i) => ({ h, i })).sort((a, b) => (order === "big" ? size(b.h) - size(a.h) : size(a.h) - size(b.h)) || a.i - b.i).map(({ h }) => h) // prettier-ignore
}

/**
 * The entries that match the text and the filters already picked. Better matches come first (a whole word, the start of one,
 * inside one), and the newest first among equals. The totals are of everything found.
 */
export function search(entries: readonly Entry[], text: string, tokens: readonly Token[], today: string, categories: Categories = BUILT_IN, goals = NO_GOALS): Result {
  const index = indexOf(entries, categories, goals)
  const asked = ask(index, text, tokens, today)
  const said = { corrected: asked?.corrected ?? null, ignored: asked?.ignored ?? [], order: asked?.order ?? null }
  if (!asked) return { hits: [], paid: 0, ...totalsOf([]), ...said }
  const { rows, flags } = index
  const ranked: Hit[][] = [[], [], []]
  let paid = 0
  for (let row = asked.lo; row < asked.hi; row++) {
    let found: { hit: Hit; rank: number } | null = null
    let rank: number
    if (flags[row] & SPLIT) {
      const receipt = row
      const parts: number[] = []
      while (rows[row + 1]?.part) parts.push(++row)
      found = foundReceipt(index, asked, receipt, parts)
      rank = found?.rank ?? 0
    } else rank = rankOf(asked, row)
    if (!rank) continue
    const hit = found?.hit ?? rows[row]
    ranked[rank - 1].push(hit)
    if (flags[row] & DRAWN) paid += paidOf(entries, hit)
  }
  const hits = ranked[0].concat(ranked[1], ranked[2])
  return { hits: asked.order ? inOrder(hits, asked.order) : hits, paid, ...totalsOf(hits), ...said }
}

/** What savings paid of a hit. Of one part of a receipt, it's what the Book left out of that category. */
function paidOf(entries: readonly Entry[], { entry, part, amount }: Hit): number {
  if (!part) return Math.min(paidOfMine(entry), Math.abs(amount))
  const spent = between(bookOf(entries).spends, entry.date, entry.date).filter((s) => s.id === entry.id && s.category === part)
  return amount - spent.reduce((n, s) => n + s.amount, 0)
}

/** Whether a search would find anything, without collecting it. */
function finds(index: Index, text: string, tokens: readonly Token[], today: string): boolean {
  const asked = ask(index, text, tokens, today)
  if (!asked) return false
  for (let row = asked.lo; row < asked.hi; row++) if (rankOf(asked, row)) return true
  return false
}

// ---- Suggestions

const MOST = 6

function tokenId(t: Token): string {
  if (t.kind === "category") return `category:${t.category}`
  if (t.kind === "amount") return `amount:${t.min}:${t.max}`
  if (t.kind === "date") return `date:${t.from}:${t.to}`
  if (t.kind === "weekday") return `weekday:${t.days.join()}`
  return t.kind === "person" ? `person:${fold(t.name)}` : `type:${t.type}`
}

export const tokenLabel = (t: Token, categories: Categories) =>
  t.kind === "category" ? categories.get(t.category).name : t.kind === "person" ? t.name : t.kind === "type" ? TYPES[t.type].label : t.label

const times = (n: number) => count(n, "time")

/** The filters and items that the end of the text could be turned into, the likeliest first. */
function* offers(index: Index, entries: readonly Entry[], phrase: string, today: string): Generator<{ token?: Token; item?: string; times?: number }> {
  if (!phrase) return
  const read = readPhrase(phrase, today, index.labels)?.token
  if (read?.kind === "amount" && read.min === read.max) {
    yield { token: read }
    yield { token: over(read.min) }
    yield { token: under(read.min) }
  } else if (read && read.kind !== "category") yield { token: read }
  for (const { key: category, name } of index.labels) {
    const n = index.used.get(category)
    if (n && name.startsWith(phrase)) yield { token: { kind: "category", category }, times: n }
  }
  // The start of any word in it: "inasal" offers Mang Inasal.
  const inside = (name: string) => ` ${name}`.includes(` ${phrase}`)
  for (const [key, { name, rows }] of index.people) if (key && inside(key)) yield { token: { kind: "person", name }, times: new Set(rows.map((r) => index.rows[r].entry)).size }
  if (phrase.length >= 2 && /^[a-z]+$/.test(phrase)) {
    const months = [...bookOf(entries).months.keys()].reverse()
    for (let m = 1; m <= 12; m++) {
      const month = months.find((key) => Number(key.slice(5)) === m)
      if (month && fold(monthName(month)).startsWith(phrase)) yield { token: { kind: "date", ...wholeMonth(month) } }
    }
  }
  let items = 0
  for (const [item, n] of index.items) {
    if (!inside(item) || item === phrase) continue
    yield { item, times: n }
    if (++items === 4) break
  }
  if (phrase.length < 3) return
  for (const type of ["refund", "shared", "split", "drawn"] as const) if (fold(TYPES[type].label).startsWith(phrase) || type.startsWith(phrase)) yield { token: { kind: "type", type } }
  for (const p of PERIODS) if (p.startsWith(phrase)) yield { token: { kind: "date", ...readPeriod(p, today)! } }
}

/** Something to tap instead of typing: what you log most, or what the end of the text could mean. Each one finds something. */
export function suggest(entries: readonly Entry[], text: string, today: string, categories: Categories = BUILT_IN, goals = NO_GOALS): Suggestion[] {
  const index = indexOf(entries, categories, goals)
  const typed = split(text)
  const category = (id: string, n: number): Suggestion => ({ id: `category:${id}`, label: categories.get(id).name, detail: times(n), token: { kind: "category", category: id } })

  if (!typed.length) {
    const recent = between(bookOf(entries).spends, shiftDay(today, -89), today).filter((s) => s.amount > 0)
    const items = tally([recent.reverse()]).filter(([item, n]) => n > 1 && finds(index, item, [], today))
    const used = [...index.used].sort((a, b) => b[1] - a[1])
    const most = items.slice(0, MOST).map(([item, n]): Suggestion => ({ id: `item:${item}`, label: itemName(item), detail: times(n), text: item }))
    // A category called like something you log a lot would be there twice.
    const others = used.map(([id, n]) => category(id, n)).filter((c) => !most.some((m) => m.label === c.label))
    return [...most, ...others.slice(0, 4)]
  }

  // The longest end of the text that could be something: "month" in "last month" isn't looked at alone.
  for (let n = Math.min(LONGEST, typed.length); n > 0; n--) {
    const rest = typed.slice(0, -n).join(" ")
    const kept = new Map<string, Suggestion>()
    for (const { token, item, times: uses } of offers(index, entries, plainWords(typed.slice(-n)).join(" "), today)) {
      const id = token ? tokenId(token) : `item:${item}`
      const left = [rest, item].filter(Boolean).join(" ")
      if (kept.has(id) || !finds(index, left, token ? [token] : [], today)) continue
      kept.set(id, { id, label: token ? tokenLabel(token, categories) : itemName(item!), ...(uses && { detail: times(uses) }), ...(token && { token }), ...(left && { text: left }) })
      if (kept.size === MOST) break
    }
    if (kept.size) return [...kept.values()]
  }
  return []
}
