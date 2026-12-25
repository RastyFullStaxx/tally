// Reading a typed line: "jollibee 245" is ₱245 of Food. A plain line stays plain: the largest number is the amount, the
// other words are the note. A few exact patterns mean more (splits, people, savings, dates, a real balance), and a line
// that doesn't fully match one is read as an ordinary line. Pure, so `npm test` runs it under plain Node.
import { BUILT_IN, filedUnder, type Categories } from "./categories.ts"
import { longDate } from "./dates.ts"
import { isExpense, isLoan, othersShare, type Entry, type ExpenseId, type Part } from "./model.ts"
import { capitalize, formatPeso } from "./format.ts"
import { NO_POTS, SAVE_WORDS, TAKING, WITHDRAW_WORDS, after, comesOut, hideGoals, moveIn, onlyOut, paidFrom, putInto, sourceIn, type Hidden, type Pots } from "./goal-line.ts"
import { PERSONS, readPeople, takeSplit, type Known } from "./people-line.ts"
import { isMonthName, readDate, takeDate } from "./when.ts"
import { ACCOUNTS, KNOWN, MARKETS, MEALS, MERCHANTS, canonical, fold, wordsOf } from "./words.ts"

export type Draft = Pick<Entry, "amount" | "income" | "note" | "category" | "own" | "parts" | "people" | "goal" | "covered">

export type Reading =
  // date: only when the line names another day. maybeIn: it's read as spending, and its words could also mean it came in
  | { kind: "entry"; draft: Draft; date: string | null; maybeIn?: true }
  | { kind: "later"; draft: Draft; date: string } // spending on a day that hasn't come yet: kept as a bill, not counted as spent
  | { kind: "balance"; of: "cash" | "savings"; amount: number }
  | { kind: "hint"; text: string } // why it can't be saved yet, and what to type instead

type EntryReading = Extract<Reading, { kind: "entry" }>
type LaterReading = Extract<Reading, { kind: "later" }>

/** Picks a category for a note, by its key. */
export type Guess = (note: string, amount: number) => string
export type Context = { today: string; guess?: Guess; people?: Known; categories?: Categories; savings?: Pots }
/** The same while a line is being read, with the names of goals out of it. */
type Inside = Required<Context> & { hidden: Hidden }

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
/**
 * Costs that sound like pay, and help you gave: "sss pension contribution", "raket materials", "ayuda sa pamilya". Pay is
 * still pay when the line says what was taken out of it or wasn't: "salary after tax", "sahod bawas sss loan". "Bawas sa
 * sahod loan" is the loan.
 */
const NOT_PAY =
  /(?<!\b(?:after|before|less|minus|net|no|walang|with|(?:bawas|nabawasan|kaltas|kinaltasan)(?! sa (?:sahod|salary|su?weldo)))\b.*)\b(?:pension plan|contributions?|premium|tax(?![ -]free)|loan|hulog|materials|gastos|puhunan|supplies|expenses|deductions?)\b(?!.* net\b)|^ayuda (?:sa|ng) (?:mga )?(?:pamilya|tropa|kapitbahay|kapatid)\b/
const NAMED_PAY = /\b(?:1[34]th month|(?:holiday|overtime|ot|back|final|separation|hazard|maternity) pay)\b/
// These count as the first word, unless the line goes on to say what was bought: "raket 3000", but not "raket lunch 150".
const INCOME_WORDS = set("income allowance commission freelance raket sideline ayuda stipend dividend dividends winnings")
// Paydays and earnings that are also everyday words: only with nothing else but these. "Payday lunch 500" is lunch.
const ALONE = set("payday kinsenas katapusan akinse kita")
const BESIDE = set("ko namin ngayon today sa ng ang na my the this for work office tindahan store shop negosyo business grab angkas joyride lalamove foodpanda pasada byahe biyahe online")
const SOLD = set("sold nagbenta nagbebenta ibinenta benta nabenta naibenta binenta nakabenta")
const WON = set("nanalo napanalunan won")
const RECEIVED = set("received natanggap nakatanggap tinanggap napamaskuhan namasko kumita")
// Somebody else's pay: "sweldo ni yaya", "driver salary".
const PAID_TO = set("to kay ni kina nina para mga yaya kasambahay katulong maid nanny helper driver tauhan staff employee employees workers labandera karpintero")
const PAYERS = set("boss amo client customer company employer work")
const REFUND_WORDS = set("refund refunded cashback")
const GAVE_BACK = set("returned nireturn binalik ibinalik sinoli sinauli isinauli")
const OUT_WORDS = set(`${TAKING} out of ako`)
// Joining words left out of a savings note: "2000 to savings" needs none, "ipon para sa laptop" is "laptop".
const SAVING_FILLER = set("to into in from for my the put move moved transfer transferred add added deposit deposited sa para ng nag mag ko galing")
/** Paluwagan is money your group holds for you: put aside each turn, and yours again when your turn to collect comes. */
const COLLECTED = set("sahod sweldo suweldo nakuha nakukuha kuha kinuha natanggap nakatanggap tinanggap tanggap received payout collected turn")
const BALANCE_WORDS = set("balance bal")
const BALANCE_FILLER = set("cash hand on in of is now my ko savings saved total left remaining current available wallet pesos peso php na lang nalang")
const ONE_BALANCE = "Tally keeps one balance for all your money. Add it up, like balance 12000"
const MOVED = set("instapay pesonet transfer transferred transfers nagtransfer nag-transfer lipat nilipat naglipat deposit deposited nagdeposit nag-deposit topup")
const MOVE_FILLER = set("to sa from my ko ako ng nag mag na the in into galing papunta papuntang via money pera cash own top up out through using")
const NOW_CASH = "Same money, now in cash. Nothing to log"
const STILL_YOURS = "Still your money, so nothing to log. If it went to someone, say who"
const FEES = set("fee fees sf charge charges fine penalty multa")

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
  // People cash in at a 7-Eleven, and "cash in gcash mrt" is at the station. "Cash in easytrip" is money put in a toll tag.
  const counter = (w: string) => cash && MERCHANTS.has(canonical(w)) && (accounts || !/^(?:transport|leisure)$/.test(MERCHANTS.get(canonical(w))!))
  const rest = words.filter((w) => !ACCOUNTS.has(w) && !MOVE_FILLER.has(w) && !MOVED.has(w) && !/^cash-?(?:in|out)$/.test(w) && !counter(w))
  if (rest.length) return null
  if (text === "atm") return NOW_CASH
  const moved = words.some((w) => MOVED.has(w)) || /\btop up\b/.test(text)
  return cash || (accounts && moved) || (accounts > 1 && /\b(?:to|sa|papunta|papuntang)\b/.test(text)) ? STILL_YOURS : null
}

/** A line about money that never was yours to log, or null. */
function nothingToLog(words: string[]): string | null {
  const text = words.join(" ")
  if (/\b(?:ni)?libre (?:ako|kami|tayo)\b|\blibre ni\b|\btreated (?:me|us)\b/.test(text) && !words.includes("ko") && words[0] !== "i") return "It cost you nothing, so there's nothing to log"
  if (words[0] === "sukli" && !words.includes("kulang")) return "Change from what you paid, so there's nothing to log"
  // "Sinoli ni ana" is hers to settle, whatever else is named.
  if (/\b(?:ni|si|kay)\b/.test(text)) return null
  const shop = words.find((w) => MARKETS.has(canonical(w)) || KNOWN.get(canonical(w)) === "shopping")
  return shop && words.some((w) => GAVE_BACK.has(w)) && !words.some((w) => FEES.has(w)) ? `For money back, type refund: refund 500 ${shop}` : null
}

/** The category of the longest phrase Tally knows among these words. */
function listed(words: string[]): ExpenseId | undefined {
  for (const n of [3, 2, 1]) {
    for (let i = 0; i + n <= words.length; i++) {
      const found = KNOWN.get(canonical(words.slice(i, i + n).join(" ")))
      if (found) return found
    }
  }
}
/** The built-in guess: what the word list says, else Other. */
export const keywordCategory = (note: string): ExpenseId => listed(wordsOf(note)) ?? "other"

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

const QUANTITY = /^(\d{1,3})(x|pcs?)?$/i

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
  // Beside "@", a bare number may be what was paid: "gas 500 @ 62", "lunch @ 12 150". It's how many when it's under a hundred,
  // and after the price only when it's also the smaller of the two.
  const quantities = rest.flatMap((w, i) => {
    const [, many, pcs] = QUANTITY.exec(w) ?? []
    return many && (pcs || /^pcs?$/i.test(rest[i + 1]) || line[at][0] !== "@" || (+many < 100 && (i < at || +many * 100 < price))) ? +many : []
  })
  const many = quantities[0]
  // With a bigger amount there, the price of one is only a detail.
  if (!quantities.length && rest.some((w) => (parseAmount(w) ?? 0) > price)) return words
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

/** A ride right after one of these is as often what it cost as where it was earned: "raket grab 150". */
const rideOrPay = (words: string[]) => /^(?:raket|sideline|freelance)$/.test(words[0]) && MERCHANTS.get(canonical(words[1] ?? "")) === "transport"

/** Whether a note says money came in for you. */
function isEarned(words: string[]) {
  const text = words.join(" ")
  const at = words[0] === "i" || words[0] === "just" ? 1 : 0
  const first = words[at]
  if (RECEIVED.has(first)) return true
  if (WON.has(first)) return !/^won tons?\b/.test(text) && !words.includes("si")
  // "sold old phone", "phone sold". Not "sold out", and not what someone sold to you.
  if (SOLD.has(first) || SOLD.has(words.at(-1)!)) return words[at + 1] !== "out" && !words.some((w) => /^(?:ni|si|me|us|sakin|saken|akin)$/.test(w))
  // "sahod kay boss" is from the boss, and "sahod kay ate linda" is for her.
  if (words.some((w, i) => PAID_TO.has(w) && !PAYERS.has(words[i + 1]))) return false
  if (NOT_PAY.test(text) || rideOrPay(words)) return false
  // A plan with an insurer is a bill too, whatever it's for: "st peter pension". The SSS pays one out.
  if (words.includes("pension") && !words.includes("sss") && listed(words) === "bills") return false
  // "rent from salary" says what paid for it. "Half from salary" is still the salary.
  const paidFrom = /^(?!(?:pera|cash|money|half|kalahati|natira|tira)(?: ko| na)* (?:from|galing)\b).+ (?:from|galing sa) (?:my |the )?(?:salary|su?weldo|sahod|bonus|pension)\b/.test(text)
  if (words.some((w) => PAY_WORDS.has(w)) && !/\bpension (?:house|haus|inn)\b/.test(text) && !paidFrom) return true
  if (NAMED_PAY.test(text) || / income$/.test(text) || (words.some((w) => ALONE.has(w)) && words.every((w) => ALONE.has(w) || BESIDE.has(w)))) return true
  // Where it was earned isn't what it bought: "raket sa kasal", "commission shopee".
  const bought = words.some((w, i) => i > 0 && KNOWN.has(canonical(w)) && !MERCHANTS.has(canonical(w)) && !/^(?:from|sa|ng|galing)$/.test(words[i - 1]))
  return INCOME_WORDS.has(words[0]) && !words.includes("for") && !bought
}

/** The money has already moved, whatever day the line goes on to name. "To be paid", "hindi pa nagbayad" and "will get paid" say it hasn't. */
const HAPPENED =
  /^(?!.*\b(?:not|never|hindi|di|(?:ha[sv]e?|did|was|is)n['’]?t)\b).*(?<!\b(?:be|get|getting) |-)\b(?:paid|bought|received|na(?:ka)?tanggap|nagbayad|nakabayad|nabayaran|binayaran|bumili|nakabili|nabili|binili|bayad (?:ko )?na)\b/
/** When a loan comes back. */
const DUE = /\b(?:due|until|till|hanggang)\b/

/** Reads with the names of goals out of the line, and puts them back in what comes of it. */
function reading<T extends Reading>(text: string, context: Context, read: (text: string, context: Inside) => T[] | null): T[] | null {
  const { today, guess = keywordCategory, people = [], categories = BUILT_IN, savings = NO_POTS } = context
  const hidden = hideGoals(text, savings)
  const { show } = hidden
  const readings = read(hidden.text, { today, guess: (note, amount) => guess(show(note), amount), people, categories, savings, hidden })
  if (!readings || hidden.text === text) return readings
  return readings.map((r) => {
    if (r.kind === "hint") return { ...r, text: show(r.text) }
    if (r.kind === "balance") return r
    const { note, parts, people: shares } = r.draft
    const named = (name: string) => (show(name) === name ? name : capitalize(show(name)))
    return {
      ...r,
      draft: {
        ...r.draft,
        note: show(note),
        ...(parts ? { parts: parts.map((p) => (p.note ? { ...p, note: show(p.note) } : p)) } : {}),
        ...(shares ? { people: shares.map((p) => ({ ...p, name: named(p.name) })) } : {}),
      },
    }
  })
}

/** Reads one typed line. `guess` picks an expense's category: the learned model in the app, the word list by default. */
export const readLine = (text: string, context: Context): Reading => reading(text, context, (line, inside) => [oneLine(line, inside)])![0]

function oneLine(text: string, context: Inside): Reading {
  const { today } = context
  const typed = split(text)
  if (!typed.some(isAmount) && !typed.some((w) => /^(?:@|tig-?)\d/i.test(w))) return readBalance(typed) ?? { kind: "hint", text: missingAmountHint(typed.join(" ")) }
  const { words, date, said } = takeDate(typed, today, isAmount)
  const read = readWords(eachPrice(words), context)
  if (read.kind === "hint" || !date) return read
  // Only one thing can be kept for a day ahead, and the others may be for today.
  const pieces = readPieces(words, context)
  const later = date > today ? date : pieces?.find((r) => r.kind === "later")?.date
  if (pieces && later) return { kind: "hint", text: `Write each thing for ${longDate(later)} on its own line` }
  if (date <= today) return read.kind === "entry" ? { ...read, date } : read
  // "Paid rent dec 15", "lent ana 500 due jan 5": the day ahead is what it was for, or when it comes back. It's part of the note.
  const lower = wordsOf(typed.join(" ")).join(" ")
  if (read.kind === "entry" && (HAPPENED.test(lower) || (isLoan(read.draft) && DUE.test(lower)))) return { ...read, draft: { ...read.draft, note: `${read.draft.note} ${said}`.trim() } }
  // A day ahead. Only plain spending can be kept for it: the rest is written down when it happens, what savings will pay too.
  if (read.kind === "entry" && isExpense(read.draft) && !read.draft.people && !read.draft.parts && read.draft.goal === undefined)
    return read.draft.note ? { kind: "later", draft: read.draft, date } : { kind: "hint", text: "Say what it's for, like dentist dec 18 1500" }
  return { kind: "hint", text: `${longDate(date)} hasn't come yet. Write it down when it does` }
}

/** Reads the words of a line once its date is out. */
function readWords(words: string[], context: Inside): Reading {
  const { today, guess, people, categories, hidden } = context
  const spentOn = (note: string, amount: number) => filedUnder(guess(note, amount), categories)
  const line = words.join(" ")
  const entry = (draft: Draft): EntryReading => ({ kind: "entry", draft, date: null })
  const hint = (text: string): Reading => ({ kind: "hint", text })

  const real = readBalance(words)
  if (real) return real

  const move = moveIn(line, hidden)
  if (move) return hint("That's two entries. Write one that takes it out and one that puts it in")
  const paid = /^\+/.test(line) ? null : readPaid(line, context)
  if (paid) return paid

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

  // "atm 1000 fee 18": only the fee was spent.
  const fee = words.findIndex((w, i) => FEES.has(fold(w)) && parseAmount(words[i + 1] ?? "") !== null)
  const moved = words.slice(0, Math.max(0, fee)).filter((w) => !isAmount(w))
  if (moved.length && moved.length < fee && (ownMoney(moved.map(fold)) || moved.some((w) => WITHDRAW_WORDS.has(fold(w))))) return readWords([...moved, ...words.slice(fee)], context)

  const found = takeAmount(words, today)
  if (!found) return hint(missingAmountHint(line))
  const { amount } = found
  if (misread(words, amount)) return hint(missingAmountHint(line))
  const note = noteOf(found.rest)
  const lower = wordsOf(note)
  const stop = found.plus ? null : (ownMoney(lower) ?? nothingToLog(lower))
  if (stop) return hint(stop)

  if (lower.includes("paluwagan")) {
    // "Turn 5" and "sahod ni ana" say whose turn it is, and you still pay in. "My turn" and "nakuha ko kay ana" are yours, and
    // "paluwagan ni aling nena" is only who runs it.
    const yours = lower.some((w) => /^(?:ko|kong|ako|my|me|i|namin|natin)$/.test(w))
    const collected = found.plus || lower.some((w, i) => COLLECTED.has(w) && !/^(?:na )?(?:ni|si)(?:na)? /.test(lower.slice(i + 1).join(" ")) && (yours || w !== "turn"))
    const said = note.split(/\s+/).filter((w) => !(collected && COLLECTED.has(fold(w))) && !SAVING_FILLER.has(fold(w)) && !/^(?:hulog|hulugan|na|kong)$/i.test(w))
    return entry(toSavings(amount, collected, said.join(" "), hidden))
  }

  const into = found.plus ? null : putInto(note, hidden)
  if (into) return entry(toSavings(amount, false, into, hidden))

  const plus = (found.plus ||= RECEIVED.has(lower[0]))
  const passed = found.rest.length ? readPeople(found, note, people) : null
  if (passed && passed !== "maybe") return "hint" in passed ? hint(passed.hint) : entry(passed)

  const moves = (w: string) => SAVE_WORDS.has(w) || (WITHDRAW_WORDS.has(w) && !lower.some((x) => FEES.has(x)))
  // "save more" is SaveMore, the supermarket.
  if (lower.some(moves) && !/\bsave\s+more\b/i.test(note)) {
    const out = comesOut(lower.join(" "))
    return entry(toSavings(amount, out || lower.some((w) => WITHDRAW_WORDS.has(w)), savingsNote(note, out), hidden))
  }
  if (lower.some((w) => REFUND_WORDS.has(w))) {
    const about = lower.filter((w) => !REFUND_WORDS.has(w)).join(" ")
    return entry({ amount, income: true, note, ...(about ? spentOn(about, amount) : { category: "other" as const }) })
  }
  // The learned guess can say income too, for a note that was income last time.
  const income = plus || isEarned(lower) || guess(note, amount) === "income"
  const read = entry({ amount, income, note, ...(income ? { category: "income" as const } : spentOn(note, amount)) })
  return (passed || rideOrPay(lower)) && !income ? { ...read, maybeIn: true } : read
}

/** A savings note without the words that only say it's about savings: "ipon para sa laptop" is "laptop". */
const savingsNote = (note: string, out = false) =>
  note
    .split(/\s+/)
    .filter((w) => {
      const word = wordsOf(w)[0] ?? ""
      return !SAVE_WORDS.has(word) && !WITHDRAW_WORDS.has(word) && !SAVING_FILLER.has(word) && !(out && OUT_WORDS.has(word))
    })
    .join(" ")

/** Money into savings, or out with `income`, for the goal the note names. */
function toSavings(amount: number, income: boolean, note: string, hidden: Hidden): Draft {
  const goal = note ? hidden.goalIn(note) : null
  return { amount, income, note, category: "savings", ...(goal ? { goal } : {}) }
}

const EARNS = /^(?:interest|tubo|dividends?)\b/
/**
 * Something savings paid for: "laptop 45000 from savings", "dinner 1200 split 3 from japan trip". What's left without the words
 * for savings is read as any line is, and what paid is added to it. Null when nothing was bought, or it didn't come from there.
 */
function readPaid(line: string, context: Inside): Reading | null {
  const { savings, hidden, people } = context
  const source = sourceIn(line, hidden)
  if (!source) return null
  const words = wordsOf(line)
  const found = takeAmount(line.split(" "), context.today)
  if (!found) return null
  const named = line.split(" ").find((w) => hidden.show(w) !== w) ?? ""
  const taken = (): Reading | null => (source.goal ? { kind: "entry", date: null, draft: { ...toSavings(found.amount, true, noteOf([named]), hidden), goal: source.goal } } : null)
  // Somebody's name is theirs first, and borrowing is never from a goal.
  const name = fold(hidden.show(named))
  const theirs = !source.said && (PERSONS.has(name) || people.some((p) => fold(p.name) === name) || /\b(?:borrow(?:ed)?|h(?:in)?iram|humiram)\b/.test(words.join(" ")))
  // A goal's name alone could be a person's, or a shop's. Then the line has to say that something was bought.
  const other = (): Reading => oneLine(hidden.show(line), { ...context, hidden: hideGoals("", NO_POTS) })
  if (onlyOut(words)) return words.some((w) => WITHDRAW_WORDS.has(w)) ? null : theirs ? other() : taken()
  const about = wordsOf(source.rest).filter((w) => !isAmount(w))
  if (about.every((w) => ACCOUNTS.has(w) || SAVE_WORDS.has(w) || w === "cash" || w === "to" || w === "sa")) {
    return theirs ? other() : taken()
  }
  if (source.said && EARNS.test(about.join(" "))) return { kind: "entry", date: null, draft: toSavings(found.amount, false, about.join(" "), hidden) }
  if (!source.said) {
    const plain = other()
    if (plain.kind !== "entry" || !isExpense(plain.draft) || plain.maybeIn || (plain.draft.people && isLoan(plain.draft))) return plain
  }
  const bought = readWords(source.rest.split(/\s+/), { ...context, guess: (note, amount) => (context.guess(note, amount) === "income" ? "other" : context.guess(note, amount)) })
  if (bought.kind !== "entry") return bought
  const { draft } = bought
  const part = source.part ? parseAmount(source.part) : null
  if (!isExpense(draft)) return source.said ? null : other()
  // Lending from savings is for whoever has it now, not for a goal that shares the name.
  const goal = source.goal ?? (isLoan(draft) ? null : hidden.goalIn(draft.note))
  return { kind: "entry", date: null, draft: { ...draft, ...paidFrom(draft.amount, goal, savings, !!source.goal), ...(part && part < draft.amount ? { covered: part } : {}) } }
}

/** From this much, money Tally can't place may well be money that came in. */
const WORTH_ASKING = 100_000

/** Who it went to: "bigay kay nanay", "sent to mama". "Nakuha kay ana" came from her. */
const WENT_OUT = /^(?!.*(?:uha|awi|olekta|collect(?:ed)?|[sn]ingil|galing|from)\b).*\b(?:(?:kay|kina|to) [a-z]|sent\b|gave\b|(?:bigay|binigyan) ko\b)/

/** Whether to offer that a line came in: its words leave it open, or it's a large amount for something Tally doesn't know. */
export const maybeIncome = ({ draft: d, maybeIn }: EntryReading, unknown: boolean) =>
  !!maybeIn || (unknown && isExpense(d) && d.category === "other" && !!d.note && !d.people && !d.parts && d.amount >= WORTH_ASKING && !WENT_OUT.test(fold(d.note)) && !NOT_PAY.test(fold(d.note)))

/** A number after one of these is a label, not a price: "shoes 1200, size 42". From ₱1,000 on it's a price: "iphone 15 case 500", "tv 15000". */
const LABELS = set(
  "size spf room table gate seat unit floor no number due batch part day level lot block for of owe owes split kkb hati by grade year section class chapter episode season volume version route top age edad iphone ipad ps playstation xbox galaxy samsung redmi realme windows tv bldg"
)
const isLabel = (word: string, amount: number) => amount < 100_000 && LABELS.has(word)
/** A number before one of these counts something: "gifts 500, 10 kids". */
const UNITS = set(
  "x pc pcs piece pieces piraso pack packs set sets pax kids people person persons tao katao guests friends heads items sticks bottles boxes bags tabs tablets kg kgs kilo kilos g grams mg oz ml l liter liters litro gallon gallons kwh nights days day weeks week months month years year hrs hours hour mins minutes am pm noon inch inches ft meters m km gb mb tb mbps pesos percent"
)
const isShop = (word: string) => /^(?:market|palengke|grocery|groceries|tindahan|pharmacy|botika|divisoria|sm|mall)$/.test(word) || MERCHANTS.has(word)
/** What people buy several of at each kind of shop. A ride, a bill and a movie are nowhere. */
const SELLS: Partial<Record<ExpenseId, string>> = { food: "food", groceries: "food groceries", shopping: "food groceries shopping", health: "health groceries" }
/** Few things cost less than this many pesos each: 12 eggs are over ₱60. */
const LEAST_EACH = 5

/**
 * Which of the words look like prices, going by what stands beside them. With `counts`, a number up to 100 that says how
 * many were bought at a shop isn't one: "puregold 12 eggs 110". Neither is which apartment: "apt 12 rent 5000".
 */
function prices(words: string[], today: string, counts = true): boolean[] {
  const isName = namedNumbers(words, today)
  const plain = words.map((w) => fold(w).replace(/[.,;]$/, ""))
  const amounts = words.map((w) => worth(w.replace(/^@/, "")) ?? 0)
  const price = amounts.map(
    (n, i) =>
      n >= 1000 && (!isName[i] || timesOf(words[i]) !== null) && !(i > 0 && (isLabel(plain[i - 1], n) || isMonthName(plain[i - 1]))) && !UNITS.has(plain[i + 1]) && !isMonthName(plain[i + 1] ?? "")
  )
  if (!counts) return price
  return price.map((is, i) => {
    if (!is) return is
    const next = price.indexOf(true, i + 1)
    const thing = canonical(plain[i + 1] ?? "")
    const kind = listed(plain.slice(i + 1, next < 0 ? undefined : next)) ?? "-"
    const shop = [1, 2].map((n) => canonical(plain.slice(Math.max(0, i - n), i).join(" "))).find(isShop)
    // Anything else after a shop was paid for apart: "7-eleven 20 jeep 100", "7-eleven 25 lunch 150".
    const counted = shop && SELLS[KNOWN.get(shop)!]?.includes(kind) && !isShop(thing) && !MEALS.split(", ").includes(thing)
    // A tablet or a candy is a peso or two. Past 30, a number by food or an apartment is more likely a price.
    const cheap = kind === "health" || thing === "candy"
    const most = cheap || kind === "shopping" || /^(?:egg|itlog)$/.test(thing) ? 10000 : 3000
    // What it would be a part of: the next price, or the one that opens the line in "500 puregold 12 eggs".
    const whole = amounts[next] ?? amounts[0]
    return amounts[i] > most || whole < amounts[i] * (cheap ? 1 : LEAST_EACH) || !(counted || /^(?:apt|apartment|condo|dorm)$/.test(plain[i - 1]))
  })
}

/** "8x10" and "36x75" are sizes as often as they're a price and how many. "30x2" isn't. */
const maybeSize = (word: string) => {
  const [a, b] = word.split(/x/i).map(Number)
  return timesOf(word) !== null && Math.max(a, b) <= 3 * Math.min(a, b)
}

/**
 * Prices left in a note, which count for nothing: the 90 of "lunch 150 with coffee 90 kanina". A count at a shop is named
 * too, because it could have been a price.
 */
export function pricesIn(note: string, today: string): string[] {
  const words = note.split(/\s+/)
  const price = prices(words, today, false)
  // A number that opens a note counts what comes next: "12 eggs". A real price has no more than six digits. A size ends what
  // it's the size of: "frame 8x10".
  return words
    .filter((w, i) => i > 0 && price[i] && (!maybeSize(w) || words[i + 1]) && /^(?:₱|php|p)?[1-9](?:\d{1,5}|\d{0,2},\d{3})(?:\.\d+)?(?:php|x\d+)?[,;]?$/i.test(w))
    .map((w) => w.replace(/[,;]$/, ""))
}

const hasWord = (piece: string[]) => piece.some((w) => /\p{L}/u.test(w))
/** Whether a price's words say what it was for: something on the word list, a fee or another cost, money for someone, or savings. */
function saysWhat(piece: string): boolean {
  const words = wordsOf(piece)
  const text = words.join(" ")
  return !!listed(words) || PERSONS.has(words[0]) || NOT_PAY.test(text) || WENT_OUT.test(text) || words.some((w) => FEES.has(w) || SAVE_WORDS.has(w))
}
/**
 * "lunch 150 coffee 90" cut after each price, "150 lunch 90 coffee" before each. The words as one piece when it isn't that,
 * or when a number has nothing of its own: "shopee 599 voucher 50", "meralco 210 kwh 2300".
 */
function runs(piece: string, today: string, says: (piece: string) => boolean): string[] {
  const words = piece.split(" ").filter((w) => !/^(?:₱|php|pesos?|\+)$/i.test(w)) // "+ coffee 90" would read as money in
  const price = prices(words, today)
  const out: string[][] = [[]]
  const last = !!price.at(-1)
  if (words.some((w) => /^(?:x\d*|\d+x|each|ea|apiece)$/i.test(w) || maybeSize(w)) || (!last && !price[0])) return [piece]
  words.forEach((w, i) => {
    if (!last && price[i] && i) out.push([])
    out.at(-1)!.push(w)
    if (last && price[i] && hasWord(out.at(-1)!) && i < words.length - 1) out.push([])
  })
  // One price in each, and something it was for: "350 pen 20" says neither.
  const cut = out.map((p) => p.join(" "))
  return out.every((p, i) => prices(p, today).filter(Boolean).length === 1 && says(cut[i])) ? cut : [piece]
}

const TOTAL = /^(?:grand\s+|sub[\s-]*)?total\b/i
/** How a thing was paid, or what came off its price: "grocery 850, paid 1000, change 150". */
const PAYING = /^(?:paid|cash|change|sukli|voucher|discount|less|tawad)$/

const JOINED = /[,;]\s+|\s+(?:and|at|tsaka|saka|pati|plus|\+)\s+/i

/** "transfer 500 from savings to japan trip": one entry out and one in, or null. */
function movedBetween(words: string[], { hidden, today, savings }: Inside): EntryReading[] | null {
  const move = moveIn(words.join(" "), hidden)
  const found = move && takeAmount(words, today)
  if (!found) return null
  const name = (id: string | null) => (id ? savings.goals.find((g) => g.goal.id === id)!.goal.name.toLowerCase() : "")
  const entry = (income: boolean, goal: string | null): EntryReading => ({
    kind: "entry",
    date: null,
    draft: { amount: found.amount, income, note: name(goal), category: "savings", ...(goal ? { goal } : {}) },
  })
  return [entry(true, move.from), entry(false, move.to)]
}

/** "save 500 laptop, 300 japan": one saving for each goal. Null unless every piece names its own. */
function forEachGoal(words: string[], context: Inside): EntryReading[] | null {
  if (!context.savings.goals.length || !SAVE_WORDS.has(fold(words[0] ?? ""))) return null
  const pieces = words
    .slice(1)
    .join(" ")
    .split(JOINED)
    .flatMap((p) => runs(p, context.today, () => true))
  const readings = pieces.map((p) => oneLine(`save ${p}`, context)).filter((r): r is EntryReading => r.kind === "entry" && r.draft.category === "savings" && !r.draft.income && !!r.draft.goal)
  return pieces.length > 1 && new Set(readings.map((r) => r.draft.goal)).size === pieces.length ? readings : null
}

/**
 * The things a line says when it's several, each read by itself. Null unless every piece is words with a price, all on the
 * same side, so "gifts 500, 10 kids" and "fish and chips 200" stay one.
 */
function readPieces(words: string[], context: Inside): (EntryReading | LaterReading)[] | null {
  if (words.some((w) => w.includes(":"))) return null
  const saved = movedBetween(words, context) ?? forEachGoal(words, context)
  if (saved) return saved
  const about = (p: string[]) => fold(p.filter((w) => !isAmount(w) && w !== "=").join(" "))
  const isTotal = (p: string[]) => TOTAL.exec(about(p))?.[0] === about(p)
  // Money that came in and loans say what they are in too many ways for a list, so the piece is read.
  const says = (p: string) => {
    if (saysWhat(p) || isTotal(p.split(" "))) return true
    const read = oneLine(p, context)
    return read.kind === "entry" && (read.draft.income || isLoan(read.draft))
  }
  for (const between of [JOINED, /[,;]\s+/]) {
    const all = words
      .join(" ")
      // "shopee 599, voucher 50, grab 180": the voucher is part of the first.
      .replace(/[,;] (?=(?:senior |pwd )?(?:voucher|discount|less|tawad) \S*\d)/gi, " ")
      .split(between)
      .flatMap((p) => runs(p, context.today, says))
      .map((p) => eachPrice(p.split(" ")))
    const total = all.find(isTotal)
    const pieces = all.filter((p) => !isTotal(p))
    // Each piece may name its own day: "lunch 150 kahapon, coffee 90".
    const bare = pieces.map((p) => {
      const { words } = takeDate(p, context.today, isAmount, true)
      return sourceIn(words.join(" "), context.hidden)?.rest.split(" ") ?? words
    })
    const priceLast = bare.every((p) => p.length > 1 && isAmount(p[p.length - 1]) && !isLabel(fold(p[p.length - 2]), worth(p[p.length - 1])!))
    const priceFirst = bare.every((p) => p.length > 1 && isAmount(p[0]) && !isAmount(p[p.length - 1]))
    if (pieces.length < 2 || (!priceLast && !priceFirst)) continue
    // "dinner 1200, ana 400": a share of the dinner, not something else bought.
    const met = (p: string[]) => context.people.some((k) => k.name && fold(k.name) === about(p))
    if (pieces.some((p, i) => met(p) || (i && PAYING.test(about(p))))) return null
    let { savings } = context
    const readings = pieces.map((p) => {
      const read = oneLine(p.join(" "), { ...context, savings })
      if (read.kind === "entry") savings = after(savings, read.draft)
      return read
    })
    if (!readings.every((r): r is EntryReading | LaterReading => r.kind === "entry" || r.kind === "later")) continue
    // A total only says again what the others come to. One that doesn't add up is for the line to show.
    if (total && !total.some((w) => worth(w) === readings.reduce((n, r) => n + r.draft.amount, 0))) return null
    // "lunch 150, utang ni ana 500" is two things. "Dinner 1200, ana owes me 400" is her share, and the 300 of "lent ana 500,
    // ben 300" is lent as well.
    const said = pieces.map((p) => p.join(" "))
    const alone = ({ draft: d }: { draft: Draft }, i: number) => !/\bowes?\b/i.test(said[i]) && (d.income || isLoan(d) || !d.people)
    if (readings.every(alone) && (!readings.some((r) => isLoan(r.draft)) || said.every(says))) return readings
  }
  return null
}

/**
 * Several entries typed on one line: "lunch 150, coffee 90", "jeep 13 tricycle 20". A date at either end is for all of
 * them, and one inside a piece is for that piece. Null when it's one entry, or when any of it is for a day ahead.
 */
export const readMany = (text: string, context: Context): EntryReading[] | null => reading(text, context, several)

function several(text: string, context: Inside): EntryReading[] | null {
  const { words, date } = takeDate(split(text), context.today, isAmount, true)
  const pieces = date && date > context.today ? null : readPieces(words, context)
  return pieces?.every((r): r is EntryReading => r.kind === "entry") ? pieces.map((r) => ({ ...r, date: r.date ?? date })) : null
}

/**
 * Several lines at once, as pasted from a chat or a note. A line that is only a date says the day of the ones after it.
 * Bullets and numbering come off. Totals, and lines that aren't entries, are left out and counted.
 */
export function readLines(text: string, context: Context) {
  const readings: EntryReading[] = []
  let day: string | null = null
  let skipped = 0
  let { savings } = context
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const heading = readDate(line.replace(/[\s:–—-]+$/, ""), context.today, true)
    if (heading) {
      day = heading
      continue
    }
    const said = line.replace(/^\s*([-•*]|\d{1,2}[.)])\s+/, "")
    for (const read of TOTAL.test(line.trim()) ? [null] : (readMany(said, { ...context, savings }) ?? [readLine(said, { ...context, savings })])) {
      // What's under a day still to come hasn't been spent.
      if (read?.kind === "entry" && (read.date ?? day ?? "") <= context.today) {
        readings.push({ ...read, date: read.date ?? day })
        savings = savings && after(savings, read.draft)
      } else skipped++
    }
  }
  return { readings, skipped }
}
