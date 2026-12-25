// What you're likely to type next: things you log often, with what they usually cost, ready to tap.
import { between, bookOf, type Spend } from "./book.ts"
import { shiftDay } from "./dates.ts"
import type { Entry } from "./model.ts"
import { fold } from "./words.ts"

export type UsualLine = { note: string; amount: number; times: number }

/**
 * Your most repeated plain expenses of the last 60 days, or the ones that start with what's typed so far. Each comes with
 * the note you use most for it and the middle of its last five amounts, in whole pesos.
 */
export function usualLines(entries: readonly Entry[], today: string, typed = "", most = 6): UsualLine[] {
  const text = fold(typed.trim())
  if (/\d/.test(text) && !/[a-z]/.test(text)) return []
  const items = new Map<string, Spend[]>()
  for (const s of between(bookOf(entries).spends, shiftDay(today, -60), today)) {
    if (!s.whole || s.amount <= 0 || !s.note || s.category === "bills") continue
    const seen = items.get(s.item)
    if (seen) seen.push(s)
    else items.set(s.item, [s])
  }
  const lines: UsualLine[] = []
  for (const list of items.values()) {
    if (list.length < (text ? 1 : 3)) continue
    const notes = new Map<string, number>()
    for (const s of list) notes.set(fold(s.note), (notes.get(fold(s.note)) ?? 0) + 1)
    const note = [...notes].reduce((a, b) => (b[1] > a[1] ? b : a))[0]
    if (/\d/.test(note) || note.length > 24 || (text && !note.startsWith(text))) continue
    const amounts = list
      .slice(-5)
      .map((s) => s.amount)
      .sort((a, b) => a - b)
    lines.push({ note, amount: Math.round(amounts[amounts.length >> 1] / 100) * 100, times: list.length })
  }
  return lines
    .filter((l) => l.amount > 0)
    .sort((a, b) => b.times - a.times || a.note.localeCompare(b.note))
    .slice(0, most)
}
