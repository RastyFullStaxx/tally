// What a word is worth, and the amount among several: "1,250.50", "25k", "120+80", "100x2".
import { KNOWN, canonical, fold } from "../words.ts"

/** The largest amount a line can hold: ₱999,999,999. Past that it's a typo, and money stops being exact. */
export const MAX_AMOUNT = 99_999_999_900
/** Over this (₱1,000,000), a line asks before it's saved. */
export const BIG_AMOUNT = 100_000_000

// Commas only where thousands go ("1,250", not "1,2,3"); any decimals, rounded to centavos.
const AMOUNT = /^\+?(?:₱|php|p)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(k?)(?:php|pesos?)?$/i

/** "1,250.50" → 125050, "p150" → 15000, "25k" → 2500000, "120+80" → 20000; anything else, or past the maximum → null. */
export function parseAmount(word: string): number | null {
  const text = word.trim().replace(/[,:;.)!?]+$/, "")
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
export function timesOf(word: string): number | null {
  const m = /^(\d[\d,.]*)x(\d[\d,.]*)$/i.exec(word)
  const [a, b] = [m && parseAmount(m[1]), m && parseAmount(m[2])]
  if (!a || !b || Math.max(a, b) < 1000 || Math.min(a, b) > 10000 || Math.min(a, b) % 100) return null
  const amount = (Math.max(a, b) * Math.min(a, b)) / 100
  return amount <= MAX_AMOUNT ? amount : null
}

export const worth = (word: string) => parseAmount(word) ?? timesOf(word)
export const isAmount = (word: string) => worth(word) !== null

/**
 * "lunch150", "lunch:150", "150lunch": the space a quick thumb leaves out. Only for a line that has no amount without it, and
 * only beside a word Tally knows, or "rice 5kg" would cost ₱5 and "iphone15" ₱15.
 */
export function pulledApart(words: string[]): string[] {
  return words.flatMap((w) => {
    const [, name, sign, after] = /^(\p{L}[\p{L}'’]*)([:=]|-?)((?:₱|php)?\d[\d,.]*k?)[!?]*$/iu.exec(w) ?? []
    if (name && (/[:=]/.test(sign) || (KNOWN.has(canonical(fold(name))) && (parseAmount(after) ?? 0) >= 2000))) return [name, after]
    const [, before, thing] = /^(\d[\d,.]*)(\p{L}{3,},?)$/u.exec(w) ?? []
    return before && KNOWN.has(canonical(fold(thing))) ? [before, thing] : [w]
  })
}

/** Why a line has no amount Tally can use, in words that say what to type instead. */
const MONEYS = "usd|dollars?|yen|jpy|sgd|hkd|krw|twd|ntd|eur|euros?|gbp|aud|cny|rmb|myr|thb"
export const FOREIGN = new RegExp(`^(?:${MONEYS})$`, "i")
const ABROAD = new RegExp(`\\$\\s?\\d|\\d(?:${MONEYS})\\b`, "i")
export const IN_PESOS = "Tally counts in pesos. Type what it came to in pesos"

export function missingAmountHint(text: string): string {
  if (ABROAD.test(text)) return IN_PESOS
  if (/(^|\s)-\s*\d/.test(text)) return "For money back, type refund: refund 50 lazada"
  if (/\d{10,}|\d{1,3}(,\d{3}){3,}/.test(text.replace(/\.\d*/g, ""))) return "That's more than ₱999,999,999. Check the zeros."
  if (/\d,\d{1,2}(?!\d)/.test(text)) return "Commas go between thousands, like 1,250"
  return "Add an amount, like coffee 120"
}

export const noteOf = (words: string[]) =>
  words
    .join(" ")
    .replace(/^[+&–—:=/-]+\s+|^\+/, "")
    .replace(/\s+[–—:=-]+$|[,:;]+$/, "")
    .trim()

/** Numbers that are names: "planner 2027", "711", "microsoft 365", the distance in "fun run 5k", the size in "4x12 wood". */
export function namedNumbers(words: string[], today: string) {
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
export type Found = { amount: number; rest: string[]; gap: number; plus: boolean }

/**
 * The largest amount among the words, the words without it, and whether the line has a plus. A number that is a name
 * doesn't count next to a real price: "planner 2027 350", "711 85", "fun run 5k 800", "frame 8x10 50".
 */
export function takeAmount(words: string[], today: string): Found | null {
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
export const misread = (words: string[], amount: number) => words.some((w) => /^(-₱?\d[\d,.]*|\d+,\d{1,2})$/.test(w) && Number(w.replace(/[^\d.]/g, "")) * 100 > amount)
