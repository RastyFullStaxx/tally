// Reading a typed line: "jollibee 245" is ₱245 of Food. A plain line stays plain: the largest number is the amount, the
// other words are the note. A few exact patterns mean more (splits, people, savings, dates, a real balance), and a line
// that doesn't fully match one is read as an ordinary line. Pure, so `npm test` runs it under plain Node.
import { BUILT_IN, filedUnder, type Categories } from "./categories.ts"
import { longDate } from "./dates.ts"
import { isExpense, othersShare, type Entry, type ExpenseId, type Part, type SavingGoal } from "./model.ts"
import { formatPeso } from "./format.ts"
import { goalNamed } from "./goals.ts"
import { readPeople, takeSplit, type Known } from "./people-line.ts"
import { isMonthName, readDate, takeDate } from "./when.ts"
import { KNOWN, MARKETS, MERCHANTS, canonical, fold, wordsOf } from "./words.ts"

export type Draft = Pick<Entry, "amount" | "income" | "note" | "category" | "own" | "parts" | "people" | "goal" | "covered">

export type Reading =
  // date: only when the line names another day. maybeIn: it's read as spending, and its words could also mean it came in
  | { kind: "entry"; draft: Draft; date: string | null; maybeIn?: true }
  | { kind: "later"; draft: Draft; date: string } // spending on a day that hasn't come yet: kept as a bill, not counted as spent
  | { kind: "balance"; of: "cash" | "savings"; amount: number }
  | { kind: "hint"; text: string } // why it can't be saved yet, and what to type instead

type EntryReading = Extract<Reading, { kind: "entry" }>

/** Picks a category for a note, by its key. */
export type Guess = (note: string, amount: number) => string
/** What's put aside, in all and for each goal, so a line can name one and say how much of a price it covers. */
export type Pots = { total: number; goals: readonly { goal: Pick<SavingGoal, "id" | "name" | "done" | "amount">; saved: number }[] }
export type Context = { today: string; guess?: Guess; people?: Known; categories?: Categories; savings?: Pots }

const NO_POTS: Pots = { total: 0, goals: [] }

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

/** "100x2" is ₱200. Under ₱10 on both sides it's a size: "2x2 picture", "4x8 plywood". */
function timesOf(word: string): number | null {
  const m = /^(\d[\d,.]*)x(\d[\d,.]*)$/i.exec(word)
  const [a, b] = [m && parseAmount(m[1]), m && parseAmount(m[2])]
  if (!a || !b || Math.max(a, b) < 1000 || Math.min(a, b) > 10000 || Math.min(a, b) % 100) return null
  const amount = (Math.max(a, b) * Math.min(a, b)) / 100
  return amount <= MAX_AMOUNT ? amount : null
}

const worth = (word: string) => parseAmount(word) ?? timesOf(word)
const isAmount = (word: string) => worth(word) !== null

/** Why a line has no amount Tally can use, in words that say what to type instead. */
export function missingAmountHint(text: string): string {
  if (/(^|\s)-\s*\d/.test(text)) return "For money back, type refund: refund 50 lazada"
  if (/\d{10,}|\d{1,3}(,\d{3}){3,}/.test(text.replace(/\.\d*/g, ""))) return "That's more than ₱999,999,999. Check the zeros."
  if (/\d,\d{1,2}(?!\d)/.test(text)) return "Commas go between thousands, like 1,250"
  return "Add an amount, like coffee 120"
}

const set = (text: string): ReadonlySet<string> => new Set(text.split(" "))
// Pay, wherever it's said: "december salary", "christmas bonus".
const PAY_WORDS = set("salary sweldo suweldo sahod sumahod sumweldo payroll paycheck paycheque wage wages pension bonus")
const NAMED_PAY = /\b(?:1[34]th month|(?:holiday|overtime|ot|back|final|separation|hazard|maternity) pay)\b/
// These count as the first word, unless the line goes on to say what was bought: "raket 3000", but not "raket lunch 150".
const INCOME_WORDS = set("income allowance commission freelance raket sideline ayuda stipend dividend dividends winnings")
// Paydays and earnings that are also everyday words: only with nothing else but these. "Payday lunch 500" is lunch.
const ALONE = set("payday kinsenas katapusan akinse kita")
const BESIDE = set("ko namin ngayon today sa ng ang na my the this for work office tindahan store shop negosyo business grab angkas joyride lalamove foodpanda pasada byahe biyahe online")
const SOLD = set("sold benta nabenta naibenta binenta nakabenta")
const WON = set("nanalo napanalunan won")
const RECEIVED = set("received natanggap nakatanggap tinanggap napamaskuhan namasko kumita")
// Somebody else's pay: "sweldo ni yaya", "driver salary".
const PAID_TO = set("to kay ni kina nina para mga yaya kasambahay katulong maid nanny helper driver tauhan staff employee employees workers labandera karpintero")
const PAYERS = set("boss amo client customer company employer work")
const REFUND_WORDS = set("refund refunded cashback")
const GAVE_BACK = set("returned nireturn binalik ibinalik sinoli sinauli isinauli")
const SAVE_WORDS = set("save saved savings ipon nagipon nag-ipon magipon mag-ipon naipon nakaipon")
const WITHDRAW_WORDS = set("withdraw withdrew withdrawal nagwithdraw nag-withdraw")
const TAKING = "galing kuha kinuha kumuha nakuha bawas binawas binawasan nabawasan bumawas took take taken used use using spent gamit ginamit gumamit"
/** Money leaving the savings: "from savings", "kuha sa ipon", "used my savings". "Save 500 from salary" still goes in. */
const FROM_SAVINGS = new RegExp(`\\b(?:from|${TAKING.replaceAll(" ", "|")})(?: (?:my|our|the|some|sa|ng|ko|ako|kay|ang))* (?:savings?|ipon)\\b|\\b(?:savings|ipon) out\\b`)
const OUT_WORDS = set(`${TAKING} out ako`)
/** With one of these the money only came out: what it was for is still to be bought. "Used my savings for" says it was. */
const TAKES = set("kuha kinuha kumuha nakuha bawas binawas binawasan nabawasan bumawas took take taken out move moved lipat nilipat naglipat borrow borrowed hiram hiniram humiram")
// Joining words left out of a savings note: "2000 to savings" needs none, "ipon para sa laptop" is "laptop".
const SAVING_FILLER = set("to into in from for my the put move moved transfer transferred add added deposit deposited sa para ng nag mag ko galing")
/** Paluwagan is money your group holds for you: put aside each turn, and yours again when your turn to collect comes. */
const COLLECTED = set("sahod sweldo suweldo nakuha nakukuha kuha kinuha natanggap nakatanggap tinanggap tanggap received payout collected turn")
const BALANCE_WORDS = set("balance bal")
const BALANCE_FILLER = set("cash hand on in of is now my ko savings saved total left remaining current available wallet pesos peso php na lang nalang")
const ACCOUNTS = set("gcash maya paymaya grabpay shopeepay coins bank bpi bdo metrobank unionbank landbank rcbc pnb gotyme seabank maribank cimb tonik card atm account")
const ONE_BALANCE = "Tally keeps one balance for all your money. Add it up, like balance 12000"
const MOVED = set("transfer transferred transfers nagtransfer nag-transfer lipat nilipat naglipat deposit deposited nagdeposit nag-deposit topup")
const MOVE_FILLER = set("to sa from my ko ako ng nag mag na the in into galing papunta papuntang via money pera cash own top up out through using")
const NOW_CASH = "Same money, now in cash. Nothing to log"
const STILL_YOURS = "Still your money, so nothing to log. If it went to someone, say who"
const FEES = set("fee fees charge charges fine penalty multa")

/**
 * Money that only changed pockets, as a hint, or null. An ATM withdrawal or a transfer between your own accounts is
 * neither spending nor income, and it doesn't touch the savings. With a fee, a person or a purchase named, it's that.
 */
function ownMoney(words: string[]): string | null {
  if (words.some((w) => FEES.has(w) || SAVE_WORDS.has(w))) return null
  const accounts = words.filter((w) => ACCOUNTS.has(w)).length
  if (words.some((w) => WITHDRAW_WORDS.has(w))) return accounts || words.includes("cash") ? NOW_CASH : null
  const text = words.join(" ")
  const cash = /\bcash ?-?(?:in|out)\b/.test(text)
  const rest = words.filter((w) => !ACCOUNTS.has(w) && !MOVE_FILLER.has(w) && !MOVED.has(w) && !/^cash-?(?:in|out)$/.test(w) && !(cash && MERCHANTS.has(canonical(w))))
  if (rest.length) return null
  if (text === "atm") return NOW_CASH
  const moved = words.some((w) => MOVED.has(w)) || /\btop up\b/.test(text)
  return cash || (accounts && moved) || (accounts > 1 && /\b(?:to|sa|papunta|papuntang)\b/.test(text)) ? STILL_YOURS : null
}

/** A line about money that never was yours to log, or null. */
function nothingToLog(words: string[]): string | null {
  const text = words.join(" ")
  if (/\b(?:ni)?libre (?:ako|kami|tayo)\b|\blibre ni\b|\btreated (?:me|us)\b/.test(text) && !words.includes("ko")) return "It cost you nothing, so there's nothing to log"
  if (words[0] === "sukli" && !words.includes("kulang")) return "Change from what you paid, so there's nothing to log"
  // "Sinoli ni ana" is hers to settle, whatever else is named.
  if (/\b(?:ni|si|kay)\b/.test(text)) return null
  const shop = words.find((w) => MARKETS.has(canonical(w)) || KNOWN.get(canonical(w)) === "shopping")
  return shop && words.some((w) => GAVE_BACK.has(w)) && !words.some((w) => FEES.has(w)) ? `For money back, type refund: refund 500 ${shop}` : null
}

/**
 * What a line takes out of savings, and what it was for: "laptop 45000 from savings" bought a laptop, and "500 from japan
 * trip" only takes from that goal. `goal` is set when the line names one. Null when nothing comes out, or when only the
 * savings words say so and nothing was bought: those are read with the other savings lines.
 */
function takenFrom(note: string, { goals }: Pots, people: Known): { goal: string | null; bought: string } | null {
  const lower = wordsOf(note)
  const open = goals.filter(({ goal }) => !goal.done && !people.some((p) => fold(p.name) === fold(goal.name))).map(({ goal }) => goal)
  let [said, from] = [new RegExp(FROM_SAVINGS.source, "i").exec(note), null as string | null]
  for (const goal of open) {
    const name = goal.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+") // prettier-ignore
    const named = new RegExp(
      `\\b(?:from|galing|(?:${TAKING.replaceAll(" ", "|")}) (?:from|sa))(?: (?:my|our|the|sa|ng|ko))* ${name}(?: (?:savings?|ipon|fund|goal)(?=\\s|$)|(?=$| (?:for|para|pang) ))`,
      "i"
    ).exec(note)
    if (named && named[0].length > (from ? said![0].length : 0)) [said, from] = [named, goal.id]
  }
  if (!said) return null
  const rest = `${note.slice(0, said.index)} ${note.slice(said.index + said[0].length)}`.trim().replace(/^(?:for|on|para|pang|sa|ng|kay)(?:\s+(?:sa|kay|the|my|a))*\s+/i, "")
  const bought = noteOf(rest.split(/\s+/))
  const only = lower.some((w) => TAKES.has(w) || MOVED.has(w) || WITHDRAW_WORDS.has(w)) || wordsOf(bought).every((w) => ACCOUNTS.has(w) || SAVE_WORDS.has(w) || w === "cash")
  return only ? (from ? { goal: from, bought: "" } : null) : { goal: from ?? goalNamed(bought, open), bought }
}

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

/** Numbers that are names: "planner 2027", "711", "microsoft 365", the distance in "fun run 5k", the size in "4x12 wood". */
function namedNumbers(words: string[], today: string) {
  const year = Number(today.slice(0, 4))
  const race = words.some((w) => /^(run|runs|running|marathon|race|jog|walk)$/i.test(w))
  return words.map(
    (w, i) =>
      (i === 0 && w === "711") ||
      (race && /^\d{1,2}k$/i.test(w)) ||
      (/^20\d\d$/.test(w) && Math.abs(Number(w) - year) <= 1) ||
      (i > 0 && /^\d+$/.test(w) && KNOWN.has(canonical(fold(`${words[i - 1]} ${w}`)))) ||
      (parseAmount(w) === null && timesOf(w) !== null)
  )
}

type Found = { amount: number; rest: string[]; plus: boolean }

/**
 * The largest amount among the words, the words without it, and whether the line has a plus. A number that is a name
 * doesn't count next to a real price: "planner 2027 350", "711 85", "fun run 5k 800", "frame 8x10 50".
 */
function takeAmount(words: string[], today: string): Found | null {
  const isName = namedNumbers(words, today)
  const amounts = words.map(worth)
  const priced = amounts.some((n, i) => n !== null && n >= 2000 && !isName[i])
  let at = -1
  let amount = 0
  amounts.forEach((n, i) => {
    if (n !== null && n > amount && !(priced && isName[i])) [at, amount] = [i, n]
  })
  if (at < 0) return null
  // The currency may stand apart, on either side: "₱ 250", "250 pesos".
  const money = (i: number) => (i === at - 1 && /^(₱|php)$/i.test(words[i])) || (i === at + 1 && /^(pesos?|php)$/i.test(words[i]))
  // A leading plus is income, except on a phone number: "+639171234567 load 50".
  return { amount, rest: words.filter((_, i) => i !== at && !money(i)), plus: words[at].startsWith("+") || /^\+(?!\d)/.test(words[0]) }
}

/** A number typed in a way Tally can't read, bigger than the amount it did find: "coffee -120 dec 3" isn't ₱3. */
const misread = (words: string[], amount: number) => words.some((w) => /^(-₱?\d[\d,.]*|\d+,\d{1,2})$/.test(w) && Number(w.replace(/[^\d.]/g, "")) * 100 > amount)

/** Typed words, cut at 200 characters: a long run of dots makes the patterns crawl, and this runs on every key. */
const split = (text: string) =>
  text
    .trim()
    // "120 + 80" and "2 x 180" are one amount, like "120+80" and "2x180".
    .replace(/(\d) \+ (?=\d)/g, "$1+")
    .replace(/(^|\s)(\d[\d,.]*) x ?(\d[\d,.]*)(?=\s|$)/gi, (all, before: string, a: string, b: string) => (timesOf(`${a}x${b}`) ? `${before}${a}x${b}` : all))
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.slice(0, 200))

const QUANTITY = /^(\d{1,3})(?:x|pcs?)?$/i

/** "2 siomai 30 each", "3 kape @40" and "2 pares tig 90" say one price and how many: their product takes the price's place. */
function eachPrice(words: string[]): string[] {
  const line = words
    .join(" ")
    .replace(/(^|\s)(?:@ ?|tig[- ]?)(?=\d)/i, "$1@")
    .split(" ")
  const at = line.findIndex((w, i) => (w.startsWith("@") ? parseAmount(w.slice(1)) : /^(?:each|ea|apiece)$/i.test(line[i + 1] ?? "") && parseAmount(w)))
  if (at < 0) return words
  const price = parseAmount(line[at].replace("@", ""))!
  const rest = line.filter((_, i) => i !== at)
  const quantities = rest.flatMap((w) => QUANTITY.exec(w)?.[1] ?? [])
  const many = Number(quantities[0])
  // Without one clear quantity it's the price as typed.
  const total = quantities.length === 1 && many > 1 && rest.filter(isAmount).length <= 1 && price * many <= MAX_AMOUNT ? price * many : price
  return line.map((w, i) => (i === at ? String(total / 100) : w)).filter((w, i) => i !== at + 1 || total === price || !/^(?:each|ea|apiece)$/i.test(w))
}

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
function isEarned(words: string[]) {
  const text = words.join(" ")
  const at = words[0] === "i" || words[0] === "just" ? 1 : 0
  const first = words[at]
  if (RECEIVED.has(first)) return true
  if (WON.has(first)) return !/^won tons?\b/.test(text) && !words.includes("si")
  // "sold old phone", "phone sold". Not "sold out", and not what someone sold to you.
  if (SOLD.has(first) || SOLD.has(words.at(-1)!)) return words[at + 1] !== "out" && !words.some((w) => /^(?:ni|me|us|sakin|saken|akin)$/.test(w))
  // "sahod kay boss" is from the boss, and "sahod kay ate linda" is for her.
  if (words.some((w, i) => PAID_TO.has(w) && !PAYERS.has(words[i + 1]))) return false
  // "rent from salary" says what paid for it.
  if (words.some((w) => PAY_WORDS.has(w)) && !/\bpension (?:house|haus|inn)\b|. (?:from|galing sa) (?:my |the )?(?:salary|su?weldo|sahod|bonus|pension)\b/.test(text)) return true
  if (NAMED_PAY.test(text) || (words.some((w) => ALONE.has(w)) && words.every((w) => ALONE.has(w) || BESIDE.has(w)))) return true
  // Where it was earned isn't what it bought: "raket sa kasal", "commission shopee".
  const bought = words.some((w, i) => i > 0 && KNOWN.has(canonical(w)) && !MERCHANTS.has(canonical(w)) && !/^(?:from|sa|ng|galing)$/.test(words[i - 1]))
  return INCOME_WORDS.has(words[0]) && !words.includes("for") && !bought
}

/** Reads one typed line. `guess` picks an expense's category: the learned model in the app, the word list by default. */
export function readLine(text: string, context: Context): Reading {
  const { today } = context
  const typed = split(text)
  if (!typed.some(isAmount) && !typed.some((w) => /^(?:@|tig-?)\d/i.test(w))) return readBalance(typed) ?? { kind: "hint", text: missingAmountHint(typed.join(" ")) }
  const { words, date } = takeDate(typed, today, isAmount)
  const read = readWords(eachPrice(words), context)
  if (read.kind === "hint" || !date) return read
  if (date <= today) return read.kind === "entry" ? { ...read, date } : read
  // A day ahead. Only plain spending can be kept for it: the rest is written down when it happens.
  if (read.kind === "entry" && isExpense(read.draft) && !read.draft.people && !read.draft.parts)
    return read.draft.note ? { kind: "later", draft: read.draft, date } : { kind: "hint", text: "Say what it's for, like dentist dec 18 1500" }
  return { kind: "hint", text: `${longDate(date)} hasn't come yet. Write it down when it does` }
}

/** Reads the words of a line once its date is out. */
function readWords(words: string[], { today, guess = keywordCategory, people = [], categories = BUILT_IN, savings = NO_POTS }: Context): Reading {
  const spentOn = (note: string, amount: number) => filedUnder(guess(note, amount), categories)
  const line = words.join(" ")
  const entry = (draft: Draft): EntryReading => ({ kind: "entry", draft, date: null })
  const hint = (text: string): Reading => ({ kind: "hint", text })

  const real = readBalance(words)
  if (real) return real

  const parts = readParts(line, guess, today, categories)
  if (parts) return parts

  const shared = takeSplit(line, people, parseAmount)
  const bill = shared && takeAmount("hint" in shared ? words : shared.rest.split(/\s+/), today)
  if (shared && bill) {
    if ("hint" in shared) return hint(shared.hint)
    const shares = shared.share(bill.amount)
    if (othersShare({ people: shares }) > bill.amount) return hint(`Their share is more than ${formatPeso(bill.amount)}`)
    const note = noteOf(bill.rest)
    return entry({ amount: bill.amount, income: false, note, ...spentOn(note, bill.amount), ...(shares.length ? { people: shares } : {}) })
  }

  const found = takeAmount(words, today)
  if (!found) return hint(missingAmountHint(line))
  const { amount } = found
  if (misread(words, amount)) return hint(missingAmountHint(line))
  const note = noteOf(found.rest)
  const lower = wordsOf(note)
  const stop = found.plus ? null : (ownMoney(lower) ?? nothingToLog(lower))
  if (stop) return hint(stop)

  if (lower.includes("paluwagan")) {
    const collected = found.plus || lower.some((w) => COLLECTED.has(w))
    const said = note.split(/\s+/).filter((w) => !COLLECTED.has(fold(w)) && !SAVING_FILLER.has(fold(w)) && !/^(?:hulog|hulugan|na|kong)$/i.test(w))
    return entry({ amount, income: collected, note: said.join(" "), category: "savings" })
  }

  const taken = found.plus ? null : takenFrom(note, savings, people)
  if (taken) {
    const pot = savings.goals.find((g) => g.goal.id === taken.goal)
    if (!taken.bought) return entry({ amount, income: true, note: pot!.goal.name.toLowerCase(), category: "savings", goal: pot!.goal.id })
    const key = guess(taken.bought, amount)
    // What isn't there can't have paid for it. With nothing logged there, your word is all there is.
    const held = pot ? pot.saved : savings.total
    return entry({
      amount,
      income: false,
      note: taken.bought,
      ...filedUnder(key === "income" ? "other" : key, categories),
      goal: pot?.goal.id ?? "",
      ...(held > 0 && held < amount ? { covered: held } : {}),
    })
  }

  const plus = (found.plus ||= RECEIVED.has(lower[0]))
  const passed = found.rest.length ? readPeople(found, note, people) : null
  if (passed && passed !== "maybe") return "hint" in passed ? hint(passed.hint) : entry(passed)

  const moves = (w: string) => SAVE_WORDS.has(w) || (WITHDRAW_WORDS.has(w) && !lower.some((x) => FEES.has(x)))
  // "save more" is SaveMore, the supermarket.
  if (lower.some(moves) && !/\bsave\s+more\b/i.test(note)) {
    const out = FROM_SAVINGS.test(lower.join(" "))
    const label = note
      .split(/\s+/)
      .filter((w) => {
        const word = wordsOf(w)[0] ?? ""
        return !moves(word) && !SAVING_FILLER.has(word) && !(out && OUT_WORDS.has(word))
      })
      .join(" ")
    const goal = goalNamed(label, savings.goals.map((g) => g.goal)) // prettier-ignore
    return entry({ amount, income: out || lower.some((w) => WITHDRAW_WORDS.has(w)), note: label, category: "savings", ...(goal ? { goal } : {}) })
  }
  if (lower.some((w) => REFUND_WORDS.has(w))) {
    const about = lower.filter((w) => !REFUND_WORDS.has(w)).join(" ")
    return entry({ amount, income: true, note, ...(about ? spentOn(about, amount) : { category: "other" as const }) })
  }
  // The learned guess can say income too, for a note that was income last time.
  const income = plus || isEarned(lower) || guess(note, amount) === "income"
  const read = entry({ amount, income, note, ...(income ? { category: "income" as const } : spentOn(note, amount)) })
  return passed && !income ? { ...read, maybeIn: true } : read
}

/** From this much, money Tally can't place may well be money that came in. */
const WORTH_ASKING = 100_000

/** Whether to offer that a line came in: its words leave it open, or it's a large amount for something Tally doesn't know. */
export const maybeIncome = (read: EntryReading, unknown: boolean) =>
  !!read.maybeIn || (unknown && isExpense(read.draft) && read.draft.category === "other" && !!read.draft.note && !read.draft.people && !read.draft.parts && read.draft.amount >= WORTH_ASKING)

/** A number after one of these is a label, not a price: "shoes 1200, size 42", "iphone 15 case 500". */
const LABELS = set(
  "size room table gate seat unit floor no number due batch part day level lot block for of owe owes split kkb hati by grade year section class chapter episode season volume version route bus top age edad iphone ipad ps playstation xbox galaxy samsung redmi realme windows tv"
)
/** A number before one of these counts something: "gifts 500, 10 kids". */
const UNITS = set(
  "x pc pcs piece pieces pack packs set sets pax kids people person persons tao katao guests friends heads kg kgs kilo kilos g grams ml l liter liters days day weeks week months month years year hrs hours hour mins minutes am pm inch inches ft meters m km gb mb tb mbps pesos percent"
)

/** Which of the words look like prices, going by what stands beside them. */
function prices(words: string[], today: string): boolean[] {
  const isName = namedNumbers(words, today)
  const beside = (i: number, kind: ReadonlySet<string>) => {
    const word = fold(words[i] ?? "").replace(/[.,;]$/, "")
    return kind.has(word) || isMonthName(word)
  }
  return words.map((w, i) => (parseAmount(w) ?? 0) >= 1000 && !isName[i] && !beside(i - 1, LABELS) && !beside(i + 1, UNITS))
}

/** Prices left in a note, which count for nothing: the 90 of "lunch 150 with coffee 90 kanina". */
export function pricesIn(note: string, today: string): string[] {
  const words = note.split(/\s+/)
  const price = prices(words, today)
  // A number that opens a note counts what comes next: "12 eggs". A real price has no more than six digits.
  return words.filter((w, i) => i > 0 && price[i] && /^[1-9]\d{1,5}(?:\.\d+)?[,;]?$/.test(w)).map((w) => w.replace(/[,;]$/, ""))
}

const hasWord = (piece: string[]) => piece.some((w) => /\p{L}/u.test(w))

/** "lunch 150 coffee 90" cut after each price, "150 lunch 90 coffee" before each. The words as one piece when it isn't that. */
function runs(piece: string, today: string): string[] {
  const words = piece.split(" ").filter((w) => !/^(?:₱|php|pesos?)$/i.test(w))
  const price = prices(words, today)
  const out: string[][] = [[]]
  const last = !!price.at(-1)
  if (words.some((w) => /^(?:x\d*|\d+x\d*|each|ea|apiece)$/i.test(w)) || (!last && !price[0])) return [piece]
  words.forEach((w, i) => {
    if (!last && price[i] && i) out.push([])
    out.at(-1)!.push(w)
    if (last && price[i] && hasWord(out.at(-1)!) && i < words.length - 1) out.push([])
  })
  // One price in each, and something it was for: "350 pen 20" says neither.
  const at = out.map((p) => prices(p, today).filter(Boolean).length)
  return at.every((n) => n === 1) && out.every(hasWord) ? out.map((p) => p.join(" ")) : [piece]
}

const JOINED = /[,;]\s+|\s+(?:and|at|tsaka|saka|pati|plus|\+)\s+/i

/** "save 500 laptop, 300 japan": one saving for each goal. Null unless every piece names its own. */
function forEachGoal(words: string[], context: Context): EntryReading[] | null {
  if (!context.savings?.goals.length || !SAVE_WORDS.has(fold(words[0] ?? ""))) return null
  const pieces = words
    .slice(1)
    .join(" ")
    .split(JOINED)
    .flatMap((p) => runs(p, context.today))
  const readings = pieces.map((p) => readLine(`save ${p}`, context)).filter((r): r is EntryReading => r.kind === "entry" && r.draft.category === "savings" && !r.draft.income && !!r.draft.goal)
  return pieces.length > 1 && new Set(readings.map((r) => r.draft.goal)).size === pieces.length ? readings : null
}

/**
 * Several entries typed on one line: "lunch 150, coffee 90", "jeep 13 tricycle 20". Null unless every piece is words with
 * a price, all on the same side, so "gifts 500, 10 kids" and "fish and chips 200" stay one entry. A date at either end is
 * for all of them, and one inside a piece is for that piece.
 */
export function readMany(text: string, context: Context): EntryReading[] | null {
  if (text.includes(":")) return null
  const { words, date } = takeDate(split(text), context.today, isAmount, true)
  if (date && date > context.today) return null
  const saved = forEachGoal(words, context)
  if (saved) return saved.map((r) => ({ ...r, date: r.date ?? date }))
  for (const between of [JOINED, /[,;]\s+/]) {
    const pieces = words
      .join(" ")
      .split(between)
      .flatMap((p) => runs(p, context.today))
      .map((p) => eachPrice(p.split(" ")))
    const priceLast = pieces.every((p) => p.length > 1 && isAmount(p[p.length - 1]) && !LABELS.has(fold(p[p.length - 2])))
    const priceFirst = pieces.every((p) => p.length > 1 && isAmount(p[0]) && !isAmount(p[p.length - 1]))
    if (pieces.length < 2 || (!priceLast && !priceFirst)) continue
    // "dinner 1200, ana 400": a share of the dinner, not something else bought.
    const met = (p: string[]) => context.people?.some((k) => k.name && fold(k.name) === fold(p.filter((w) => !isAmount(w)).join(" ")))
    if (pieces.some(met)) return null
    const readings = pieces.map((p) => readLine(p.join(" "), context))
    if (readings.every((r): r is EntryReading => r.kind === "entry" && !r.draft.people)) return readings.map((r) => ({ ...r, date: r.date ?? date }))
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
    const heading = readDate(line.replace(/[\s:–—-]+$/, ""), context.today, true)
    if (heading) {
      day = heading
      continue
    }
    const read = TOTAL.test(line) ? null : readLine(line.replace(/^\s*([-•*]|\d{1,2}[.)])\s+/, ""), context)
    // What's under a day still to come hasn't been spent.
    if (read?.kind === "entry" && (read.date ?? day ?? "") <= context.today) readings.push({ ...read, date: read.date ?? day })
    else skipped++
  }
  return { readings, skipped }
}
