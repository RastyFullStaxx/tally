// One receipt over several categories: "puregold 2000: food 1500, health 500".
import { type Categories, filedUnder } from "../categories.ts"
import { formatPeso } from "../format.ts"
import type { Part } from "../model.ts"
import { fold } from "../words.ts"
import { noteOf, takeAmount } from "./amounts.ts"
import { saysWhat } from "./money-words.ts"
import { about, runs } from "./pieces.ts"
import type { Guess, Reading } from "./reading.ts"

/** A category said by name: "food", "bills", "transpo". */
function namedCategory(label: string, categories: Categories): string | null {
  const word = fold(label.trim())
  return categories.all.find((c) => c.key === word || fold(c.name) === word || (word.length >= 5 && fold(c.name).startsWith(word)))?.key ?? null
}

/**
 * One receipt over several categories: "puregold 2000: food 1500, health 500". The parts always add up to the total: one
 * part may go without an amount and takes what's left, and anything the parts don't cover belongs to the place itself.
 */
export function readParts(text: string, guess: Guess, today: string, categories: Categories): Reading | null {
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
