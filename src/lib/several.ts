// Changing several entries at once: another category, another day, and putting them back as they were.
import { keyOf } from "./categories.ts"
import { changedAt, stamp } from "./ledger.ts"
import { isExpenseId, isLoan, type Data, type Entry } from "./model.ts"
import { fold } from "./words.ts"

/** Whether an entry can be given another category. What came in, was saved or was lent has none to change. */
export const canFile = (e: Entry) => isExpenseId(e.category) && !isLoan(e)

function changeEach(data: Data, ids: readonly string[], now: number, to: (e: Entry) => Entry): Data {
  if (!ids.length) return data
  const wanted = new Set(ids)
  return { ...data, entries: data.entries.map((e) => (wanted.has(e.id) ? { ...to(e), updatedAt: stamp(now, changedAt(e)) } : e)) }
}

/** Files entries under a category, whole ones: a split receipt keeps its parts. */
export const fileUnder = (data: Data, ids: readonly string[], { category, own }: Pick<Entry, "category" | "own">, now: number): Data =>
  changeEach(data, ids, now, ({ own: _, ...e }) => ({ ...e, category, ...(own ? { own } : {}) }))

/** Other entries of the same name in the category this one was moved out of: they're probably in the wrong one too. */
export function namesakes(data: Data, was: Entry, now: Entry): Entry[] {
  const name = fold(now.note)
  if (!name || name !== fold(was.note) || was.income !== now.income || keyOf(was) === keyOf(now) || !canFile(was) || !canFile(now)) return []
  return data.entries.filter((e) => e.id !== was.id && e.income === was.income && !e.parts?.length && canFile(e) && keyOf(e) === keyOf(was) && fold(e.note) === name)
}

export const moveToDay = (data: Data, ids: readonly string[], date: string, now: number): Data => changeEach(data, ids, now, (e) => ({ ...e, date }))

/** Gives entries back the category and the day they had. Anything else that changed since stays. */
export function asTheyWere(data: Data, before: readonly Entry[], now: number): Data {
  const were = new Map(before.map((e) => [e.id, e]))
  return changeEach(data, [...were.keys()], now, ({ own: _, ...e }) => {
    const { category, own, date } = were.get(e.id)!
    return { ...e, date, category, ...(own ? { own } : {}) }
  })
}
