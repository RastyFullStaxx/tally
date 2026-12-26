// Which numbers in a line are prices, which only count or name something, and what several at one price come to.
import type { ExpenseId } from "../model.ts"
import { KNOWN, MERCHANTS, UNCOUNTED, canonical, fold, thingIn, wordSet } from "../words.ts"
import { MAX_AMOUNT, isAmount, namedNumbers, parseAmount, timesOf, worth } from "./amounts.ts"
import { isMonthName } from "./when.ts"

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
export function eachPrice(words: string[]): string[] {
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

/** A number after one of these is a label, not a price: "shoes 1200, size 42". From ₱1,000 on it's a price: "iphone 15 case 500", "tv 15000". */
const LABELS = wordSet(
  "size spf room table gate seat unit floor no number due batch part day level lot block for of owe owes split kkb hati by grade year section class chapter episode season volume version route top age edad iphone ipad ps playstation xbox galaxy samsung redmi realme windows tv bldg"
)
export const isLabel = (word: string, amount: number) => amount < 100_000 && LABELS.has(word)
/** A number before one of these counts something: "gifts 500, 10 kids". */
const UNITS = wordSet(
  "x pc pcs piece pieces piraso pack packs set sets pax kids people person persons tao katao guests friends heads items sticks bottles boxes bags tabs tablets kg kgs kilo kilos g grams mg oz ml l liter liters litro gallon gallons kwh nights days day weeks week months month years year hrs hours hour mins minutes am pm noon inch inches ft meters m km gb mb tb mbps pesos percent"
)
export const isShop = (word: string) => /^(?:market|palengke|grocery|groceries|tindahan|pharmacy|botika|divisoria|sm|mall)$/.test(word) || MERCHANTS.has(word)
/** What people buy several of at each kind of shop. A ride, a bill and a movie are nowhere. */
const SELLS: Partial<Record<ExpenseId, string>> = { food: "food", groceries: "food groceries", shopping: "food groceries shopping", health: "health groceries" }

/**
 * How many of a thing are bought at once at the most, and the least that one costs in pesos. Nobody counts lunches, rides or
 * haircuts. Few things cost under ₱5, but a tablet or a candy is a peso or two. Past 30, a number by food is more likely a price.
 */
export function countOf(name: string): { most: number; least: number } {
  const kind = KNOWN.get(name) ?? ""
  if (!/^(?:food|groceries|shopping|health)$/.test(kind) || UNCOUNTED.has(name) || isShop(name)) return { most: 0, least: 0 }
  const cheap = kind === "health" || name === "candy"
  return { most: cheap || kind === "shopping" || /^(?:egg|itlog)$/.test(name) ? 100 : 30, least: cheap ? 1 : 5 }
}
/** Holds "30 each" and "900 split 3" together as one price while a line is cut. */
export const HELD = "\u00a0"

/**
 * Which of the words look like prices, going by what stands beside them. With `counts`, a number that says how many were
 * bought isn't one: "puregold 12 eggs 110", or "10 pandesal 30 kape 25", where every price comes last. Neither is which
 * apartment: "apt 12 rent 5000".
 */
export function prices(words: string[], today: string, counts = true): boolean[] {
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
export const maybeSize = (word: string) => {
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
