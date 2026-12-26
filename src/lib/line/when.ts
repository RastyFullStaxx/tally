// A date said in a typed line: "yesterday", "kahapon", "3 days ago", "last friday", "nung lunes", "dec 20", "12/3",
// "dec 3 2026", and ones still to come: "bukas", "next friday", "dec 30".
import { dayInMonth, daysBetween, isRealDay, monthOf, pad, shiftDay, weekday } from "../dates.ts"
import { fold } from "../words.ts"

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")
/** The first three letters of each day of the week, Sunday first, in English and in Tagalog. */
const DAYS = ["sun lin", "mon lun", "tue mar", "wed miy mye", "thu huw hwe", "fri biy bye", "sat sab"].map((d) => d.split(" "))
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?"
// "Linggo" is Sunday and also a week, so "last linggo" and "sa linggo" say no day.
const TAGALOG = "lunes|martes|mi?yerkules|mi?yerkoles|huwebes|hwebes|biyernes|byernes|sabado"
/** Every full name of a day, for a pattern. */
export const DAY_NAMES = `sunday|monday|tuesday|wednesday|thursday|friday|saturday|${TAGALOG}`
const DAY = `(${DAY_NAMES}|sun|mon|tues?|wed|thu(?:rs)?|fri|sat)`
const NAME = new RegExp(`^${MONTH}$`)
export const isMonthName = (word: string) => NAME.test(word)
const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3)) + 1
export const dayOfWeek = (word: string) => DAYS.findIndex((d) => d.includes(word.slice(0, 3)))

/** A day and a month without a year is the one to come when it's at most this far off, else the last one there was. */
const SOON = 60
/** With its year said, a date may be five years ahead. Further is a slip of the thumb. */
const YEARS = 5 * 366

/** The latest such date that isn't in the future: "dec 30" typed in January is last December's. Eight years reach any 29 February. */
function latest(month: number, day: number, today: string) {
  for (let back = 0; back <= 8; back++) {
    const date = `${Number(today.slice(0, 4)) - back}-${pad(month)}-${pad(day)}`
    if (isRealDay(date) && date <= today) return date
  }
  return null
}

const near = (month: number, day: number, today: string, ahead: boolean) => {
  const year = Number(today.slice(0, 4))
  const soon = ahead && [year, year + 1].map((y) => `${y}-${pad(month)}-${pad(day)}`).find((d) => isRealDay(d) && d > today && daysBetween(today, d) <= SOON)
  return soon || latest(month, day, today)
}

const exact = (year: number, month: number, day: number, today: string) => {
  const date = `${year < 100 ? 2000 + year : year}-${pad(month)}-${pad(day)}`
  return isRealDay(date) && daysBetween(today, date) <= YEARS ? date : null
}

/** That day in the week `weeks` from now. Weeks start on Monday here, so "next friday" said on a Thursday isn't tomorrow. */
const inWeek = (word: string, today: string, weeks: number) => shiftDay(today, ((dayOfWeek(word) + 6) % 7) - ((weekday(today) + 6) % 7) + 7 * weeks)

// "1/2 kilo pork" is half a kilo and "7/11" is the store. "jan 2" and "july 11" still say those days.
const NOT_DATES = new Set("1/2 1/3 2/3 1/4 3/4 7/11".split(" "))
/** From 2010: nobody writes down what they spent before, and ₱2,000 is an everyday price: "hotel dec 3 2000". */
const YEAR = "(20[1-9]\\d)"

/** `sure` ones say a day wherever they stand in a line. The others count at either end, or right beside the amount. */
const PHRASES: { pattern: RegExp; sure?: true; read: (m: RegExpExecArray, today: string, ahead: boolean) => string | null }[] = [
  { pattern: /^(?:today|ngayon)$/, read: (_, t) => t },
  { pattern: /^(?:yesterday|kahapon|last night|kagabi)$/, sure: true, read: (_, t) => shiftDay(t, -1) },
  { pattern: /^(\d{1,2}) (?:days?|araw) ago$/, sure: true, read: (m, t) => shiftDay(t, -Number(m[1])) },
  { pattern: new RegExp(`^(?:last|nakaraang|noong|nung) ${DAY}$`), sure: true, read: (m, t) => shiftDay(t, -((weekday(t) - dayOfWeek(m[1]) + 6) % 7) - 1) },
  { pattern: /^(?:noong|nung) linggo$/, sure: true, read: (_, t) => shiftDay(t, -(weekday(t) || 7)) },
  // "The other day". On its own, "makalawa" is still to come.
  { pattern: /^(?:(?:noong|nung) makalawa|kamakalawa)$/, sure: true, read: (_, t) => shiftDay(t, -2) },
  { pattern: /^(?:tomorrow|tmrw|tmr|bukas)$/, sure: true, read: (_, t) => shiftDay(t, 1) },
  { pattern: /^(?:day after tomorrow|makalawa)$/, sure: true, read: (_, t) => shiftDay(t, 2) },
  { pattern: /^in (\d{1,2}) days?$/, sure: true, read: (m, t) => shiftDay(t, Number(m[1])) },
  { pattern: new RegExp(`^next ${DAY}$`), sure: true, read: (m, t) => inWeek(m[1], t, 1) },
  // "This mon" is the start of "this month", for a search that's still being typed.
  { pattern: new RegExp(`^(?:this|ngayong|itong) (?!mon$)${DAY}$`), sure: true, read: (m, t) => inWeek(m[1], t, 0) },
  { pattern: new RegExp(`^sa (${DAY_NAMES})$`), sure: true, read: (m, t) => shiftDay(t, ((dayOfWeek(m[1]) - weekday(t) + 6) % 7) + 1) },
  { pattern: new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)?$`), read: (m, t, ahead) => near(monthNumber(m[1]), Number(m[2]), t, ahead) },
  { pattern: new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}$`), read: (m, t, ahead) => near(monthNumber(m[2]), Number(m[1]), t, ahead) },
  { pattern: new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)? ${YEAR}$`), sure: true, read: (m, t) => exact(Number(m[3]), monthNumber(m[1]), Number(m[2]), t) },
  { pattern: new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ${MONTH} ${YEAR}$`), sure: true, read: (m, t) => exact(Number(m[3]), monthNumber(m[2]), Number(m[1]), t) },
  { pattern: /^(\d{1,2})\/(\d{1,2})$/, read: (m, t, ahead) => (NOT_DATES.has(m[0]) ? null : near(Number(m[1]), Number(m[2]), t, ahead)) },
  { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/, sure: true, read: (m, t) => exact(Number(m[3]), Number(m[1]), Number(m[2]), t) },
  { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, sure: true, read: (m, t) => exact(Number(m[1]), Number(m[2]), Number(m[3]), t) },
]

function find(phrase: string, today: string, ahead: boolean): { date: string; sure: boolean } | null {
  const text = fold(phrase)
    .replace(/,|:(?!\S)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  // "Noong lunes" needs its first word. In "noong dec 3" and "on dec 3" it only leads to the date.
  for (const said of new Set([text, text.replace(/^(?:on|noong|nung|sa|due|by) /, "")])) {
    for (const { pattern, sure = false, read } of PHRASES) {
      const m = pattern.exec(said)
      const date = m && read(m, today, ahead)
      if (date && (ahead || date <= today)) return { date, sure }
    }
  }
  return null
}

/** The day a phrase names. Null for one still to come, unless `ahead` asks for those too. */
export const readDate = (phrase: string, today: string, ahead = false): string | null => find(phrase, today, ahead)?.date ?? null

/** After these a day is what the money is for, not when it moved: "ulam for tomorrow", "kandila para sa nov 1". */
const PURPOSE = /(?:^|\s)(?:for|para|pang)(?: sa)?$/i
/** How every phrase above begins, so a long line isn't tried at each of its words. */
const BEGINS =
  /^(?:\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|today|ngayon|yesterday|kahapon|kagabi|kamakalawa|last|nakaraang|n(?:oo|u)ng|tomorrow|tmr|bukas|day|makalawa|in$|next|this|itong|on$|sa$|due$|by$)/i
/** How many months ago one was, by its number: 0 for this month, 11 for the next. */
const monthsAgo = (month: number, today: string) => (Number(today.slice(5, 7)) - month + 12) % 12
/** Part of an inch is a size, not a day: "tubo 3/8 120". A sixteenth is one only by something that comes in it: "bolt 5/16", but "rent 5/16". */
const isSize = (phrase: string, rest: string) =>
  /^\d\/8$/.test(phrase) || (/^\d\/16$/.test(phrase) && /\b(?:bit|bolt|nut|screw|turnilyo|drill|pipe|tubo|hose|wrench|socket|plywood|bakal)s?\b/i.test(rest))
/** Paid in turns: beside one of these, "4/6" is the fourth payment of six. */
export const TURNS = /\b(?:hulog|hulugan|installments?|loan|ggives|gcredit|home credit|\w*paylater|billease|gloan|sloan|atome|tala|cashalo|juanhand|digido|mocamoca)\b/i
const isTurn = (phrase: string, rest: string, today: string) => {
  const m = /^(\d{1,2})\/(\d{1,2})$/.exec(phrase)
  if (!m || Number(m[1]) > Number(m[2])) return false
  // With this month's number or the last one's, it's more likely the day. A "payment" may be for any bill, so there next
  // month's is one too.
  const ago = monthsAgo(Number(m[1]), today)
  return ago > 1 && (TURNS.test(rest) || (ago < 11 && /\bpayment\b/i.test(rest)))
}
/** Between two days: "nov 20 to dec 20" is what a bill covers, not when it was paid. */
const UP_TO = /^(?:to|until|till|hanggang|-|–)$/i
/** A stay or a trip is shorter than this many days, and its money goes on its first day. So is a week's pay, which only its words tell apart. */
const STAY = 10
const TH = "(?:st|nd|rd|th)?"
/** "dec 20 to 22", "dec 20-22" and "12/20-12/22", with the month said once or twice. "Dec 5 - 20 pandesal 60" is only the 5th. */
const DAYS_IN = new RegExp(`(^| )(?:(?:from|mula) )?((?:${MONTH} |\\d{1,2}/))(\\d{1,2})${TH} ?(to|until|till|hanggang|-|–) ?((?:${MONTH} |\\d{1,2}/)?)(\\d{1,2})${TH}(?=[ ,;:]|$)`, "i")
/** The words with both ends of a period written as whole days: "dec 20 to dec 22". Only when an amount is left beside it. */
function wholeDays(words: string[], isAmount: (word: string) => boolean): string[] {
  const line = words.join(" ")
  const m = DAYS_IN.exec(line)
  if (!m) return words
  const [all, space, month, , from, upTo, other, , to] = m
  const [before, after] = [line.slice(0, m.index), line.slice(m.index + all.length)]
  const heads = !before && / [-–] /.test(all) && !isAmount(after.split(" ")[1] ?? "")
  if (heads || (!other && Number(to) <= Number(from)) || !`${before} ${after}`.split(" ").some(isAmount)) return words
  return `${before}${space}${month}${from} ${upTo} ${other || month}${to}${after}`.split(" ")
}

const ONE_DAY = new RegExp(`^${DAY}$`)
const WEEKDAY = new RegExp(`^\\(?${DAY}[).,]* (?=.*\\d)|(?<=\\d.*)[\\s,]+\\(?${DAY}[).]*$`, "gi")
/**
 * The day that a line on its own says for the ones under it: "Dec 23", the first of "Dec 20-22", and the last there has been
 * of "November 2026" or "last week".
 */
export function readHeading(line: string, today: string): string | null {
  // "Dec 16 Wed" and "Tuesday, December 15" say the day twice.
  const text = line.replace(/[\s:–—-]+$/, "").replace(WEEKDAY, "") || line
  const day = readDate(text, today, true)
  if (day) return day
  const said = fold(text)
  if (/^this (?:week|month)$/.test(said)) return today
  if (ONE_DAY.test(said)) return dayOfWeek(said) === weekday(today) ? today : readDate(`last ${said}`, today)
  if (said === "last week") return shiftDay(today, -(weekday(today) || 7))
  if (said === "last month") return shiftDay(`${monthOf(today)}-01`, -1)
  const [, month = "", year = ""] = /^(\S+)( 20\d\d)?$/.exec(said) ?? []
  if (isMonthName(month)) {
    const first = readDate(`${month} 1${year}`, today, true)
    const last = first && dayInMonth(monthOf(first), 31)
    return first && last && first <= today ? (last < today ? last : today) : first
  }
  const [all, , start, , from] = DAYS_IN.exec(text) ?? []
  return all === text ? readDate(`${start}${from}`, today, true) : null
}

/**
 * Takes a date phrase out of a line: at the start or the end, right beside the amount ("dentist dec 18 1500"), or anywhere
 * when it can't be anything else ("lunch kahapon with ana 150"). "Black friday shoes" keeps its Friday, and a date only
 * counts when an amount is still left, so "oct 3" alone is ₱3. With `ends` only the start and the end are looked at. `said`
 * is the phrase it took. A period comes out whole, to go back in the note, and only a short one has a date, its first day.
 * `period` says whether it opened the line.
 */
export function takeDate(typed: string[], today: string, isAmount: (word: string) => boolean, ends = false): { words: string[]; date: string | null; said: string; period?: { opens: boolean } } {
  const whole = wholeDays(typed, isAmount)
  // "Hotel dec 20 to dec 22 2000" ends in its price. It's the year only when that's near and the price is somewhere else.
  const isYear = (at: number) => Math.abs(parseInt(whole[at]) - Number(today.slice(0, 4))) <= 1 && whole.some((w, i) => (i > at || i < at - 5) && /\d\d/.test(w) && isAmount(w))
  const words = whole.map((w, i) => (/^20\d\d[,;]?$/.test(w) && UP_TO.test(whole[i - 3] ?? "") && find(whole.slice(i - 2, i).join(" "), today, true) && !isYear(i) ? `₱${w}` : w))
  const dayIn = (from: number, to: number, on = today) => (from >= 0 ? (find(words.slice(from, to).join(" "), on, true)?.date ?? null) : null)
  /** The period that the day from `at` up to `end` is one end of. */
  const periodAt = (at: number, end: number) => {
    const opens = UP_TO.test(words[end] ?? "")
    if (!opens && !UP_TO.test(words[at - 1] ?? "")) return
    for (const k of [3, 2, 1]) {
      const [from, to] = opens ? [at, end + 1 + k] : [at - 1 - k, end]
      const first = opens ? dayIn(at, end) : dayIn(from, at - 1)
      const last = first && (opens ? dayIn(end + 1, to, first) : dayIn(at, end, first))
      if (last) return { from, to, date: last >= first && daysBetween(first, last) < STAY ? first : null }
    }
  }
  const isPurpose = (at: number) => PURPOSE.test(words.slice(Math.max(0, at - 2), at).join(" "))
  for (const n of [5, 4, 3, 2, 1]) {
    const last = words.length - n
    if (last < 1) continue
    const inside = ends ? [] : Array.from({ length: last - 1 }, (_, i) => i + 1).filter((at) => BEGINS.test(words[at]))
    for (const at of [0, last, ...inside]) {
      if (isPurpose(at)) continue
      const rest = words.toSpliced(at, n)
      const phrase = words.slice(at, at + n).join(" ")
      if (isTurn(phrase, rest.join(" "), today)) continue
      const found = rest.some(isAmount) ? find(phrase, today, true) : null
      if (!found) continue
      // A dash may stand between: "parking dec 5 - 50".
      const next = words[/^[-–—]$/.test(words[at + n] ?? "") ? at + n + 1 : at + n] ?? ""
      const beside = at === 0 || at === last || ((isAmount(words[at - 1]) || isAmount(next)) && !isSize(phrase, rest.join(" ")))
      const period = periodAt(at, at + n)
      if (!beside && !found.sure && !period) continue
      if (!period) return { words: rest, date: found.date, said: phrase }
      const { from, to, date } = period
      const purpose = PURPOSE.exec(words.slice(Math.max(0, from - 2), from).join(" "))?.[0].trim()
      // "For" goes with the days it leads to, so "sahod for nov 16 to nov 30" is the pay.
      const start = purpose ? from - purpose.split(" ").length : from
      const [, said, comma] = /^(.*?)([,;:]?)$/.exec(words.slice(start, to).join(" "))!
      // "500 gift dec 20 to dec 22, gamot 120" is still two things without its days.
      const left = words.map((w, i) => (i === start - 1 ? w + comma : w)).toSpliced(start, to - start)
      return { words: left, date: purpose ? null : date, said, period: { opens: !start } }
    }
  }
  return { words, date: null, said: "" }
}
