// Changing the notebook. Every change is a pure function from one `Data` to the next, stamped with the time, so two
// copies of the notebook (another tab, a backup, one day another phone) can always be merged without losing anything.
import { localDate } from "./dates.ts"
import { restOf, savingsOf } from "./goals.ts"
import type { Draft } from "./line/reading.ts"
import {
  FIRST_GOAL,
  unknownInEntry,
  unknownInItem,
  type BillDecision,
  type Carry,
  type CategorySetting,
  type Check,
  type Data,
  type Entry,
  type ExpenseId,
  type Goal,
  type PlannedBill,
  type SavingGoal,
  type TipVote,
} from "./model.ts"

/** The time of a change, always later than the change it replaces: a phone with a slow clock still gets the last word. */
export const stamp = (now: number, before = 0) => Math.max(now, before + 1)
export const changedAt = (e: Pick<Entry, "createdAt" | "updatedAt">) => e.updatedAt ?? e.createdAt

export const newEntry = (draft: Draft, date: string, id: string, now: number): Entry => ({ id, date, createdAt: now, ...draft })

/**
 * Adds entries just typed. On the day of a balance check the order of typing decides what the balance already includes, so
 * they always come after it, even when the phone's clock was set back in between.
 */
export function addEntries(data: Data, entries: Entry[]): Data {
  if (!entries.length) return data
  const checked = (date: string) => (data.checks ?? []).reduce((at, c) => (c.date === date ? Math.max(at, c.at) : at), 0)
  return { ...data, entries: [...data.entries, ...entries.map((e, i) => ({ ...e, createdAt: Math.max(e.createdAt, checked(e.date) + 1 + i) }))] }
}

/**
 * Replaces the entry with the same id where it sits. Its category counts as fresh for the learner. What a newer version
 * wrote on it stays: whoever edits here can't have seen it.
 */
export function editEntry(data: Data, entry: Entry, now: number): Data {
  const at = data.entries.findIndex((e) => e.id === entry.id)
  // Deleted elsewhere while it was being edited: the edit is the later word, so it comes back.
  if (at < 0) return restoreEntries(data, [entry], now)
  return { ...data, entries: data.entries.with(at, { ...unknownInEntry(data.entries[at]), ...entry, createdAt: data.entries[at].createdAt, updatedAt: stamp(now, changedAt(data.entries[at])) }) }
}

/** Removes entries, keeping a note of when, and hands them back for Undo. */
export function removeEntries(data: Data, ids: readonly string[], now: number): { data: Data; removed: Entry[] } {
  const out = new Set(ids)
  const removed = data.entries.filter((e) => out.has(e.id))
  if (!removed.length) return { data, removed }
  const deleted = { ...data.deleted }
  for (const e of removed) deleted[e.id] = stamp(now, changedAt(e))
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

export const withAside = (data: Data, aside: number | undefined, now: number): Data => ({ ...data, aside, stamps: touch(data, "aside", now) })
export const withMuted = (data: Data, muted: string[], now: number): Data => ({ ...data, muted, stamps: touch(data, "muted", now) })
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
  { ...unknownInItem(list?.find((x) => x.id === item.id) ?? {}), ...item, at: stamp(item.at, known(data, list, item.id)) },
]

export const withPlanned = (data: Data, bill: PlannedBill): Data => ({ ...data, planned: placed(data, data.planned, bill) })
export const withoutPlanned = (data: Data, id: string, now: number): Data => ({
  ...data,
  planned: (data.planned ?? []).filter((b) => b.id !== id),
  deleted: { ...data.deleted, [id]: stamp(now, known(data, data.planned, id)) },
})

/** The one goal older versions know, kept equal to the first one while it's open. */
export function firstGoal(goals: readonly SavingGoal[] | undefined): Goal | undefined {
  const first = goals?.find((g) => g.id === FIRST_GOAL && !g.done)
  return first && first.amount > 0 ? { name: first.name, amount: first.amount } : undefined
}

/** Adds a goal, or changes one. Only one can take the savings that name no goal, so the newest to say so has it. */
export function withGoal(data: Data, goal: SavingGoal): Data {
  const others = goal.rest ? (data.goals ?? []).map(({ rest, ...g }) => (rest && g.id !== goal.id ? { ...g, at: stamp(goal.at, g.at) } : { ...g, ...(rest ? { rest } : {}) })) : data.goals
  const goals = placed(data, others, goal)
  // The first goal is written a second time for older versions, and its time is when that changed.
  const first = firstGoal(goals)
  const changed = first?.name !== data.goal?.name || first?.amount !== data.goal?.amount
  return { ...data, goals, goal: first, ...(changed ? { stamps: touch(data, "goal", goal.at) } : {}) }
}

/** Money moved out of a goal and left in savings for none: a line out and a line in, so it can be seen and undone. */
export const outOfGoal = (goal: string, amount: number, date: string, [out, back]: [string, string], now: number): Entry[] => [
  newEntry({ amount, income: true, note: "", category: "savings", goal }, date, out, now),
  newEntry({ amount, income: false, note: "", category: "savings" }, date, back, now + 1),
]

/** Gives savings to a goal, whatever they were for before. */
export function intoGoal(data: Data, ids: readonly string[], goal: string, now: number): Data {
  if (!ids.length) return data
  const moved = new Set(ids)
  return { ...data, entries: data.entries.map((e) => (moved.has(e.id) ? { ...e, goal, updatedAt: stamp(now, changedAt(e)) } : e)) }
}

/** Opens the id of a savings balance that was written down when a goal was removed, so an undo can find it. */
export const SAVINGS_KEPT = "kept:"
/**
 * Removes a goal. What was put aside for it stays in savings, for no goal or for the one that takes the rest. What was there
 * before Tally is written on the goal only, so it moves to the one that takes the rest. Without one, what savings come to is
 * written down as a balance, or that money would vanish with the goal. A balance you typed has it already.
 */
export function withoutGoal(data: Data, id: string, now: number): Data {
  const gone = data.goals?.find((g) => g.id === id)
  const rest = restOf((data.goals ?? []).filter((g) => g.id !== id))
  const today = localDate(new Date(now))
  if (gone?.start && !rest && !data.checks?.some((c) => c.of === "savings"))
    data = withCheck(data, { id: `${SAVINGS_KEPT}${id}`, of: "savings", date: today, amount: Math.max(0, savingsOf(data, today).total), at: now })
  if (gone?.start && rest) data = withGoal(data, { ...rest, start: (rest.start ?? 0) + gone.start, at: now })
  const goals = (data.goals ?? []).filter((g) => g.id !== id)
  return { ...data, goals, goal: firstGoal(goals), deleted: { ...data.deleted, [id]: stamp(now, known(data, data.goals, id)) }, stamps: touch(data, "goal", now) }
}

/** Adds a category of your own, or changes how one is set up. */
export const withCategory = (data: Data, category: CategorySetting): Data => ({ ...data, categories: placed(data, data.categories, category) })

/** Files entries under a category, whole ones: a split receipt keeps its parts. */
export function fileUnder(data: Data, ids: readonly string[], { category, own }: Pick<Entry, "category" | "own">, now: number): Data {
  if (!ids.length) return data
  const move = new Set(ids)
  const filed = (e: Entry): Entry => {
    const { own: _, ...rest } = e
    return { ...rest, category, ...(own ? { own } : {}), updatedAt: stamp(now, changedAt(e)) }
  }
  return { ...data, entries: data.entries.map((e) => (move.has(e.id) ? filed(e) : e)) }
}

/**
 * Puts entries whose own category is gone back in the built-in one it was like. Another phone can file one there before it
 * hears that the category was removed. It counts as an edit, so every copy ends up agreeing.
 */
export function settle(data: Data, now: number): Data {
  const known = new Set((data.categories ?? []).map((c) => c.id))
  const lost = (x: { own?: string }) => x.own !== undefined && !known.has(x.own)
  if (!data.entries.some((e) => lost(e) || e.parts?.some(lost))) return data
  const home = <T extends { own?: string }>(x: T): T => {
    if (!lost(x)) return x
    const { own: _, ...rest } = x
    return rest as T
  }
  return {
    ...data,
    entries: data.entries.map((e) => (lost(e) || e.parts?.some(lost) ? { ...home(e), ...(e.parts ? { parts: e.parts.map(home) } : {}), updatedAt: stamp(now, changedAt(e)) } : e)),
  }
}

/** Files everything in a category of your own under another built-in one: whole entries, parts of receipts, and bills. */
export function moveCategory(data: Data, id: string, like: ExpenseId, now: number): Data {
  const move = <T extends { own?: string; category: Entry["category"] }>(x: T): T => (x.own === id ? { ...x, category: like } : x)
  const holds = (e: Entry) => e.own === id || !!e.parts?.some((p) => p.own === id)
  return {
    ...data,
    entries: data.entries.map((e) => (holds(e) ? { ...move(e), ...(e.parts ? { parts: e.parts.map(move) } : {}), updatedAt: stamp(now, changedAt(e)) } : e)),
    ...(data.planned ? { planned: data.planned.map((p) => (p.own === id ? { ...move(p), at: stamp(now, p.at) } : p)) } : {}),
  }
}

/** Removes one of your own. What was in it goes back to the built-in category it was like, and its limits go with it. */
export function withoutCategory(data: Data, id: string, now: number): Data {
  const budgets = Object.entries(data.budgets ?? {}).map(([month, row]) => {
    if (!row.limits?.[id]) return [month, row] as const
    const { [id]: _, ...limits } = row.limits
    return [month, { ...row, limits, at: stamp(now, row.at) }] as const
  })
  const without = {
    ...data,
    ...(data.budgets ? { budgets: Object.fromEntries(budgets) } : {}),
    ...(data.planned ? { planned: data.planned.map(({ own, ...p }) => (own === id ? { ...p, at: stamp(now, p.at) } : { ...p, ...(own ? { own } : {}) })) } : {}),
    categories: (data.categories ?? []).filter((c) => c.id !== id),
    deleted: { ...data.deleted, [id]: stamp(now, known(data, data.categories, id)) },
  }
  return settle(without, now)
}

/** Puts back a category that was removed, with its limits, its bills and what was in it, as they were `before`. Later changes stay. */
export function restoreCategory(data: Data, before: Data, id: string, now: number): Data {
  const setting = before.categories?.find((c) => c.id === id)
  if (!setting) return data
  const were = new Map(before.entries.map((e) => [e.id, e]))
  const bills = new Set(before.planned?.filter((p) => p.own === id).map((p) => p.id))
  const back = <T extends { category: string; own?: string }>(x: T, was: { category: string; own?: string } | undefined): T =>
    was?.own === id && !x.own ? { ...x, category: was.category, own: id } : x
  const entries = data.entries.map((e) => {
    const was = were.get(e.id)
    if (!was || (was.own !== id && !was.parts?.some((p) => p.own === id))) return e
    const parts = e.parts?.map((p, i) => back(p, was.parts?.[i]))
    return { ...back(e, was), ...(parts ? { parts } : {}), updatedAt: stamp(now, changedAt(e)) }
  })
  const budgets = Object.entries(data.budgets ?? {}).map(([month, row]) => {
    const limit = before.budgets?.[month]?.limits?.[id]
    return [month, limit ? { ...row, limits: { ...row.limits, [id]: limit }, at: stamp(now, row.at) } : row] as const
  })
  return withCategory(
    {
      ...data,
      entries,
      ...(data.budgets ? { budgets: Object.fromEntries(budgets) } : {}),
      ...(data.planned ? { planned: data.planned.map((p) => (bills.has(p.id) ? { ...back(p, { category: setting.like ?? p.category, own: id }), at: stamp(now, p.at) } : p)) } : {}),
    },
    { ...setting, at: now }
  )
}

/**
 * Adds a balance just typed. Whatever was written on that day until now is in it, and it's the one that counts, also when
 * the phone's clock was set back since: it's stamped later than all of that.
 */
export function withCheck(data: Data, check: Check): Data {
  const before = [...data.entries.filter((e) => e.date === check.date).map((e) => e.createdAt), ...(data.checks ?? []).filter((c) => c.of === check.of && c.date === check.date).map((c) => c.at)]
  return { ...data, checks: placed(data, data.checks, { ...check, at: before.reduce((latest, at) => Math.max(latest, at + 1), check.at) }) }
}
/** Logs what a balance found missing, as if typed just before it, so the balance still says what you have. */
export function logMissing(data: Data, entry: Entry, checkId: string): Data {
  const check = data.checks?.find((c) => c.id === checkId)
  return check ? { ...data, entries: [...data.entries, { ...entry, date: check.date, createdAt: check.at - 1 }] } : addEntries(data, [entry])
}
export const withoutCheck = (data: Data, id: string, now: number): Data => ({
  ...data,
  checks: (data.checks ?? []).filter((c) => c.id !== id),
  deleted: { ...data.deleted, [id]: stamp(now, known(data, data.checks, id)) },
})

/** Marks a day as one with nothing spent: a zero, where an empty day is only a gap in the log. */
export const withQuiet = (data: Data, date: string, now: number): Data =>
  data.quiet?.includes(date) ? data : { ...data, quiet: [...(data.quiet ?? []), date].sort(), stamps: touch(data, `quiet:${date}`, now) }
export const withoutQuiet = (data: Data, date: string, now: number): Data => ({ ...data, quiet: (data.quiet ?? []).filter((d) => d !== date), stamps: touch(data, `quiet:${date}`, now) })

/** Keeps one vote per tip (the latest) and the last 200 in all. */
export const withVote = (data: Data, vote: TipVote): Data => ({ ...data, votes: placed(data, data.votes, vote).slice(-200) })
