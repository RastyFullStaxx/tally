// Cutting a line into the things it says: "lunch 150 coffee 90", with what shared or paid for each.
import { fold, listed, thingIn, wordsOf } from "../words.ts"
import { isAmount, pulledApart, takeAmount, timesOf, worth } from "./amounts.ts"
import { holdSources } from "./goal-line.ts"
import { HELD, countOf, maybeSize, prices } from "./prices.ts"
import { TURNS, isMonthName, readDate } from "./when.ts"

const MARKED = /(?:₱|\bphp|\bp) ?\d[\d,]*\.\d\d(?!\d)/gi
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?"
const ON_DAY = new RegExp(`\\b(?:on )?(\\d{1,2}[-/]\\d{1,2}[-/]\\d{2,4}|\\d{1,2} ${MONTH}(?: \\d{4})?|${MONTH} \\d{1,2}(?:, \\d{4})?)\\b`, "i")
/** What the message goes on to say after the payment: what's left, the limit, a reference. */
const LEFT = /[.,;]?\s(?:(?:your|new|current|remaining|outstanding|credit|wallet|avail(?:able)?)[ .]+)*(?:balance|bal|limit)\b.*$|[.,;]?\sref\b.*$/i
/**
 * A message pasted from a bank or a wallet, as the line it would have been: what it's about, the price and the day. It writes
 * the price and what's left to the centavo, each with a peso sign, which nobody types twice in a line. The first is the price,
 * and no other number in it is money.
 */
function fromMessage(text: string): string {
  const marked = text.match(MARKED)
  if (!marked || text.length > 500 || (marked.length < 2 && text.length < 60)) return text
  const said = text
    .replace(ON_DAY, "")
    .replace(LEFT, "")
    .replace(MARKED, "")
    .replace(/\S*\d\S*|\b[ap]m\b|\bof(?= +(?:to|at|for)\b)/gi, "")
    .replace(/^(?:hi!? )?you(?:'ve| have)? (?=(?:paid|sent|received)\b)/i, "")
  return `${said.replace(/[\s.]+$/, "")} ${marked[0].replace(" ", "")} ${ON_DAY.exec(text)?.[1].replace(/-/g, "/") ?? ""}`.trim()
}

/** "dinner 1200/4" is split in four, and "load 149/7" is a promo for seven days. */
const shared = (all: string, before: string, amount: string, among: string, _at: number, line: string) => {
  const words = line.split(/\s+/)
  const [of, year] = [Number(among), /^20\d\d$/.test(amount)]
  return of < 2 || of > 20 || year || words.some(isAmount) || /\b(?:split|hati|kkb)\b/i.test(line) || TURNS.test(line) || listed(wordsOf(line)) === "bills" ? all : `${before}${amount} split ${among}`
}

/** Typed words, cut at 200 characters: a long run of dots makes the patterns crawl, and this runs on every key. */
export function split(text: string): string[] {
  const words = cut(text)
  return words.some(isAmount) ? words : pulledApart(words)
}
const cut = (text: string) =>
  fromMessage(text.trim())
    // The microphone key writes "Grab 180 pesos, jeep 13 pesos.": the word would part each price from its comma.
    .replace(/(\d)\s+(?:pesos?|piso|php)\b/gi, "$1")
    .replace(/[.!?]$/, "")
    // A comma before the split doesn't end anything: "dinner 1200, split 3". Last of all, it's of everything before it.
    .replace(/^(.*?),(?= +(?:split|hati|kkb)\b(.*)$)/i, (_, before: string, after: string) =>
      after.split(/\s+/).some((w) => isAmount(w) && worth(w)! >= 2100) ? before : before.replace(/[,;](?= )/g, "")
    )
    .replace(/(^|\s)(₱?\d[\d,]{2,}(?:\.\d+)?)\/(\d{1,2})(?=\s|$)(?! ?(?:days?|d|hrs?|pcs?|kg|g|ml|mos?|months?)\b)/i, shared)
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
/** How a thing was paid, or what came off its price: "grocery 850, paid 1000, change 150". With more said, it's something else. */
export const PAYING = /^(?:my )?(?:paid|cash|change|sukli|voucher|discount|less|tawad|share|down ?payment|dp|net)$/
/** What came off the price before it. */
const OFF = /^(?:(?:senior|pwd) )?(?:voucher|discount|less|tawad)\b/i

/**
 * "lunch 150 coffee 90" cut after each price, "150 lunch 90 coffee" before each. The words as one piece when it isn't that,
 * or when a number has nothing of its own: "shopee 599 voucher 50", "meralco 210 kwh 2300". In a longer list one word in three
 * may be new to Tally: "ulam 80 kanin 15 zzqx 20". A day right after a price is that one's, unless the line `opened` with one.
 * What shared or paid for the last price did so for all of them, when it's said only there: "dinner 900 drinks 300 split 3".
 */
export function runs(piece: string, today: string, says: (piece: string) => boolean, opened = false): string[] {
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

export const TOTAL = /^(?:grand\s+|sub[\s-]*)?total\b/i

/** What a line says once its amounts are out. */
export const about = (words: string[]) => fold(words.filter((w) => !isAmount(w) && w !== "=").join(" "))
/** Nothing but the total: "total 245", "115 total". */
export const isTotal = (words: string[]) => TOTAL.exec(about(words))?.[0] === about(words)

export const JOINED = /[,;]\s+|\s+(?:and|at|tsaka|saka|pati|tapos|then|plus|\+)\s+/i
