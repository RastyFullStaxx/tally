// Changing the notebook. Every change is a pure function from one `Data` to the next, stamped with the time, so two
// copies of the notebook (another tab, a backup, one day another phone) can always be merged without losing anything.
import type { Draft } from "./parse.ts"
import { type BillDecision, type Carry, type Check, type Data, type Entry, type Goal, type PlannedBill, type TipVote } from "./model.ts"

/** The time of a change, always later than the change it replaces: a phone with a slow clock still gets the last word. */
export const stamp = (now: number, before = 0) => Math.max(now, before + 1)
export const changedAt = (e: Pick<Entry, "createdAt" | "updatedAt">) => e.updatedAt ?? e.createdAt

export const newEntry = (draft: Draft, date: string, id: string, now: number): Entry => ({ id, date, createdAt: now, ...draft })

export const addEntries = (data: Data, entries: Entry[]): Data => (entries.length ? { ...data, entries: [...data.entries, ...entries] } : data)

/** Replaces the entry with the same id where it sits. Its category counts as fresh for the learner. */
export function editEntry(data: Data, entry: Entry, now: number): Data {
  const at = data.entries.findIndex((e) => e.id === entry.id)
  // Deleted elsewhere while it was being edited: the edit is the later word, so it comes back.
  if (at < 0) return restoreEntries(data, [entry], now)
  return { ...data, entries: data.entries.with(at, { ...entry, updatedAt: stamp(now, changedAt(data.entries[at])) }) }
}

const gone = (data: Data, id: string, now: number, before: number) => ({ ...data.deleted, [id]: stamp(now, before) })

/** Removes entries, keeping a note of when, and hands them back for Undo. */
export function removeEntries(data: Data, ids: readonly string[], now: number): { data: Data; removed: Entry[] } {
  const out = new Set(ids)
  const removed = data.entries.filter((e) => out.has(e.id))
  if (!removed.length) return { data, removed }
  const deleted = removed.reduce((d, e) => gone({ ...data, deleted: d }, e.id, now, changedAt(e)), data.deleted ?? {})
  return { data: { ...data, entries: data.entries.filter((e) => !out.has(e.id)), deleted }, removed }
}

/** Undoes a delete. The entries come back newer than their removal, so no other copy removes them again. */
export function restoreEntries(data: Data, removed: readonly Entry[], now: number): Data {
  const have = new Set(data.entries.map((e) => e.id))
  const back = removed.filter((e) => !have.has(e.id)).map((e) => ({ ...e, updatedAt: stamp(now, Math.max(changedAt(e), data.deleted?.[e.id] ?? 0)) }))
  if (!back.length) return data
  const deleted = { ...data.deleted }
  for (const e of back) delete deleted[e.id]
  return { ...data, entries: [...data.entries, ...back], deleted }
}

const touch = (data: Data, key: string, now: number) => ({ ...data.stamps, [key]: stamp(now, data.stamps?.[key]) })

export const withGoal = (data: Data, goal: Goal | undefined, now: number): Data => ({ ...data, goal, stamps: touch(data, "goal", now) })
export const withCarry = (data: Data, carry: Carry, now: number): Data => ({ ...data, carry, stamps: touch(data, "carry", now) })

/** Sets or clears your answer on one detected bill. */
export function withBill(data: Data, item: string, decision: BillDecision | null, now: number): Data {
  const bills = { ...data.bills }
  if (decision) bills[item] = decision
  else delete bills[item]
  return { ...data, bills, stamps: touch(data, `bill:${item}`, now) }
}

/** The newest thing known about an item with this id: its last version, or its removal. */
const known = <T extends { id: string; at: number }>(data: Data, list: readonly T[] | undefined, id: string) => Math.max(list?.find((x) => x.id === id)?.at ?? 0, data.deleted?.[id] ?? 0)
/** Puts an item in its list, later than whatever was there, so a merge keeps this one. */
const placed = <T extends { id: string; at: number }>(data: Data, list: readonly T[] | undefined, item: T): T[] => [
  ...(list ?? []).filter((x) => x.id !== item.id),
  { ...item, at: stamp(item.at, known(data, list, item.id)) },
]

export const withPlanned = (data: Data, bill: PlannedBill): Data => ({ ...data, planned: placed(data, data.planned, bill) })
export const withoutPlanned = (data: Data, id: string, now: number): Data => ({
  ...data,
  planned: (data.planned ?? []).filter((b) => b.id !== id),
  deleted: gone(data, id, now, data.planned?.find((b) => b.id === id)?.at ?? 0),
})

export const withCheck = (data: Data, check: Check): Data => ({ ...data, checks: placed(data, data.checks, check) })
export const withoutCheck = (data: Data, id: string, now: number): Data => ({
  ...data,
  checks: (data.checks ?? []).filter((c) => c.id !== id),
  deleted: gone(data, id, now, data.checks?.find((c) => c.id === id)?.at ?? 0),
})

/** Marks a day as one with nothing spent: a zero, where an empty day is only a gap in the log. */
export const withQuiet = (data: Data, date: string, now: number): Data =>
  data.quiet?.includes(date) ? data : { ...data, quiet: [...(data.quiet ?? []), date].sort(), stamps: touch(data, `quiet:${date}`, now) }
export const withoutQuiet = (data: Data, date: string, now: number): Data => ({ ...data, quiet: (data.quiet ?? []).filter((d) => d !== date), stamps: touch(data, `quiet:${date}`, now) })

/** Keeps one vote per tip (the latest) and the last 200 in all. */
export const withVote = (data: Data, vote: TipVote): Data => ({ ...data, votes: placed(data, data.votes, vote).slice(-200) })
