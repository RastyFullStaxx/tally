// Reading a typed line: "jollibee 245" is ₱245 of Food. A plain line stays plain: the largest number is the amount, the
// other words are the note. A few exact patterns mean more (splits, people, savings, dates, a real balance), and a line
// that doesn't fully match one is read as an ordinary line. Pure, so `npm test` runs it under plain Node.
import { BUILT_IN, filedUnder, type Categories } from "./categories.ts"
import { longDate } from "./dates.ts"
import { isExpense, isLoan, othersShare, type Entry, type ExpenseId, type Part } from "./model.ts"
import { capitalize, formatPeso } from "./format.ts"
import { NO_POTS, SAVE_WORDS, TAKING, WITHDRAW_WORDS, after, comesOut, hideGoals, holdSources, moveIn, onlyOut, paidFrom, putInto, sourceIn, type Hidden, type Pots } from "./goal-line.ts"
import { PAID, PERSONS, readPeople, takeSplit, type Known } from "./people-line.ts"
import { TURNS, isMonthName, readDate, readHeading, takeDate } from "./when.ts"
import { ACCOUNTS, KNOWN, MARKETS, MERCHANTS, UNCOUNTED, canonical, fold, wordsOf } from "./words.ts"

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
const PAY_WORDS = set("salary sweldo suweldo sahod sumahod nagsahod sumweldo payroll paycheck paycheque wage wages pension bonus incentive incentives honorarium")
/**
 * Costs that sound like pay, and help you gave: "sss pension contribution", "raket materials", "ayuda sa pamilya". Pay is
 * still pay when the line says what was taken out of it or wasn't: "salary after tax", "sahod bawas sss loan". "Bawas sa
 * sahod loan" is the loan.
 */
const NOT_PAY =
  /(?<!\b(?:after|before|less|minus|net|no|walang|with|(?:bawas|nabawasan|kaltas|kinaltasan)(?! sa (?:sahod|salary|su?weldo)))\b.*)\b(?:pension plan|contributions?|premium|tax(?![ -]free)|loan|hulog|materials|gastos|puhunan|supplies|expenses|deductions?)\b(?!.* net\b)|^ayuda (?:sa|ng) (?:mga )?(?:pamilya|tropa|kapitbahay|kapatid)\b/
const NAMED_PAY =
  /^(?:(?:i|will|to|just|finally) )*(?:get|getting|got) paid\b|\b(?:1[34]th month|(?:holiday|overtime|ot|final|separation|hazard|maternity) pay|back ?pay|night diff(?:erential)?|talent fee|(?:sss|gsis|sickness|maternity|unemployment|retirement|disability) benefits?)\b/
// These count as the first word, unless the line goes on to say what was bought: "raket 3000", but not "raket lunch 150".
const INCOME_WORDS = set("income allowance commission freelance raket sideline ayuda stipend dividend dividends winnings kita")
// Paydays and earnings that are also everyday words: only with nothing else but these. "Payday lunch 500" is lunch.
const ALONE = set("payday kinsenas katapusan akinse kita")
const BESIDE = set(
  "ko namin ngayon ngayong today kanina minus less sa ng ang na my the this for work office tindahan store shop negosyo business grab angkas joyride lalamove foodpanda pasada byahe biyahe online"
)
const SOLD = set("sold nagbenta nagbebenta ibinenta benta nabenta naibenta binenta nakabenta")
const WON = set("nanalo napanalunan panalo won")
const RECEIVED = set("received natanggap nakatanggap tinanggap napamaskuhan namasko kumita kinita")
// Somebody else's pay: "sweldo ni yaya", "driver salary".
const PAID_TO = set("to kay ni kina nina para mga yaya kasambahay katulong maid nanny helper driver tauhan staff employee employees workers labandera karpintero")
const PAYERS = set("boss amo client customer company employer work")
const REFUND_WORDS = set("refund refunded cashback")
const GAVE_BACK = set("returned nireturn binalik ibinalik sinoli sinauli isinauli")
const OUT_WORDS = set(`${TAKING} out of ako`)
// Joining words left out of a savings note: "2000 to savings" needs none, "ipon para sa laptop" is "laptop".
const SAVING_FILLER = set("to into in from for my the put move moved transfer transferred add added deposit deposited sa para ng ang yung nag mag ko ako galing hulog naghulog")
/** Paluwagan is money your group holds for you: put aside each turn, and yours again when your turn to collect comes. */
const COLLECTED = set("sahod sumahod sweldo suweldo nakuha nakukuha kuha kinuha natanggap nakatanggap tinanggap tanggap received payout collected turn")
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
function ownMoney(said: string[]): string | null {
  const words = said.map((w) => w.replace(/^nag-?(?=cash)/, ""))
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

/** "atm 1000 fee 18" without the 1000: only the fee was spent. Null when the money went to somebody or something else. */
function onlyFee(words: string[]): string[] | null {
  const fee = words.findIndex((w, i) => FEES.has(fold(w)) && parseAmount(words[i + 1] ?? "") !== null)
  const moved = words.slice(0, Math.max(0, fee)).filter((w) => !isAmount(w))
  const said = moved.map(fold)
  // "Lunch 150 withdrawal fee 18" is a lunch as well.
  return moved.length && moved.length < fee && (ownMoney(said) || (said.some((w) => WITHDRAW_WORDS.has(w)) && !listed(said))) ? [...moved, ...words.slice(fee)] : null
}

/** A line about money that never was yours to log, or null. */
function nothingToLog(words: string[]): string | null {
  const text = words.join(" ")
  if (/\b(?:ni)?libre (?:ako|kami|tayo)\b|\blibre ni\b|\btreated (?:me|us)\b/.test(text) && !words.includes("ko") && words[0] !== "i") return "It cost you nothing, so there's nothing to log"
  return words[0] === "sukli" && !words.includes("kulang") ? "Change from what you paid, so there's nothing to log" : null
}

/** How to write something taken back to the shop, or null. */
function refundHint(words: string[]): string | null {
  // "Sinoli ni ana" is hers to settle, whatever else is named.
  if (/\b(?:ni|si|kay)\b/.test(words.join(" "))) return null
  const shop = words.find((w) => MARKETS.has(canonical(w)) || KNOWN.get(canonical(w)) === "shopping")
  return shop && words.some((w) => GAVE_BACK.has(w)) && !words.some((w) => FEES.has(w)) ? `For money back, type refund: refund 500 ${shop}` : null
}

/** Why an amount is nothing to log, or null. */
function stopOf({ rest, plus }: Pick<Found, "rest" | "plus">): string | null {
  const words = wordsOf(noteOf(rest))
  return plus ? null : (ownMoney(words) ?? nothingToLog(words))
}

/** The longest phrase Tally knows among these words, in the list's spelling. */
function thingIn(words: string[]): string {
  for (const n of [3, 2, 1]) {
    for (let i = 0; i + n <= words.length; i++) {
      const name = canonical(words.slice(i, i + n).join(" "))
      if (KNOWN.has(name)) return name
    }
  }
  return ""
}
const listed = (words: string[]): ExpenseId | undefined => KNOWN.get(thingIn(words))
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
    .replace(/^[+&–—:=-]+\s+|^\+/, "")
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

/** `gap` is where in the rest the amount stood. */
type Found = { amount: number; rest: string[]; gap: number; plus: boolean }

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
  const kept = (_: string, i: number) => i !== at && !money(i)
  return { amount, rest: words.filter(kept), gap: words.slice(0, at).filter(kept).length, plus: words[at].startsWith("+") || /^\+(?!\d)/.test(words[0]) }
}

/** A number typed in a way Tally can't read, bigger than the amount it did find: "coffee -120 dec 3" isn't ₱3. */
const misread = (words: string[], amount: number) => words.some((w) => /^(-₱?\d[\d,.]*|\d+,\d{1,2})$/.test(w) && Number(w.replace(/[^\d.]/g, "")) * 100 > amount)

/** Typed words, cut at 200 characters: a long run of dots makes the patterns crawl, and this runs on every key. */
const split = (text: string) =>
  text
    .trim()
    // "120 + 80" and "2 x 180" are one amount, like "120+80" and "2x180". The 2 of "lunch 150 + 2 coffee 180" is how many, but
    // the second 13 of "jeep 13 + 13 lunch 85" is a fare again.
    .replace(/(\d) \+ (?=(\d[^\s,;]*)((?: [^\d\s+][^\s,;]*)+) [@₱p]*\d|\d)/gi, (all, digit: string, many: string | undefined, of: string, at: number, line: string) => {
      const counts = many && !isMonthName(wordsOf(of)[0]) && !line.slice(0, at + 1).endsWith(` ${many}`) && (worth(many) ?? 0) <= Math.max(9, countOf(thingIn(wordsOf(of))).most) * 100
      return counts ? all : `${digit}+`
    })
    // How long an installment goes on isn't how many you paid today: "home credit 1250 x 12", "tv 2500x6 months".
    .replace(/(^|\s)(\d[\d,.]*)( x ?|x)(\d[\d,.]*)(?=\s|$)( (?:mos?|months?|buwan)\b)?/gi, (all, before: string, a: string, _x: string, b: string, months = "", _at: number, line: string) =>
      !timesOf(`${a}x${b}`) ? all : months || TURNS.test(line) ? `${before}${a} x ${b}${months}` : `${before}${a}x${b}`
    )
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.slice(0, 200))

const QUANTITY = /^(\d{1,3})(x|pcs?)?$/i
const WEIGHT = /^(\d{1,3}(?:\.\d{1,2})?|[13]\/[24]) ?(?:(k(?:g|gs|ilos?|ls?))|l|lit(?:ers?|res?|ros?))$/i
const FUEL = /^(?:gas|gasolina|diesel|unleaded|premium|krudo|petron|shell|caltex)$/i
/** More than this for something by the kilo is a sack at its own price: "rice 25kg @ 1250". */
const MOST_BY_WEIGHT = 10_000_00

/** How many kilos, or liters of fuel, a price each is for: "2kg", "1.5 kilo", "1/2 kg". A liter of anything else is a bottle. */
function weighed(words: string[]): number | null {
  const fuel = words.some((w) => FUEL.test(w))
  const found = words.flatMap((w, i) => {
    const [, many, kilos] = WEIGHT.exec(w) ?? WEIGHT.exec(`${w} ${words[i + 1] ?? ""}`) ?? []
    return many && (kilos || fuel) ? [many.includes("/") ? +many[0] / +many[2] : +many] : []
  })
  return found.length === 1 ? found[0] : null
}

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
  // and after the price only when it's also the smaller of the two. After "each" it's how many only right beside it: the 25 of
  // "siomai 30 each with coke 25" is about the coke.
  const quantities = rest.flatMap((w, i) => {
    const [, many, pcs] = QUANTITY.exec(w) ?? []
    const near = line[at][0] === "@" ? +many < 100 && (i < at || +many * 100 < price) : i <= at + 1 || !at
    return many && (pcs || /^pcs?$/i.test(rest[i + 1]) || near) ? +many : []
  })
  const many = quantities[0]
  // With a bigger amount there, the price of one is only a detail.
  if (!quantities.length && rest.some((w) => (parseAmount(w) ?? 0) > price)) return words
  const weight = line[at][0] === "@" && quantities.length < 2 ? weighed(rest) : null
  if (weight && (!many || many === weight)) {
    const all = Math.round(price * weight)
    return line.map((w, i) => (i === at ? String((all > MOST_BY_WEIGHT ? price : all) / 100) : w))
  }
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
    .flatMap((p) => runs(p, today, (one) => saysWhat(one) || !!namedCategory(about(one.split(" ")), categories)))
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

/** A ride right after a job is as often what it cost as where it was earned: "raket grab 150". Interest from a bank came in, or was charged. */
const eitherWay = (words: string[]) =>
  (/^(?:raket|sideline|freelance)$/.test(words[0]) && MERCHANTS.get(canonical(words[1] ?? "")) === "transport") || (words.includes("interest") && words.some((w) => ACCOUNTS.has(w)) && !listed(words))

/** Whether a note says money came in for you. */
function isEarned(words: string[]) {
  const text = words.join(" ")
  const at = words[0] === "i" || words[0] === "just" ? 1 : 0
  const first = words[at]
  if (RECEIVED.has(first)) return !words.includes("si")
  if (WON.has(first)) return !/^won tons?\b/.test(text) && !words.includes("si")
  // "sold old phone", "phone sold". Not "sold out", and not what someone sold to you.
  if (SOLD.has(first) || SOLD.has(words.at(-1)!)) return words[at + 1] !== "out" && !words.some((w) => /^(?:ni|si|me|us|sakin|saken|akin)$/.test(w))
  // "sahod kay boss" is from the boss, and "sahod kay ate linda" is for her.
  if (words.some((w, i) => PAID_TO.has(w) && !PAYERS.has(words[i + 1]))) return false
  if (NOT_PAY.test(text) || eitherWay(words)) return false
  // A plan with an insurer is a bill too, whatever it's for: "st peter pension". The SSS pays one out.
  if (words.includes("pension") && !words.includes("sss") && listed(words) === "bills") return false
  // "rent from salary" says what paid for it. "Half from salary" is still the salary.
  const paidFrom = /^(?!(?:pera|cash|money|half|kalahati|natira|tira)(?: ko| na)* (?:from|galing)\b).+ (?:from|galing sa) (?:my |the )?(?:salary|su?weldo|sahod|bonus|pension)\b/.test(text)
  if (words.some((w) => PAY_WORDS.has(w)) && !/\bpension (?:house|haus|inn)\b/.test(text) && !paidFrom) return true
  if (NAMED_PAY.test(text) || / income$/.test(text) || (words.some((w) => ALONE.has(w)) && words.every((w) => ALONE.has(w) || BESIDE.has(w)))) return true
  // Where it was earned isn't what it bought: "raket sa kasal", "commission shopee".
  const bought = words.some((w, i) => i > 0 && KNOWN.has(canonical(w)) && !MERCHANTS.has(canonical(w)) && !/^(?:from|sa|ng|galing)$/.test(words[i - 1]))
  // "Kita" is meeting somebody too: "kita ana", "kita sa mall with friends", "kita sa jollibee".
  const met = words[0] === "kita" && (!BESIDE.has(words[1]) || words.some((w) => /^(?:kami|tayo|with|mall|sm)$/.test(w) || PERSONS.has(w)) || /^(?:food|leisure)$/.test(listed(words) ?? ""))
  // "Allowance ng kapatid" is what a brother gets.
  return INCOME_WORDS.has(words[0]) && !words.some((w, i) => w === "for" || (w === "ng" && PERSONS.has(words[i + 1]))) && !met && !bought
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

/** Spending with nobody else in it, all of it from what you have now. */
const isPlain = (d: Draft) => isExpense(d) && !d.people && !d.parts && d.goal === undefined
/**
 * Whether money goes on the first of the days its line names: what a trip cost, and plain spending for days ahead. A week's
 * pay, a bill or a loan is only for those days, and moves when it's written down.
 */
const isStay = (d: Draft, date: string, today: string) => (date > today ? isPlain(d) && d.category !== "bills" : isExpense(d) && d.category === "leisure")

/** Reads one typed line. `guess` picks an expense's category: the learned model in the app, the word list by default. */
export const readLine = (text: string, context: Context): Reading => reading(text, context, (line, inside) => [oneLine(line, inside)])![0]

function oneLine(text: string, context: Inside): Reading {
  const { today } = context
  const typed = split(text)
  if (!typed.some(isAmount) && !typed.some((w) => /^(?:@|tig-?)\d/i.test(w))) return readBalance(typed) ?? { kind: "hint", text: missingAmountHint(typed.join(" ")) }
  const { words, date: day, said, period } = takeDate(typed, today, isAmount)
  const read = readWords(eachPrice(words), context)
  if (read.kind === "hint") return read
  const noted = (draft: Draft, by = " "): Draft => ({ ...draft, note: `${draft.note}${by}${said}`.trim() })
  const pieces = day ? readPieces(words, context) : null
  const date = day && (!period || [read, ...(pieces ?? [])].some((r) => r.kind === "entry" && isStay(r.draft, day, today))) ? day : null
  if (!date) return period && read.kind === "entry" ? { ...read, draft: noted(read.draft) } : read
  // Only one thing can be kept for a day ahead, and the others may be for today.
  const later = date > today ? date : pieces?.find((r) => r.kind === "later")?.date
  if (pieces && later) return { kind: "hint", text: `Write each thing for ${longDate(later)} on its own line` }
  if (date <= today) return read.kind === "entry" ? { ...read, draft: period ? noted(read.draft) : read.draft, date } : read
  // "Paid rent dec 15", "lent ana 500 due jan 5": the day ahead is what it was for, or when it comes back. It's part of the note.
  const lower = wordsOf(typed.join(" ")).join(" ")
  if (read.kind === "entry" && (HAPPENED.test(lower) || (isLoan(read.draft) && DUE.test(lower)))) return { ...read, draft: noted(read.draft) }
  // A day ahead. Only plain spending can be kept for it: the rest is written down when it happens, what savings will pay too.
  // The days of a stay are what it's for, so that "hotel for dec 20 to dec 22 6000" pays it on any day.
  if (read.kind === "entry" && isPlain(read.draft))
    return read.draft.note ? { kind: "later", draft: period ? noted(read.draft, " for ") : read.draft, date } : { kind: "hint", text: "Say what it's for, like dentist dec 18 1500" }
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

  const fee = onlyFee(words)
  if (fee) return readWords(fee, context)

  const found = takeAmount(words, today)
  if (!found) return hint(missingAmountHint(line))
  const { amount } = found
  if (misread(words, amount)) return hint(missingAmountHint(line))
  const note = noteOf(found.rest)
  const lower = wordsOf(note)
  const stop = stopOf(found) ?? (found.plus ? null : refundHint(lower))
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

  const plus = (found.plus ||= RECEIVED.has(lower[0]) && !lower.includes("si"))
  const passed = found.rest.length ? readPeople(found, note, people) : null
  if (passed && passed !== "maybe") return "hint" in passed ? hint(passed.hint) : entry(passed)

  const moves = (w: string) => SAVE_WORDS.has(w) || (WITHDRAW_WORDS.has(w) && !lower.some((x) => FEES.has(x)))
  // "save more" is SaveMore, the supermarket, and an alkansya has to be bought first: "shopee alkansya", "gift alkansya".
  const shop = thingIn(lower)
  const bought =
    /\bsave more\b|\b(?:bought|bili|bumili|binili|gift|regalo)\b.*\balkansya\b/.test(lower.join(" ")) ||
    (lower.includes("alkansya") && (MARKETS.has(shop) || shop === "divisoria" || MERCHANTS.get(shop) === "shopping"))
  if (lower.some(moves) && !bought) {
    const out = comesOut(lower)
    return entry(toSavings(amount, out || lower.some((w) => WITHDRAW_WORDS.has(w)), savingsNote(note, out), hidden))
  }
  if (lower.some((w) => REFUND_WORDS.has(w))) {
    const about = lower.filter((w) => !REFUND_WORDS.has(w)).join(" ")
    return entry({ amount, income: true, note, ...(about ? spentOn(about, amount) : { category: "other" as const }) })
  }
  // The learned guess can say income too, for a note that was income last time.
  const income = plus || isEarned(lower) || guess(note, amount) === "income"
  const read = entry({ amount, income, note, ...(income ? { category: "income" as const } : spentOn(note, amount)) })
  return (passed || eitherWay(lower)) && !income ? { ...read, maybeIn: true } : read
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

/** Who it went to: "bigay kay nanay", "sent to mama". "Nakuha kay ana" came from her, and "nov 16 to nov 30" is nobody. */
const WENT_OUT = /^(?!.*(?:uha|awi|olekta|collect(?:ed)?|[sn]ingil|galing|from)\b).*\b(?:(?:kay|kina|(?<!\d )to) [a-z]|sent\b|gave\b|(?:bigay|binigyan) ko\b)/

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
/**
 * How many of a thing are bought at once at the most, and the least that one costs in pesos. Nobody counts lunches, rides or
 * haircuts. Few things cost under ₱5, but a tablet or a candy is a peso or two. Past 30, a number by food is more likely a price.
 */
function countOf(name: string): { most: number; least: number } {
  const kind = KNOWN.get(name) ?? ""
  if (!/^(?:food|groceries|shopping|health)$/.test(kind) || UNCOUNTED.has(name) || isShop(name)) return { most: 0, least: 0 }
  const cheap = kind === "health" || name === "candy"
  return { most: cheap || kind === "shopping" || /^(?:egg|itlog)$/.test(name) ? 100 : 30, least: cheap ? 1 : 5 }
}
/** Holds "30 each" and "900 split 3" together as one price while a line is cut. */
const HELD = "\u00a0"

/**
 * Which of the words look like prices, going by what stands beside them. With `counts`, a number that says how many were
 * bought isn't one: "puregold 12 eggs 110", or "10 pandesal 30 kape 25", where every price comes last. Neither is which
 * apartment: "apt 12 rent 5000".
 */
function prices(words: string[], today: string, counts = true): boolean[] {
  const isName = namedNumbers(words, today)
  const plain = words.map((w) => fold(w).replace(/[.,;]$/, ""))
  const each = words.map((w) => w.includes(HELD))
  const amounts = words.map((w) => worth(w.replace(/^@/, "").split(HELD)[0]) ?? 0)
  const price = amounts.map(
    (n, i) =>
      n >= (each[i] ? 1 : 1000) &&
      (!isName[i] || timesOf(words[i]) !== null) &&
      !(i > 0 && isLabel(plain[i - 1], n)) &&
      !UNITS.has(plain[i + 1]) &&
      // "dec 20", but not "kuya jun 300".
      !(n <= 3100 && (isMonthName(plain[i - 1] ?? "") || isMonthName(plain[i + 1] ?? "")))
  )
  if (!counts) return price
  return price.map((is, i) => {
    if (!is) return is
    const next = price.indexOf(true, i + 1)
    // In "2 siomai 40 10 fries 90" a price has ended the thing before, so the next number can only open the one after.
    const opens = price.at(-1) && next > i + 1 && (!i || price[i - 1])
    if (opens && each[next]) return amounts[i] > 10000
    const name = thingIn(plain.slice(i + 1, next < 0 ? undefined : next))
    const shop = [1, 2].map((n) => canonical(plain.slice(Math.max(0, i - n), i).join(" "))).find(isShop)
    // Anything a shop doesn't sell was paid for apart: "7-eleven 20 jeep 100", "7-eleven 25 lunch 150".
    const sold = shop && SELLS[KNOWN.get(shop)!]?.includes(KNOWN.get(name) ?? "-")
    const { most, least } = opens || sold ? countOf(name) : /^(?:apt|apartment|condo|dorm)$/.test(plain[i - 1]) ? { most: 30, least: 5 } : { most: 0, least: 0 }
    // What it would be a part of: the next price, or the one that opens the line in "500 puregold 12 eggs".
    const whole = amounts[next] ?? amounts[0]
    return amounts[i] > most * 100 || whole < amounts[i] * (opens ? 1 : least)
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

/** The words with a day that follows a price held to it: "lunch 120 dec 15 coffee 90". */
function withDays(words: string[], today: string): string[] {
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const n = isAmount(words[i]) ? [3, 2, 1].find((n) => i + n < words.length - 1 && readDate(words.slice(i + 1, i + 1 + n).join(" "), today, true)) : 0
    out.push(words.slice(i, i + 1 + (n ?? 0)).join(HELD))
    i += n ?? 0
  }
  return out
}
/** How a price was shared, or what paid for it, tied to it. */
const TAIL = new RegExp(`${HELD}(?:split|hati|kkb|from|out|galing|paid|bayad)${HELD}.*$`, "i")
const hasWord = (piece: string[]) => piece.some((w) => /\p{L}/u.test(w) && !w.includes(HELD))
/** Whether a price's words say what it was for: something on the word list, a fee or another cost, money for someone, or savings. */
function saysWhat(piece: string): boolean {
  const words = wordsOf(piece)
  const text = words.join(" ")
  return (
    !!listed(words) ||
    PERSONS.has(words[0]) ||
    /^(?:bumili|binili|bili|bought)$/.test(words[0]) ||
    NOT_PAY.test(text) ||
    WENT_OUT.test(text) ||
    words.some((w) => FEES.has(w) || SAVE_WORDS.has(w) || w === "paluwagan")
  )
}
/** How a thing was paid, or what came off its price: "grocery 850, paid 1000, change 150". With more said, it's something else. */
const PAYING = /^(?:my )?(?:paid|cash|change|sukli|voucher|discount|less|tawad|share|down ?payment|dp|net)$/
/** What came off the price before it. */
const OFF = /^(?:(?:senior|pwd) )?(?:voucher|discount|less|tawad)\b/i
/**
 * "lunch 150 coffee 90" cut after each price, "150 lunch 90 coffee" before each. The words as one piece when it isn't that,
 * or when a number has nothing of its own: "shopee 599 voucher 50", "meralco 210 kwh 2300". In a longer list one word in three
 * may be new to Tally: "ulam 80 kanin 15 zzqx 20". A day right after a price is that one's, unless the line `opened` with one.
 * What shared or paid for the last price did so for all of them, when it's said only there: "dinner 900 drinks 300 split 3".
 */
function runs(piece: string, today: string, says: (piece: string) => boolean, opened = false): string[] {
  const typed = holdSources(piece, HELD)
    .replace(/(\d\S*) (each|ea|apiece|(?:split|hati|kkb)(?: (?:by|sa|in|into))? \d{1,2}(?: ways?)?)(?= |$)/gi, (_, n: string, said: string) => `${n} ${said}`.replaceAll(" ", HELD))
    .split(" ")
    .filter((w) => !/^(?:₱|php|pesos?|\+)$/i.test(w)) // "+ coffee 90" would read as money in
  const words = opened ? typed : withDays(typed, today)
  const price = prices(words, today)
  const out: string[][] = [[]]
  const last = !!price.at(-1)
  if (words.some((w) => /^(?:x\d*|\d+x|each|ea|apiece)$/i.test(w) || maybeSize(w)) || (!last && !price[0])) return [piece]
  words.forEach((w, i) => {
    if (!last && price[i] && i) out.push([])
    out.at(-1)!.push(w)
    if (last && price[i] && hasWord(out.at(-1)!) && i < words.length - 1) out.push([])
  })
  if (out.length < 2) return [piece]
  // One price in each, and something it was for: "350 pen 20" says neither. A split belongs to what came before it.
  const [tail, ...others] = out.map((p) => (last ? (TAIL.exec(p.at(-1)!)?.[0] ?? "") : "")).reverse()
  const cut = out.map((p, i) => `${p.join(" ")}${tail && i < out.length - 1 && !others.some(Boolean) ? tail : ""}`.replaceAll(HELD, " "))
  if (out.some((p) => prices(p, today).filter(Boolean).length !== 1 || /^(?:split|hati|kkb)$/i.test(p[0]))) return [piece]
  if (cut.filter((p) => !OFF.test(p) && !says(p)).length * 3 > out.length) return [piece]
  // What came off is from the price before it, or from the first when it's more than that: "lazada 899 shipping 38 less 100".
  const worthOf = (p: string) => takeAmount(p.split(" "), today)?.amount ?? 0
  const whole = cut.reduce<string[]>((all, p) => {
    if (!all.length || !OFF.test(p)) return [...all, p]
    const from = worthOf(p) > worthOf(all.at(-1)!) ? 0 : all.length - 1
    return all.map((one, i) => (i === from ? `${one} ${p}` : one))
  }, [])
  return whole.length > 1 ? whole : [piece]
}

const TOTAL = /^(?:grand\s+|sub[\s-]*)?total\b/i

/** What a line says once its amounts are out. */
const about = (words: string[]) => fold(words.filter((w) => !isAmount(w) && w !== "=").join(" "))
/** Nothing but the total: "total 245", "115 total". */
const isTotal = (words: string[]) => TOTAL.exec(about(words))?.[0] === about(words)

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

/** "sahod 18000, rent 8000, save 2000 laptop": what's put aside from the pay is one more thing, and not all of it. */
function paidAndSaved(words: string[], context: Inside): (EntryReading | LaterReading)[] | null {
  const at = words.findIndex((w, i) => i > 0 && SAVE_WORDS.has(fold(w)))
  if (at < 0 || comesOut(wordsOf(words.join(" ")))) return null
  const [came, kept] = [words.slice(0, at), words.slice(at)].map((part) => {
    const said = part.join(" ").replace(/[,;]$/, "").split(" ")
    return readPieces(said, context) ?? [oneLine(said.join(" "), context)]
  })
  const isRead = (r: Reading): r is EntryReading | LaterReading => r.kind === "entry" || r.kind === "later"
  if (!came.every(isRead) || !kept.every(isRead) || kept[0].draft.category !== "savings") return null
  const [{ draft: pay }] = came
  return pay.income && pay.category === "income" && !pay.people && !pricesIn(`- ${pay.note}`, context.today).length ? [...came, ...kept] : null
}

/**
 * The things a line says when it's several, each read by itself. Null unless every piece is words with a price, all on the
 * same side, so "gifts 500, 10 kids" and "fish and chips 200" stay one.
 */
function readPieces(words: string[], context: Inside, opened = false): (EntryReading | LaterReading)[] | null {
  if (words.some((w) => w.includes(":"))) return null
  const saved = movedBetween(words, context) ?? forEachGoal(words, context) ?? paidAndSaved(words, context)
  if (saved) return saved
  // Money that came in and loans say what they are in too many ways for a list, so the piece is read. Once: it's asked again.
  const heard = new Map<string, boolean>()
  const says = (p: string) => {
    let known = heard.get(p)
    if (known === undefined) {
      const read = saysWhat(p) || isTotal(p.split(" ")) || oneLine(p, context)
      heard.set(p, (known = read === true || (read.kind === "entry" && (read.draft.income || isLoan(read.draft)))))
    }
    return known
  }
  for (const between of [JOINED, /[,;]\s+/]) {
    const all = words
      .join(" ")
      // "milk 95, eggs 90 = 185" ends in its total.
      .replace(/ = ?(?=\S+$)/, ", total ")
      // "shopee 599, less voucher 50, grab 180": the voucher is part of the first.
      .replace(/[,;] (?=(?:less(?: [a-z]+){0,2}|(?:senior |pwd )?(?:voucher|discount|tawad)) \S*\d)/gi, " ")
      .split(between)
      .flatMap((p) => runs(onlyFee(p.split(" "))?.join(" ") ?? p, context.today, says, opened))
      .map((p) => eachPrice(p.split(" ")))
    const total = all.find(isTotal)
    const priced = all.filter((p) => !isTotal(p))
    // "transfer to bpi 5000, lunch 150": your own money moved, and a lunch.
    const pieces = priced.filter((p) => {
      const found = takeAmount(p, context.today)
      return !found || !stopOf(found)
    })
    // Each piece may name its own day: "lunch 150 kahapon, coffee 90".
    const bare = pieces.map((p) => {
      const { words } = takeDate(p, context.today, isAmount, true)
      const rest = sourceIn(words.join(" "), context.hidden)?.rest ?? ""
      // Savings paid a part in "laptop 45000, 30000 from savings". In "kuha sa ipon 2000, lunch 150" they paid for nothing here.
      const apart = isAmount(rest) && (onlyOut(words.map(fold)) || pieces.every((q) => q === p || (takeAmount(q, context.today)?.amount ?? 0) < worth(rest)!))
      const paid = rest && !apart ? rest : words.join(" ")
      // "dinner 900 split 3, grab 240": what's left without the split ends in its price.
      const shared = takeSplit(paid, context.people, parseAmount)
      const left = (shared && "rest" in shared ? shared.rest : paid).split(" ")
      return /^(?:each|ea|apiece)$/i.test(left.at(-1) ?? "") ? left.slice(0, -1) : left
    })
    const priceLast = (p: string[]) => p.length > 1 && isAmount(p.at(-1)!) && !isLabel(fold(p.at(-2)!), worth(p.at(-1)!)!)
    const priceFirst = (p: string[]) => p.length > 1 && isAmount(p[0]) && !isAmount(p.at(-1)!)
    // Among prices that come last, one may stand elsewhere: "grab 180 going home, dinner 250", but only between commas, for
    // "grab 180 h and m 500". One that comes first can't be how many, as in "rent 5k, 2k kuryente", and in "save 500 laptop,
    // 300 shoes" it goes on with the saving.
    const isPrice = (p: string[], i: number) => bare.slice(0, i).every(priceLast) && worth(p[0])! > countOf(thingIn(wordsOf(p.slice(1).join(" ")))).most * 100
    const either = (p: string[], i: number) => priceLast(p) || (prices(p, context.today).filter(Boolean).length === 1 && says(p.join(" ")) && (isAmount(p[0]) ? isPrice(p, i) : between !== JOINED))
    if (priced.length < 2 || !pieces.length || !(bare.every(priceFirst) || bare.every(either))) continue
    if (priced.some((p, i) => i && PAYING.test(about(p)))) return null
    // "dinner 1200, ana 400": a share of the dinner, not something else bought. In "sahod 18000, mama 3000" she was given it.
    const met = (p: string[]) => context.people.some((k) => k.name && fold(k.name) === about(p))
    const [first, ...others] = pieces
    const sum = (list: string[][]) => list.reduce((n, p) => n + (takeAmount(p, context.today)?.amount ?? 0), 0)
    if (others.length && others.every(met) && !met(first) && sum(others) < sum([first]) && !isEarned(wordsOf(about(first)))) return null
    let { savings } = context
    const readings = pieces.map((p) => {
      const read = oneLine(p.join(" "), { ...context, savings })
      if (read.kind === "entry") savings = after(savings, read.draft)
      return read
    })
    if (!readings.every((r): r is EntryReading | LaterReading => r.kind === "entry" || r.kind === "later")) continue
    // "palengke 850 baboy 380 gulay 120 isda 350" is one receipt: the shop's total, and what it was for.
    if (others.length > 1 && sum(others) === sum([first]) && wordsOf(about(first)).some((w) => isShop(canonical(w)))) {
      const plain = (p: string[]) => p.join(" ").replace(/[()]/g, "")
      const receipt = oneLine(`${plain(first)}: ${others.map(plain).join(", ")}`, context)
      // All in one category, the line as one entry keeps what was bought in its note.
      return receipt.kind === "entry" && receipt.draft.parts ? [receipt] : null
    }
    // A total only says again what the others come to. One that doesn't add up is for the line to show.
    if (total && !total.some((w) => worth(w) === readings.reduce((n, r) => n + r.draft.amount, 0))) return null
    // "lunch 150, utang ni ana 500" is two things. "Dinner 1200, ana owes me 400" is her share, and the 300 of "lent ana 500,
    // ben 300" is lent as well: a new word after a loan may be a name. After "bayad utang ni ana 500" it's something bought.
    const lends = ({ draft: d }: EntryReading | LaterReading) => isLoan(d) && !(d.income && wordsOf(d.note).some((w) => PAID.has(w)))
    if (pieces.every((p, i) => !i || !lends(readings[i - 1]) || says(p.join(" ")))) return readings
  }
  return null
}

/**
 * Several entries typed on one line: "lunch 150, coffee 90", "jeep 13 tricycle 20". A date at either end is for all of
 * them, and one inside a piece is for that piece. One entry when the rest is nothing to log, or a receipt's parts. Null when
 * there's only one thing in it, or when any of it is for a day ahead.
 */
export const readMany = (text: string, context: Context): EntryReading[] | null => reading(text, context, several)

function several(text: string, context: Inside): EntryReading[] | null {
  const { today } = context
  const typed = split(text)
  const { words, date, said, period } = takeDate(typed, today, isAmount, true)
  if (date && date > today && !period) return null
  const pieces = readPieces(words, context, !!date && words[0] !== typed[0])
  if (!pieces?.every((r): r is EntryReading => r.kind === "entry")) return null
  if (!period) return pieces.map((r) => ({ ...r, date: r.date ?? date }))
  // The days of a trip are for all of it: "dec 3 to 5 hotel 6000, food 2000". Others are only about the thing beside them, as in
  // "lunch 150, sahod dec 1 to 7 3500", and when that has to wait for its day, so does the line.
  const beside = period.opens ? 0 : pieces.length - 1
  const stays = pieces.map((r) => !!date && isStay(r.draft, date, today))
  if (date && date > today && stays[beside]) return null
  const trip = date && date <= today && stays.includes(true)
  return pieces.map((r, i) => (trip || i === beside ? { ...r, draft: { ...r.draft, note: `${r.draft.note} ${said}`.trim() }, date: r.date ?? (trip ? date : null) } : r))
}

/**
 * Several lines at once, as pasted from a chat or a note. A line that is only a day or a period says when the ones after it were.
 * Bullets and numbering come off. Totals, and lines that aren't entries, are left out and counted.
 */
export function readLines(text: string, context: Context) {
  const readings: EntryReading[] = []
  let day: string | null = null
  let skipped = 0
  let { savings } = context
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const heading = readHeading(line.trim(), context.today)
    if (heading) {
      day = heading
      continue
    }
    const said = line.replace(/^\s*([-•*]|\d{1,2}[.)])\s+/, "")
    for (const read of TOTAL.test(line.trim()) || isTotal(split(line)) ? [null] : (readMany(said, { ...context, savings }) ?? [readLine(said, { ...context, savings })])) {
      // What's under a day still to come hasn't been spent.
      if (read?.kind === "entry" && (read.date ?? day ?? "") <= context.today) {
        readings.push({ ...read, date: read.date ?? day })
        savings = savings && after(savings, read.draft)
      } else skipped++
    }
  }
  return { readings, skipped }
}
