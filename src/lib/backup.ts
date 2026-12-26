// Getting data out and back in: the JSON backup (and restoring it) and the CSV for spreadsheets.
import { isEmpty, isExpense, isIncome, isLoan, isSaving, paidOfMine, spending, type Data, type Entry, type SavingGoal } from "./model.ts"
import { budgetFor } from "./budget.ts"
import { BUILT_IN, categoriesOf, keyOf, type Categories } from "./categories.ts"
import { localDate, monthOf, pad } from "./dates.ts"
import { capitalize, count, formatPeso } from "./format.ts"
import { restoreGoal } from "./goal-plans.ts"
import { goalOf, restOf } from "./goals.ts"
import { changedAt, placed, restoreEntries, withPlanned } from "./ledger.ts"
import { changed, merge, readData } from "./merge.ts"
import { restoreCategory } from "./own-categories.ts"

export type Summary = { entries: number; first: string | null; last: string | null }

export function summarize(data: Data): Summary {
  const dates = data.entries.map((e) => e.date).sort()
  return { entries: data.entries.length, first: dates[0] ?? null, last: dates.at(-1) ?? null }
}

/**
 * The backup file's text. It starts by saying what's inside, so a file can be checked by eye and a cut-off one is caught
 * when it's restored. Null when there's nothing to back up: an empty file that looks like a good backup loses everything.
 */
export function toBackup(data: Data, now = new Date()): string | null {
  if (isEmpty(data)) return null
  const { entries, first, last } = summarize(data)
  return JSON.stringify({ app: "tally", version: 2, exportedAt: now.toISOString(), contains: { entries, first, last }, ...data }, null, 2)
}

/** What was in a notebook and isn't here any more, besides settings. */
export type Gone = Required<Pick<Data, "entries" | "goals" | "planned" | "checks" | "categories">>

export type Restore = {
  data: Data
  file: Data // the notebook in the file, to bring back from it what was removed here
  added: number // entries that weren't here
  updated: number // entries the file had a newer version of
  kept: number // entries that were changed here since, which stay as they are
  also: string[] // what else it brings, in words: "2 bills", "Baguio trip in place of Laptop"
  stranger: boolean // there's a notebook here and the file has nothing of it, so it may be somebody else's
  skipped: number // things in the file that can't be read. They're kept, out of every figure
  unreadable: number // how many of those weren't here already
  gone: Gone // what the file has and was removed here later. Kept out unless it's asked for
  made: { at: number; entries: number } | null // when the file was saved, and with how many entries
}

/** Whether one version of a thing has all that's in another. */
const holds = (more: unknown, less: unknown): boolean =>
  less && typeof less === "object" ? !!more && typeof more === "object" && Object.entries(less).every(([k, v]) => holds((more as Record<string, unknown>)[k], v)) : more === less
/** A later change to an entry, or the same one with what an older version of the app leaves out when it saves: its goal, its category. */
const improves = (theirs: Entry, ours: Entry) => changedAt(theirs) > changedAt(ours) || (changedAt(theirs) === changedAt(ours) && holds(theirs, ours) && !holds(ours, theirs))
/** Whether two versions of an entry say the same, whenever each was saved. */
const alike = (a: Entry, b: Entry) => holds({ ...a, updatedAt: 0 }, { ...b, updatedAt: 0 }) && holds({ ...b, updatedAt: 0 }, { ...a, updatedAt: 0 })

/**
 * A file from another notebook can have its own goal that takes the savings naming none. The one here goes on doing that,
 * and what the file's goal took gets its name: "save 700" for Baguio trip isn't for Laptop, nor the other way around.
 */
function withItsOwnGoal(here: Data, file: Data): Data {
  const [mine, theirs] = [restOf(here.goals ?? []), restOf(file.goals ?? [])]
  // One that knows the goal here, or has an older version of its own, is this notebook. There the newest choice counts.
  if (!mine || !theirs || file.goals!.some((g) => g.id === mine.id) || here.goals!.some((g) => g.id === theirs.id && g.at > theirs.at)) return file
  return {
    ...file,
    goals: file.goals!.map(({ rest, ...g }) => (rest && g.id !== theirs.id ? { ...g, rest } : g)),
    entries: file.entries.map((e) => (isSaving(e) && goalOf(e, file.goals!) === theirs.id ? { ...e, goal: theirs.id } : e)),
  }
}

/**
 * The file without what would replace something newer here, or remove it. A setting with no time on it is from before Tally
 * kept them, so nothing says it's newer than the one here. merge() can't tell either and picks one by its text, which is
 * right for two phones that have to agree, and wrong for a file put back by hand.
 */
function asAnAddition(here: Data, file: Data): Data {
  const newer = (key: string) => (file.stamps?.[key] ?? 0) > (here.stamps?.[key] ?? 0)
  /** The things in a list that aren't here yet, or are newer than what is. */
  const fresh = <T extends { id: string }>(theirs: readonly T[] | undefined, ours: readonly T[] | undefined, at: (x: T) => number) => {
    const had = new Map(ours?.map((x) => [x.id, at(x)]))
    return theirs?.filter((x) => at(x) > (had.get(x.id) ?? -Infinity))
  }
  const at = (x: { at: number }) => x.at
  const ours = new Map(here.entries.map((e) => [e.id, e]))
  // Something the file doesn't have isn't an answer to put back, however late it was cleared.
  const has = (d: Data, key: string) =>
    key.startsWith("bill:") ? Object.hasOwn(d.bills ?? {}, key.slice(5)) : key.startsWith("quiet:") ? !!d.quiet?.includes(key.slice(6)) : (d as unknown as Record<string, unknown>)[key] !== undefined
  const stamps = Object.fromEntries(Object.entries(file.stamps ?? {}).filter(([key]) => has(file, key) || !has(here, key)))
  const kept = (key: "carry" | "aside" | "muted") => here[key] !== undefined && !(newer(key) && has(file, key))
  const answers = Object.entries(here.bills ?? {}).filter(([item]) => !newer(`bill:${item}`))
  // A month's budget holds until a later one is set, so it's held against the one in force here that month, whenever that began.
  const inForce = (month: string): number => {
    const since = Object.keys(here.budgets ?? {}).filter((m) => m <= month)
    return since.length ? here.budgets![since.reduce((a, b) => (b > a ? b : a))].at : !here.budgets && here.budget > 0 ? 0 : -1
  }
  const budgets = Object.fromEntries(Object.entries(file.budgets ?? {}).filter(([month, row]) => row.at > inForce(month)))
  const ids = new Set([here.entries, here.goals ?? [], here.planned ?? [], here.checks ?? [], here.categories ?? [], (here.unread ?? []) as { id: string }[]].flat().map((x: { id: string }) => x.id))
  return {
    ...file,
    entries: file.entries.filter((e) => !ours.has(e.id) || improves(e, ours.get(e.id)!)),
    planned: fresh(file.planned, here.planned, at),
    checks: fresh(file.checks, here.checks, at),
    categories: fresh(file.categories, here.categories, at),
    // A goal from a file made before there were several has no time of its own.
    goals: fresh(file.goals, here.goals, at),
    stamps,
    budget: here.budget ? 0 : file.budget,
    budgets: Object.keys(budgets).length ? budgets : undefined,
    ...(kept("carry") ? { carry: here.carry } : {}),
    ...(kept("aside") ? { aside: here.aside } : {}),
    ...(kept("muted") ? { muted: here.muted } : {}),
    bills: { ...file.bills, ...Object.fromEntries(answers) },
    deleted: Object.fromEntries(Object.entries(file.deleted ?? {}).filter(([id]) => !ids.has(id))),
  }
}

type Item = { id: string; name?: string }
/** What one of the things in a list is called on screen. A balance has no name. */
const nameIn = (data: Data, key: "goals" | "planned" | "checks" | "categories", x: Item) =>
  key === "categories" ? categoriesOf(data.categories).get(x.id).name : key === "planned" ? capitalize(x.name!) : x.name

/** What a restore brings besides entries, in words. What it puts in the place of something here is said by name. */
function alsoBrings(here: Data, data: Data, month: string): string[] {
  // As merge writes it, so only a real difference counts. What was deleted, and when things changed, isn't something to have.
  const same = merge(here, here)
  const differs = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y)
  /** What's new in a list, what takes the place of something, and what's there already and changes. */
  const inList = (key: "goals" | "planned" | "checks" | "categories", one: string, many?: string) => {
    const had = new Map<string, Item>(same[key]?.map((x) => [x.id, x]))
    const items: Item[] = data[key] ?? []
    const added = items.filter((x) => !had.has(x.id)).length
    const changes = items.filter((x) => had.has(x.id) && differs(had.get(x.id), x))
    const replaced = changes.map((x) => [nameIn(data, key, x), nameIn(here, key, had.get(x.id)!)]).filter(([is, was]) => is !== was)
    const other = changes.length - replaced.length
    return [added > 0 && count(added, one, many), ...replaced.map(([is, was]) => `${is} in place of ${was}`), other > 0 && `a change to ${count(other, one, many)}`]
  }
  const [had, has] = [here, data].map((d) => budgetFor(d, month)?.amount ?? 0)
  const budget = had && had !== has ? `${has ? `a budget of ${formatPeso(has)}` : "no budget"} in place of ${formatPeso(had)}` : here.budget ? "a change to the budget" : "a budget"
  const named = { budget: 0, budgets: undefined, goal: undefined, goals: undefined, planned: undefined, checks: undefined, categories: undefined, carry: undefined }
  const rest = { ...named, entries: [], deleted: undefined, stamps: undefined, unread: undefined }
  return [
    differs(same.budgets, data.budgets) && budget,
    differs(same.carry, data.carry) && (!!data.carry?.auto === !!same.carry?.auto ? "what some months carried over" : `carry-over switched ${data.carry?.auto ? "on" : "off"}`),
    ...inList("goals", "goal"),
    ...inList("planned", "bill"),
    ...inList("checks", "balance"),
    ...inList("categories", "category", "categories"),
    changed({ ...here, ...rest }, merge({ ...data, ...rest }, { ...data, ...rest })) && "a few settings",
  ].filter((w) => typeof w === "string")
}

/** Nothing Tally writes goes this deep, and what does couldn't be written back. */
const isDeep = (x: unknown, left = 100): boolean => !!x && typeof x === "object" && (!left || Object.values(x).some((v) => isDeep(v, left - 1)))

/** From this many entries on, what's here is a notebook, and not a few lines typed before finding Restore. */
const A_NOTEBOOK = 20

/** Restores a backup into this notebook. The newest version of each entry wins, nothing doubles, nothing here is removed. */
export function restoreBackup(current: Data, file: unknown, today = localDate()): Restore {
  const read = isDeep(file) ? null : readData(file)
  if (!read) throw new Error("That file isn't a Tally backup.")
  const incoming = withItsOwnGoal(current, read.data)
  const promised = (file as { contains?: { entries?: unknown } }).contains?.entries
  if (typeof promised === "number" && promised !== (file as { entries: unknown[] }).entries.length) throw new Error("That backup is incomplete. Try the original file again.")
  if (isEmpty(incoming)) throw new Error("That backup is empty: it has no entries.")
  const here = new Map(current.entries.map((e) => [e.id, e]))
  const theirs = new Map(incoming.entries.map((e) => [e.id, e]))
  const data = merge(current, asAnAddition(current, incoming))
  const at = Date.parse(String((file as { exportedAt?: unknown }).exportedAt))
  const added = data.entries.filter((e) => !here.has(e.id)).length
  return {
    data,
    file: incoming,
    added,
    updated: data.entries.filter((e) => here.has(e.id) && theirs.has(e.id) && improves(e, here.get(e.id)!)).length,
    kept: incoming.entries.filter((e) => here.has(e.id) && changedAt(here.get(e.id)!) > changedAt(e) && !alike(here.get(e.id)!, e)).length,
    also: alsoBrings(current, data, monthOf(today)),
    stranger: current.entries.length >= A_NOTEBOOK && added > 0 && added === incoming.entries.length,
    skipped: Math.max(read.skipped, incoming.unread?.length ?? 0),
    unreadable: (data.unread?.length ?? 0) - (current.unread?.length ?? 0),
    gone: goneFrom(data, incoming),
    made: at ? { at, entries: incoming.entries.length } : null,
  }
}

/** What `was` had that isn't here any more. A bill or a category that was added again by hand is here: two would count twice. */
export function goneFrom(data: Data, was: Data): Gone {
  const missing = <T extends Item>(had: readonly T[] = [], have: readonly T[] = [], again = false) => {
    const [ids, names] = [new Set(have.map((x) => x.id)), new Set(again ? have.map((x) => x.name?.toLowerCase()) : [])]
    return had.filter((x) => !ids.has(x.id) && !names.has(x.name?.toLowerCase()))
  }
  return {
    entries: missing(was.entries, data.entries),
    goals: missing(was.goals, data.goals),
    planned: missing(was.planned, data.planned, true),
    checks: missing(was.checks, data.checks),
    categories: missing(was.categories, data.categories, true),
  }
}

/** The same in words: "1 entry", "the goal Baguio trip". */
export const inWords = (gone: Gone): string[] => [
  ...(gone.entries.length ? [count(gone.entries.length, "entry", "entries")] : []),
  ...gone.goals.map((g) => `the goal ${g.name}`),
  ...gone.planned.map((p) => `the bill ${capitalize(p.name)}`),
  ...gone.checks.map((c) => `a balance of ${formatPeso(c.amount)}`),
  ...gone.categories.map((c) => `the category ${c.name}`),
]

/** Brings all of that back as it was, each thing later than its removal, so no other copy removes it again. */
export function bringBack(data: Data, was: Data, now: number): Data {
  const gone = goneFrom(data, was)
  // The entries first: a category takes back the ones that were in it.
  let next = restoreEntries(data, gone.entries, now)
  for (const c of gone.categories) next = restoreCategory(next, was, c.id, now)
  for (const p of gone.planned) next = withPlanned(next, p)
  for (const c of gone.checks) next = { ...next, checks: placed(next, next.checks, c) }
  for (const g of gone.goals) next = restoreGoal(next, was, g.id, now)
  return next
}

// A note typed as "=1+1" or "-50 refund" must stay text: spreadsheets would run it as a formula.
const FORMULA = /^\s*[=+\-@＝＋－＠]|^[\t\r\n]/

/** One CSV field: a guard on formula-like notes, and quotes around commas, quotes and line breaks (RFC 4180). */
function csvField(value: string) {
  const text = FORMULA.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

const pesos = (centavos: number) => `${Math.floor(centavos / 100)}.${pad(centavos % 100)}`

/** The rows of one entry: a split receipt gives one per category, and other people's shares get rows of their own. */
function rowsOf(e: Entry, categories: Categories): [type: string, category: string, note: string, amount: number][] {
  const rows: [string, string, string, number][] = []
  if (isSaving(e)) rows.push([e.income ? "From savings" : "To savings", "Savings", e.note, e.amount])
  else {
    if (isIncome(e)) {
      const own = e.amount - (e.people ?? []).reduce((n, p) => n + p.amount, 0)
      if (own) rows.push(["Income", "Income", e.note, own])
    } else for (const s of spending(e)) rows.push([s.amount < 0 ? "Refund" : "Expense", categories.get(keyOf(s)).name, s.note ?? e.note, Math.abs(s.amount)])
    for (const p of e.people ?? []) rows.push([`${isExpense(e) ? "To" : "From"} ${p.name || "others"}`, isLoan(e) ? "Lent and borrowed" : "Shared", e.note, p.amount])
  }
  return rows
}

/**
 * Every entry as a spreadsheet, oldest first. Amounts are plain numbers ("1250.50") so they add up: all the Expense rows
 * together are what Tally says you spent, before refunds and with what savings paid for. Starts with a byte-order mark so
 * Excel reads ₱ and ñ as UTF-8.
 */
export function toCsv(entries: Entry[], categories: Categories = BUILT_IN, goals: readonly SavingGoal[] = []) {
  const pot = (e: Entry) => goals.find((g) => g.id === e.goal)?.name ?? ""
  // On the first row only, so the column adds up too.
  const paid = (e: Entry, row: number) => (row || !paidOfMine(e) ? "" : pesos(paidOfMine(e)))
  const rows = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .flatMap((e) =>
      rowsOf(e, categories).map(([type, category, note, amount], row) => [e.date, type, category, note, pesos(amount), pesos(e.amount), e.id, pot(e), paid(e, row)].map(csvField).join(","))
    )
  return "\uFEFF" + ["Date,Type,Category,Note,Amount,Full amount,Entry,Goal,Paid from savings", ...rows].join("\r\n") + "\r\n"
}
