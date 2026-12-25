// A date said in a typed line: "yesterday", "kahapon", "3 days ago", "last friday", "dec 20", "12/3", "dec 3 2026".
import { isRealDay, pad, shiftDay, weekday } from "./dates.ts"
import { fold } from "./words.ts"

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")
const DAYS = "sun mon tue wed thu fri sat".split(" ")
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?"
const DAY = "(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?)"
const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3)) + 1

/** The latest such date that isn't in the future: "dec 30" typed in January is last December's. Eight years reach any 29 February. */
function latest(month: number, day: number, today: string) {
  for (let back = 0; back <= 8; back++) {
    const date = exact(Number(today.slice(0, 4)) - back, month, day, today)
    if (date) return date
  }
  return null
}

/** A date with its year said. Null when it's still to come: the notebook holds what has happened. */
function exact(year: number, month: number, day: number, today: string) {
  const date = `${year < 100 ? 2000 + year : year}-${pad(month)}-${pad(day)}`
  return isRealDay(date) && date <= today ? date : null
}

// "1/2 kilo pork" is half a kilo and "7/11" is the store. "jan 2" and "july 11" still say those days.
const NOT_DATES = new Set("1/2 1/3 2/3 1/4 3/4 7/11".split(" "))
const YEAR = "(20\\d{2})"

const PHRASES: [RegExp, (m: RegExpExecArray, today: string) => string | null][] = [
  [/^(?:today|ngayon)$/, (_, t) => t],
  [/^(?:yesterday|kahapon|last night|kagabi)$/, (_, t) => shiftDay(t, -1)],
  [/^(\d{1,2}) (?:days?|araw) ago$/, (m, t) => shiftDay(t, -Number(m[1]))],
  [new RegExp(`^last ${DAY}$`), (m, t) => shiftDay(t, -((weekday(t) - DAYS.indexOf(m[1].slice(0, 3)) + 6) % 7) - 1)],
  [new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)?$`), (m, t) => latest(monthNumber(m[1]), Number(m[2]), t)],
  [new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}$`), (m, t) => latest(monthNumber(m[2]), Number(m[1]), t)],
  [new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)? ${YEAR}$`), (m, t) => exact(Number(m[3]), monthNumber(m[1]), Number(m[2]), t)],
  [new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ${MONTH} ${YEAR}$`), (m, t) => exact(Number(m[3]), monthNumber(m[2]), Number(m[1]), t)],
  [/^(\d{1,2})\/(\d{1,2})$/, (m, t) => (NOT_DATES.has(m[0]) ? null : latest(Number(m[1]), Number(m[2]), t))],
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/, (m, t) => exact(Number(m[3]), Number(m[1]), Number(m[2]), t)],
  [/^(\d{4})-(\d{2})-(\d{2})$/, (m, t) => exact(Number(m[1]), Number(m[2]), Number(m[3]), t)],
]

export function readDate(phrase: string, today: string): string | null {
  const text = fold(phrase).replace(/,/g, " ").replace(/\s+/g, " ").trim()
  for (const [pattern, read] of PHRASES) {
    const m = pattern.exec(text)
    const date = m && read(m, today)
    if (date) return date
  }
  return null
}

/**
 * Takes a date phrase off the start or the end of a line. In the middle it's part of the note ("black friday shoes"), and
 * it only counts when an amount is still left, so "oct 3" alone is ₱3. An "on" before it goes with it.
 */
export function takeDate(words: string[], today: string, isAmount: (word: string) => boolean): { words: string[]; date: string | null } {
  for (const n of [4, 3, 2, 1]) {
    if (words.length <= n) continue
    for (const [phrase, rest] of [
      [words.slice(0, n), words.slice(n)],
      [words.slice(-n), words.slice(0, -n)],
    ]) {
      const date = rest.some(isAmount) ? readDate(phrase.join(" ").replace(/^(?:on|noong|nung) /i, ""), today) : null
      if (date) return { words: rest, date }
    }
  }
  return { words, date: null }
}
