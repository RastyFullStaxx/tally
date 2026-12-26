// Merging two copies of the notebook: another tab's, a backup's, one day another phone's. Per item, the latest change
// wins, a delete counts as a change, and the result doesn't depend on which copy came first or how often it's repeated.
import {
  CADENCES,
  FIRST_GOAL,
  fields,
  isAmountLike,
  isDay,
  isExpenseId,
  isMonth,
  isOwnId,
  readEntry,
  unknownIn,
  type BudgetRow,
  type Carry,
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

/**
 * The newer of two. At the same instant it's the one with more in it, because an older version of the app leaves out what it
 * doesn't know, and then whichever reads later as text, so both sides pick the same one.
 */
function newer<T>(a: T, b: T, at: (x: T) => number): T {
  if (at(a) !== at(b)) return at(a) > at(b) ? a : b
  // Nearly every pair is the same entry twice, which the cheap comparison settles.
  if (a === b || JSON.stringify(a) === JSON.stringify(b)) return a
  const [p, q] = [canonical(a), canonical(b)]
  return (p.length === q.length ? p >= q : p.length > q.length) ? a : b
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

const ROW = fields<BudgetRow>({ amount: 1, limits: 1, at: 1 })
const CARRY = fields<Carry>({ auto: 1, months: 1 })
/** Everything at the top of a notebook, and of a backup file, whose first lines aren't part of the notebook. */
const TOP: ReadonlySet<string> = new Set([
  ...fields<Data>({
    ...{ entries: 1, budget: 1, budgets: 1, carry: 1, goal: 1, goals: 1, aside: 1, muted: 1, categories: 1, votes: 1 },
    ...{ bills: 1, planned: 1, checks: 1, quiet: 1, deleted: 1, stamps: 1, unread: 1 },
  }),
  ...["app", "version", "exportedAt", "contains"],
])

/** The id and the time of something this version can't read, as far as it has them: everything in a notebook does. */
const idIn = (x: unknown) => (isRecord(x) && typeof x.id === "string" ? x.id : canonical(x))
const timeIn = (x: unknown) => (isRecord(x) ? (time(x.updatedAt) ?? time(x.createdAt) ?? time(x.at) ?? 0) : 0)
/** Two lists of such things as one, by the rules every list goes by, in an order that doesn't depend on which came first. */
const mergeUnknown = (a: readonly unknown[], b: readonly unknown[], deleted: Record<string, number>): unknown[] =>
  mergeById(a, b, idIn, timeIn, deleted)
    .map((x) => ({ x, text: canonical(x) }))
    .sort((p, q) => (p.text < q.text ? -1 : 1))
    .map(({ x }) => x)

/** Whether a list can be put together one by one: things with an id of their own. Any other list keeps its order and its doubles. */
const areItems = (x: unknown) => x === undefined || (Array.isArray(x) && x.every((v) => isRecord(v) && typeof v.id === "string") && new Set(x.map((v) => (v as { id: string }).id)).size === x.length)

export function merge(a: Data, b: Data): Data {
  const deleted = latest(a.deleted, b.deleted)
  const stamps = latest(a.stamps, b.stamps)
  // A setting from the side that changed it last. When neither says, the side that has one.
  const pick = <T>(key: string, x: T | undefined, y: T | undefined): T | undefined => {
    const [p, q] = [own(a.stamps, key) ?? 0, own(b.stamps, key) ?? 0]
    if (p !== q) return p > q ? x : y
    if (x === undefined || y === undefined) return x === undefined ? y : x
    return canonical(x) >= canonical(y) ? x : y
  }

  const budgets: Record<string, BudgetRow> = { ...a.budgets }
  for (const [m, row] of Object.entries(b.budgets ?? {})) budgets[m] = budgets[m] ? newer(budgets[m], row, (r) => r.at) : row
  const lastMonth = Object.keys(budgets).sort().at(-1)

  const bills: NonNullable<Data["bills"]> = {}
  for (const item of new Set([...Object.keys(a.bills ?? {}), ...Object.keys(b.bills ?? {})])) {
    const answer = pick(`bill:${item}`, own(a.bills, item), own(b.bills, item))
    if (answer) bills[item] = answer
  }

  // What a newer version keeps at the top. A list there is put together item by item; anything else is taken whole.
  const [inA, inB] = [unknownIn(a, TOP), unknownIn(b, TOP)]
  const unknown = [...new Set([...Object.keys(inA), ...Object.keys(inB)])].sort().map((key): [string, unknown] => {
    const [x, y] = [own(inA, key), own(inB, key)]
    const [p, q] = [areItems(x), areItems(y)]
    if (own(stamps, key) !== undefined || (!p && !q)) return [key, pick(key, x, y)]
    // A list here and something else there: the something else, so the order of merging never matters.
    return [key, p && q ? mergeUnknown(list(x), list(y), deleted) : p ? y : x]
  })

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
      deleted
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
    ...Object.fromEntries(unknown),
  }
  if (a.unread || b.unread) {
    // A version of the same thing that can be read, and is as new, takes its place.
    const known: { id: string }[] = [merged.entries, merged.goals ?? [], merged.planned ?? [], merged.checks ?? [], merged.categories ?? [], merged.votes ?? []].flat()
    const read = new Map(known.map((x) => [x.id, timeIn(x)]))
    merged.unread = mergeUnknown(a.unread ?? [], b.unread ?? [], deleted).filter((x) => !((read.get(idIn(x)) ?? -Infinity) >= timeIn(x)))
  }
  merged.goal = firstGoal(merged.goals)
  for (const key of Object.keys(merged) as (keyof Data)[]) {
    const value = merged[key]
    if (value === undefined || (key !== "entries" && Array.isArray(value) && !value.length)) delete merged[key]
  }
  return merged
}

/** Whether merging something into `to` gave anything new. Merging a copy with itself puts it in the same form. */
export const changed = (to: Data, merged: Data) => JSON.stringify(merged) !== JSON.stringify(merge(to, to))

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
 * A notebook from outside, rebuilt field by field from what Tally knows. What it doesn't know stays beside that as it came,
 * and what it can't read is put in `unread`: never guessed at, never counted, never thrown away. `skipped` is how many of
 * the entries that was. Null when it isn't a notebook at all.
 */
export function readData(x: unknown): { data: Data; skipped: number } | null {
  if (!isRecord(x) || !Array.isArray(x.entries)) return null
  const unread: unknown[] = []
  const waiting = new Set(list(x.unread).filter(isRecord))
  /** The things in a list that can be read. The others are set aside. */
  const sift = <T>(from: unknown, read: (item: unknown) => T | null): T[] =>
    list(from).flatMap((item) => {
      const good = read(item)
      if (good === null && isRecord(item)) unread.push(item)
      return good === null ? [] : [good]
    })
  /** What an older version set aside may be clear to this one. */
  const again = <T>(read: (item: unknown) => T | null): T[] => {
    const good = [...waiting].flatMap((item): [Record<string, unknown>, T][] => {
      const known = read(item)
      return known === null ? [] : [[item, known]]
    })
    for (const [item] of good) waiting.delete(item)
    return good.map(([, known]) => known)
  }
  const keep = <T>(from: unknown, fits: (item: unknown) => item is T): T[] => {
    const read = (item: unknown) => (fits(item) && (item as { id?: string }).id !== "__proto__" ? item : null)
    return [...sift(from, read), ...again(read)]
  }
  const read = sift(x.entries, readEntry)
  // A damaged copy can hold an entry twice: its newest version counts, once.
  const data: Data = { entries: mergeById(read, again(readEntry), (e) => e.id, changedAt, {}), budget: isAmountLike(x.budget) ? x.budget : 0 }
  const put = <K extends keyof Data>(key: K, value: Data[K] | undefined) => {
    if (value !== undefined && !(Array.isArray(value) && !value.length)) data[key] = value
  }
  put(
    "budgets",
    records(x.budgets, (row, month) => {
      if (!isMonth(month) || !isRecord(row) || !(isAmountLike(row.amount) || row.amount === 0)) return null
      const limits = records(row.limits, (n, c) => ((isExpenseId(c) || isOwnId(c)) && isAmountLike(n) ? n : null))
      return { ...unknownIn(row, ROW), amount: row.amount as number, at: time(row.at) ?? 0, ...(limits ? { limits } : {}) }
    })
  )
  if (isRecord(x.carry) && typeof x.carry.auto === "boolean") {
    const months = records(x.carry.months, (v, m) => (isMonth(m) && (v === "carry" || v === "fresh") ? v : null))
    data.carry = { ...unknownIn(x.carry, CARRY), auto: x.carry.auto, ...(months ? { months } : {}) }
  }
  const optional = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v)
  put(
    "goals",
    keep(
      x.goals,
      (g): g is SavingGoal =>
        isRecord(g) &&
        g.every === undefined && // a bill has a name and an amount too
        typeof g.id === "string" &&
        !!g.id &&
        typeof g.name === "string" &&
        (isAmountLike(g.amount) || g.amount === 0) &&
        time(g.at) !== null &&
        [g.by, g.from, g.since].every((d) => optional(d, isDay)) &&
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
    keep(
      x.categories,
      (c): c is CategorySetting =>
        isRecord(c) &&
        typeof c.name === "string" &&
        time(c.at) !== null &&
        (isExpenseId(c.id) || (isOwnId(c.id) && isExpenseId(c.like) && !!c.name)) &&
        (c.art === undefined || typeof c.art === "string") &&
        [c.need, c.hidden].every((b) => b === undefined || typeof b === "boolean")
    )
  )
  // A category of your own that can't be read still has entries in it. Something older stands in for it, so they stay where
  // they are and the real one takes over in a version that can read it.
  for (const c of [...waiting, ...unread].filter(isRecord)) {
    if (!isOwnId(c.id) || data.categories?.some((known) => known.id === c.id)) continue
    const stand = { id: c.id, name: typeof c.name === "string" && c.name ? c.name : "Your own", like: isExpenseId(c.like) ? c.like : ("other" as const), at: timeIn(c) - 1 }
    data.categories = [...(data.categories ?? []), stand]
  }
  put(
    "votes",
    keep(
      x.votes,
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
    keep(
      x.planned,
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
        // The form stops at 600 too: a bill with millions of payments takes the screens down.
        (p.times === undefined || (isAmountLike(p.times) && p.times <= 600)) &&
        (p.item === undefined || typeof p.item === "string") &&
        time(p.at) !== null
    )
  )
  put(
    "checks",
    keep(x.checks, (c): c is Check => isRecord(c) && typeof c.id === "string" && (c.of === "cash" || c.of === "savings") && isDay(c.date) && time(c.at) !== null && Number.isSafeInteger(c.amount))
  )
  // One number for every month is how budgets used to be kept: write it down under the notebook's first month.
  if (data.budget && !data.budgets && data.entries.length) data.budgets = { [monthOf(data.entries.reduce((m, e) => (e.date < m ? e.date : m), data.entries[0].date))]: { amount: data.budget, at: 0 } }
  put("quiet", list(x.quiet).filter(isDay))
  put("deleted", records(x.deleted, time))
  put("stamps", records(x.stamps, time))
  put("unread", mergeUnknown([...waiting, ...unread], [], {}))
  return { data: { ...data, ...unknownIn(x, TOP) }, skipped: x.entries.length - read.length }
}
