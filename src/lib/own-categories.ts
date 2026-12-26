// Your own categories: adding one, removing one and putting it back, and moving what's in it. Pure functions like the rest of
// the ledger, in a file of their own because only the sheets that arrange categories need them.
import { changedAt, known, placed, settle, stamp } from "./ledger.ts"
import type { CategorySetting, Data, Entry, ExpenseId } from "./model.ts"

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
