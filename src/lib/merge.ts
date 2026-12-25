// Merging two copies of the notebook: another tab's, a backup's, one day another phone's. Per item, the latest change
// wins, a delete counts as a change, and the result doesn't depend on which copy came first or how often it's repeated.
import {
  CADENCES,
  FIRST_GOAL,
  isAmountLike,
  isDay,
  isExpenseId,
  isMonth,
  isOwnId,
  readEntry,
  type BudgetRow,
  type CategorySetting,
  type Check,
  type Data,
  type Entry,
  type PlannedBill,
  type SavingGoal,
  type TipVote,
} from "./model.ts"
import { monthOf } from "./dates.ts"
import { changedAt, firstGoal } from "./ledger.ts"

/** Text that is the same for the same content, whatever order its keys were written in. */
const canonical = (x: unknown): string =>
  x && typeof x === "object"
    ? Array.isArray(x)
      ? `[${x.map(canonical).join()}]`
      : `{${Object.keys(x)
          .sort()
          .filter((k) => (x as Record<string, unknown>)[k] !== undefined)
          .map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`)
          .join()}}`
    : JSON.stringify(x)

/** The newer of two; at the same instant, whichever reads later as text, so both sides pick the same one. */
function newer<T>(a: T, b: T, at: (x: T) => number): T {
  if (at(a) !== at(b)) return at(a) > at(b) ? a : b
  // Nearly every pair is the same entry twice, which the cheap comparison settles.
  if (a === b || JSON.stringify(a) === JSON.stringify(b)) return a
  return canonical(a) >= canonical(b) ? a : b
}

/** A record's own value: a bill called "constructor" isn't what every object has under that name. */
const own = <T>(record: Record<string, T> | undefined, key: string): T | undefined => (record && Object.hasOwn(record, key) ? record[key] : undefined)

function mergeById<T>(a: readonly T[] = [], b: readonly T[] = [], id: (x: T) => string, at: (x: T) => number, deleted: Record<string, number>): T[] {
  const byId = new Map<string, T>()
  for (const list of [a, b]) {
    for (const x of list) {
      const seen = byId.get(id(x))
      byId.set(id(x), seen ? newer(seen, x, at) : x)
    }
  }
  return [...byId.values()].filter((x) => !((own(deleted, id(x)) ?? -Infinity) >= at(x)))
}

const latest = (a: Record<string, number> = {}, b: Record<string, number> = {}) => {
  const out = { ...a }
  for (const [k, n] of Object.entries(b)) out[k] = Math.max(n, own(out, k) ?? 0)
  return out
}

const filled = <T extends object>(x: T): T | undefined => (Object.keys(x).length ? x : undefined)

export function merge(a: Data, b: Data): Data {
  const deleted = latest(a.deleted, b.deleted)
  const stamps = latest(a.stamps, b.stamps)
  // A setting from the side that changed it last. When neither says, the side that has one.
  const pick = <T>(key: string, x: T | undefined, y: T | undefined): T | undefined => {
    const [p, q] = [own(a.stamps, key) ?? 0, own(b.stamps, key) ?? 0]
    if (p !== q) return p > q ? x : y
    return x === undefined || y === undefined ? (x ?? y) : canonical(x) >= canonical(y) ? x : y
  }

  const budgets: Record<string, BudgetRow> = { ...a.budgets }
  for (const [m, row] of Object.entries(b.budgets ?? {})) budgets[m] = budgets[m] ? newer(budgets[m], row, (r) => r.at) : row
  const lastMonth = Object.keys(budgets).sort().at(-1)

  const bills: NonNullable<Data["bills"]> = {}
  for (const item of new Set([...Object.keys(a.bills ?? {}), ...Object.keys(b.bills ?? {})])) {
    const answer = pick(`bill:${item}`, own(a.bills, item), own(b.bills, item))
    if (answer) bills[item] = answer
  }

  const merged: Data = {
    entries: mergeById<Entry>(a.entries, b.entries, (e) => e.id, changedAt, deleted),
    budget: lastMonth ? budgets[lastMonth].amount : a.budget && b.budget ? Math.max(a.budget, b.budget) : a.budget || b.budget,
    budgets: filled(budgets),
    carry: pick("carry", a.carry, b.carry),
    goals: mergeById<SavingGoal>(
      a.goals,
      b.goals,
      (g) => g.id,
      (g) => g.at,
      deleted
    ),
    aside: pick("aside", a.aside, b.aside),
    muted: pick("muted", a.muted, b.muted),
    categories: mergeById<CategorySetting>(
      a.categories,
      b.categories,
      (c) => c.id,
      (c) => c.at,
      deleted
    ),
    votes: mergeById<TipVote>(
      a.votes,
      b.votes,
      (v) => v.id,
      (v) => v.at,
      {}
    )
      .sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1))
      .slice(-200),
    bills: filled(bills),
    planned: mergeById<PlannedBill>(
      a.planned,
      b.planned,
      (p) => p.id,
      (p) => p.at,
      deleted
    ),
    checks: mergeById<Check>(
      a.checks,
      b.checks,
      (c) => c.id,
      (c) => c.at,
      deleted
    ),
    quiet: [...new Set([...(a.quiet ?? []), ...(b.quiet ?? [])])].filter((day) => pick(`quiet:${day}`, a.quiet?.includes(day), b.quiet?.includes(day))).sort(),
    deleted: filled(deleted),
    stamps: filled(stamps),
  }
  merged.goal = firstGoal(merged.goals)
  for (const key of Object.keys(merged) as (keyof Data)[]) {
    const value = merged[key]
    if (value === undefined || (key !== "entries" && Array.isArray(value) && !value.length)) delete merged[key]
  }
  return merged
}

const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
const records = <T>(x: unknown, read: (value: unknown, key: string) => T | null): Record<string, T> | undefined => {
  if (!isRecord(x)) return undefined
  const out: Record<string, T> = {}
  for (const [k, v] of Object.entries(x)) {
    const value = read(v, k)
    if (value !== null) out[k] = value
  }
  return filled(out)
}
const time = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null)

/**
 * A notebook from outside, rebuilt field by field from what Tally knows. Anything unreadable is left out and counted, never
 * guessed at. Null when it isn't a notebook at all.
 */
export function readData(x: unknown): { data: Data; skipped: number } | null {
  if (!isRecord(x) || !Array.isArray(x.entries)) return null
  const read = x.entries.map(readEntry).filter((e): e is Entry => !!e)
  // A damaged copy can hold an entry twice: its newest version counts, once.
  const data: Data = { entries: mergeById(read, [], (e) => e.id, changedAt, {}), budget: isAmountLike(x.budget) ? x.budget : 0 }
  const put = <K extends keyof Data>(key: K, value: Data[K] | undefined) => {
    if (value !== undefined && !(Array.isArray(value) && !value.length)) data[key] = value
  }
  put(
    "budgets",
    records(x.budgets, (row, month) => {
      if (!isMonth(month) || !isRecord(row) || !(isAmountLike(row.amount) || row.amount === 0)) return null
      const limits = records(row.limits, (n, c) => ((isExpenseId(c) || isOwnId(c)) && isAmountLike(n) ? n : null))
      return { amount: row.amount as number, at: time(row.at) ?? 0, ...(limits ? { limits } : {}) }
    })
  )
  if (isRecord(x.carry) && typeof x.carry.auto === "boolean") {
    const months = records(x.carry.months, (v, m) => (isMonth(m) && (v === "carry" || v === "fresh") ? v : null))
    data.carry = { auto: x.carry.auto, ...(months ? { months } : {}) }
  }
  const optional = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v)
  put(
    "goals",
    list(x.goals).filter(
      (g): g is SavingGoal =>
        isRecord(g) &&
        typeof g.id === "string" &&
        !!g.id &&
        typeof g.name === "string" &&
        (isAmountLike(g.amount) || g.amount === 0) &&
        time(g.at) !== null &&
        [g.by, g.from].every((d) => optional(d, isDay)) &&
        optional(g.each, isAmountLike) &&
        optional(g.again, (v) => v === "year" || v === "refill") &&
        optional(g.done, isDay) &&
        optional(g.art, (v) => typeof v === "string") &&
        optional(g.start, Number.isSafeInteger) &&
        [g.rest, g.first].every((v) => optional(v, (b) => typeof b === "boolean"))
    )
  )
  // A notebook from before there were several goals: its one goal took everything that was saved.
  if (!x.goals && isRecord(x.goal) && typeof x.goal.name === "string" && isAmountLike(x.goal.amount))
    data.goals = [{ id: FIRST_GOAL, name: x.goal.name, amount: x.goal.amount, rest: true, at: (isRecord(x.stamps) && time(x.stamps.goal)) || 0 }]
  data.goal = firstGoal(data.goals)
  if (!data.goal) delete data.goal
  if (typeof x.aside === "number" && x.aside > 0 && x.aside <= 100) data.aside = x.aside
  put(
    "muted",
    list(x.muted).filter((t): t is string => typeof t === "string")
  )
  put(
    "categories",
    list(x.categories).filter(
      (c): c is CategorySetting =>
        isRecord(c) &&
        typeof c.name === "string" &&
        time(c.at) !== null &&
        (isExpenseId(c.id) || (isOwnId(c.id) && isExpenseId(c.like) && !!c.name)) &&
        (c.art === undefined || typeof c.art === "string") &&
        [c.need, c.hidden].every((b) => b === undefined || typeof b === "boolean")
    )
  )
  put(
    "votes",
    list(x.votes).filter(
      (v): v is TipVote =>
        isRecord(v) &&
        typeof v.id === "string" &&
        typeof v.kind === "string" &&
        (v.vote === 1 || v.vote === -1) &&
        time(v.at) !== null &&
        isRecord(v.features) &&
        Object.values(v.features).every((n) => typeof n === "number")
    )
  )
  put(
    "bills",
    records(x.bills, (v) => (v === "bill" || v === "not" ? v : null))
  )
  put(
    "planned",
    list(x.planned).filter(
      (p): p is PlannedBill =>
        isRecord(p) &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        isAmountLike(p.amount) &&
        isExpenseId(p.category) &&
        (p.own === undefined || isOwnId(p.own)) &&
        typeof p.every === "string" &&
        Object.hasOwn(CADENCES, p.every) &&
        isDay(p.from) &&
        (p.times === undefined || isAmountLike(p.times)) &&
        (p.item === undefined || typeof p.item === "string") &&
        time(p.at) !== null
    )
  )
  put(
    "checks",
    list(x.checks).filter(
      (c): c is Check => isRecord(c) && typeof c.id === "string" && (c.of === "cash" || c.of === "savings") && isDay(c.date) && time(c.at) !== null && Number.isSafeInteger(c.amount)
    )
  )
  // One number for every month is how budgets used to be kept: write it down under the notebook's first month.
  if (data.budget && !data.budgets && data.entries.length) data.budgets = { [monthOf(data.entries.reduce((m, e) => (e.date < m ? e.date : m), data.entries[0].date))]: { amount: data.budget, at: 0 } }
  put("quiet", list(x.quiet).filter(isDay))
  put("deleted", records(x.deleted, time))
  put("stamps", records(x.stamps, time))
  return { data, skipped: x.entries.length - read.length }
}
