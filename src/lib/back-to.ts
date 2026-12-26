// Taking back a restore. Putting the old notebook in place of the new one isn't enough: the second copy already has what the
// file brought, and the next save would merge it in again. So everything is put back as a change of its own, later than the
// file's.
import { bookOf } from "./book.ts"
import { budgetFor } from "./budget.ts"
import { localDate, monthOf } from "./dates.ts"
import { changedAt, firstGoal, stamp } from "./ledger.ts"
import type { BudgetRow, Data } from "./model.ts"

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The notebook as it was `before`. What the file couldn't be read of stays, out of every figure. */
export function backTo(data: Data, before: Data, now: number): Data {
  const deleted = { ...data.deleted }
  const stamps = { ...data.stamps }

  /** What came goes, and what was changed or removed is there again. */
  function list<T extends { id: string }>(was: readonly T[] = [], is: readonly T[] = [], at: (x: T) => number, stamped: (x: T, at: number) => T): T[] {
    const were = new Set(was.map((x) => x.id))
    const here = new Map(is.map((x) => [x.id, x]))
    for (const x of is) if (!were.has(x.id)) deleted[x.id] = stamp(now, Math.max(at(x), deleted[x.id] ?? 0))
    return was.map((x) => {
      const y = here.get(x.id)
      if (y && same(x, y)) return x
      const back = stamped(x, stamp(now, Math.max(at(x), y ? at(y) : 0, deleted[x.id] ?? 0)))
      delete deleted[x.id]
      return back
    })
  }
  const items = <T extends { id: string; at: number }>(was?: readonly T[], is?: readonly T[]) => list(was, is, (x) => x.at, (x, at) => ({ ...x, at })) // prettier-ignore

  /** A setting with a time of its own. */
  function setting<T>(key: string, was: T, is: T): T {
    if (!same(was, is)) stamps[key] = stamp(now, stamps[key])
    return was
  }
  const names = [...new Set([...Object.keys(before.bills ?? {}), ...Object.keys(data.bills ?? {})])]
  const bills = Object.fromEntries(names.flatMap((name) => ((was) => (was ? [[name, was]] : []))(setting(`bill:${name}`, before.bills?.[name], data.bills?.[name]))))
  const days = [...new Set([...(before.quiet ?? []), ...(data.quiet ?? [])])].sort()
  // A month's budget can't be removed, only said again: it's the one that was in force there. The one number of an older
  // notebook held from its first month on.
  const since = !before.budgets && before.budget > 0 && data.budgets ? monthOf(bookOf(before.entries).first ?? localDate(new Date(now))) : null
  const budgets: Record<string, BudgetRow> = {
    ...(since ? { [since]: { amount: before.budget, at: now } } : {}),
    ...Object.fromEntries(
      Object.entries(data.budgets ?? {}).map(([month, row]) => {
        const was = budgetFor(before, month)
        const [amount, limits] = [was?.amount ?? 0, was?.limits]
        return [month, amount === row.amount && same(limits, row.limits) ? row : { amount, ...(limits ? { limits } : {}), at: stamp(now, row.at) }]
      })
    ),
  }
  const last = Object.keys(budgets).sort().at(-1)
  const goals = items(before.goals, data.goals)
  if (!same(before.goal, data.goal)) stamps.goal = stamp(now, stamps.goal)
  return {
    ...data,
    entries: list(before.entries, data.entries, changedAt, (e, updatedAt) => ({ ...e, updatedAt })),
    goals,
    goal: firstGoal(goals),
    planned: items(before.planned, data.planned),
    checks: items(before.checks, data.checks),
    categories: items(before.categories, data.categories),
    votes: items(before.votes, data.votes),
    ...(last ? { budgets, budget: budgets[last].amount } : { budget: before.budget }),
    bills,
    quiet: days.filter((day) => setting(`quiet:${day}`, !!before.quiet?.includes(day), !!data.quiet?.includes(day))),
    carry: setting("carry", before.carry, data.carry),
    aside: setting("aside", before.aside, data.aside),
    muted: setting("muted", before.muted, data.muted),
    deleted,
    stamps,
  }
}
