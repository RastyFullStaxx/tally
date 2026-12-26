// Backups and the spreadsheet export: what leaves the phone has to come back whole, and an empty file must never look like
// a good one.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { backTo } from "../src/lib/back-to.ts"
import { bringBack, inWords, restoreBackup, toBackup, toCsv } from "../src/lib/backup.ts"
import { bookOf } from "../src/lib/book.ts"
import { budgetFor } from "../src/lib/budget.ts"
import { setBudget } from "../src/lib/set-budget.ts"
import { editEntry, removeEntries, withGoal, withoutCheck, withoutPlanned, withQuiet } from "../src/lib/ledger.ts"
import { withAside, withBill, withCarry, withoutGoal } from "../src/lib/changes.ts"
import { savingsOf } from "../src/lib/goals.ts"
import { merge, readData } from "../src/lib/merge.ts"
import { withoutCategory } from "../src/lib/own-categories.ts"
import type { Data, Entry } from "../src/lib/model.ts"
import { sampleNotebook } from "../scripts/sample-notebook.ts"

const entry = (id: string, pesos: number, extra: Partial<Entry> = {}): Entry => ({
  id,
  date: "2026-12-01",
  amount: Math.round(pesos * 100),
  income: false,
  note: "lunch",
  category: "food",
  createdAt: 1,
  ...extra,
})
const EMPTY: Data = { entries: [], budget: 0 }
const file = (d: Data) => JSON.parse(toBackup(d)!) as Record<string, unknown>

test("an empty notebook makes no backup, and an empty backup restores nothing", () => {
  assert.equal(toBackup(EMPTY), null)
  assert.throws(() => restoreBackup(sampleNotebook("2026-10-10"), { app: "tally", version: 1, entries: [], budget: 0 }), /empty/)
})

test("a backup says what's inside and comes back whole on a new phone", () => {
  const data: Data = {
    ...sampleNotebook("2026-11-30"),
    budgets: { "2026-10": { amount: 3400000, at: 5, limits: { food: 800000 } } },
    carry: { auto: true, months: { "2026-11": "fresh" } },
    planned: [{ id: "p", name: "Gym", amount: 150000, category: "health", every: "month", from: "2026-10-01", at: 5 }],
    checks: [{ id: "c", of: "cash", date: "2026-11-01", at: 5, amount: 1200000 }],
    quiet: ["2026-11-02"],
    bills: { shopee: "not" },
  }
  const saved = file(data)
  assert.deepEqual(saved.contains, { entries: data.entries.length, first: "2026-10-05", last: "2026-11-30" })
  const back = restoreBackup(EMPTY, saved)
  assert.equal(back.added, data.entries.length)
  assert.deepEqual(back.data.entries, data.entries)
  for (const key of ["budgets", "carry", "planned", "checks", "quiet", "bills", "goal"] as const) assert.deepEqual(back.data[key], data[key], key)
  assert.equal(restoreBackup(back.data, saved).added, 0, "twice adds nothing")
})

test("a backup from the first version still opens, with its budget from its first month", () => {
  const old = { app: "tally", version: 1, exportedAt: "2026-11-02T23:14:44.472Z", entries: [entry("a", 100, { date: "2026-10-05" })], budget: 500000, goal: { name: "Laptop", amount: 100 } }
  const { data } = restoreBackup(EMPTY, old)
  assert.deepEqual([data.entries.length, data.budget, data.budgets, data.goal?.name], [1, 500000, { "2026-10": { amount: 500000, at: 0 } }, "Laptop"])
})

test("an old backup's one budget doesn't replace a newer one set here", () => {
  const here: Data = { entries: [entry("a", 100, { date: "2026-10-05" })], budget: 1200000, budgets: { "2026-10": { amount: 1200000, at: 5 } } }
  const old = { entries: [entry("b", 100, { date: "2026-11-03" })], budget: 800000 }
  assert.deepEqual(restoreBackup(here, old).data.budgets, here.budgets)
  assert.equal(restoreBackup(here, old).data.entries.length, 2)
  // Starting earlier, it says what those months had.
  const first = { entries: [entry("c", 100, { date: "2026-08-03" })], budget: 800000 }
  assert.deepEqual(Object.keys(restoreBackup(here, first).data.budgets!).sort(), ["2026-08", "2026-10"])
})

test("a file says what it brings besides entries, and nothing when it's all here", () => {
  const here: Data = { entries: [entry("a", 100)], budget: 0 }
  const saved = file(here)
  assert.deepEqual(restoreBackup(here, saved).also, [])
  const plan = {
    budget: 2000000,
    budgets: { "2026-12": { amount: 2000000, at: 5 } },
    goal: { name: "Laptop", amount: 4500000 },
    stamps: { goal: 5 },
    planned: ["Rent", "Gym"].map((name) => ({ id: name, name, amount: 150000, category: "bills", every: "month", from: "2026-12-15", at: 5 })),
    categories: [{ id: "own:pets", name: "Pets", like: "groceries", at: 5 }],
  }
  const r = restoreBackup(here, { ...saved, ...plan })
  assert.deepEqual([r.added, r.also], [0, ["a budget", "1 goal", "2 bills", "1 category"]])
  assert.deepEqual(restoreBackup(r.data, { ...saved, ...plan }).also, [], "twice brings nothing")
  assert.deepEqual(restoreBackup(here, { ...saved, quiet: ["2026-12-02"] }).also, ["a few settings"])
  assert.deepEqual(restoreBackup(here, { ...saved, deleted: { gone: 5 } }).also, [])
})

test("a file from the first version never replaces the budget, the goal or an answer already here", () => {
  // Both came from the first version, so neither says when its settings were made.
  const old = (budget: number, goal: string, id: string, date = "2026-12-01") => ({
    version: 1,
    entries: [entry(id, 100, { date })],
    budget,
    goal: { name: goal, amount: 100 },
    bills: { rent: "bill", gym: "not" },
    carry: { auto: true },
  })
  const here = { ...readData(old(3000000, "Laptop", "a"))!.data, bills: { rent: "not" as const }, carry: { auto: false } }
  const r = restoreBackup(here, old(900000, "Phone", "b"))
  assert.deepEqual([r.added, r.data.budget, r.data.budgets?.["2026-12"].amount, r.data.goal?.name, r.data.carry], [1, 3000000, 3000000, "Laptop", { auto: false }])
  assert.deepEqual(r.data.bills, { rent: "not", gym: "not" }, "an answer that isn't here still comes")
  const several = {
    goals: [
      { id: "goal", name: "Tablet", amount: 200, at: 7, rest: true },
      { id: "g2", name: "Japan", amount: 900, at: 7 },
    ],
    aside: 15,
    muted: ["habit"],
    stamps: { aside: 7, muted: 7 },
  }
  const later = restoreBackup({ ...here, ...several }, old(900000, "Phone", "b"))
  assert.deepEqual([later.data.goals, later.data.aside, later.data.muted], [several.goals, 15, ["habit"]])
  // Its older months get the budget they had. This month's stays.
  const months = restoreBackup(here, old(900000, "Phone", "b", "2026-10-03")).data
  assert.deepEqual([months.budget, months.budgets?.["2026-10"].amount], [3000000, 900000])
  // Before anything is logged there's only the one number.
  assert.equal(restoreBackup({ entries: [], budget: 500000 }, old(900000, "Phone", "b")).data.budget, 500000)
  // A setting that says it's newer does come.
  assert.equal(restoreBackup(here, { ...old(900000, "Phone", "b"), stamps: { goal: 5 } }).data.goal?.name, "Phone")
})

test("restoring another notebook leaves each goal the savings it had, also the ones that name none", () => {
  const saved = (id: string, pesos: number, goal?: string) => entry(id, pesos, { category: "savings", note: "", ...(goal ? { goal } : {}) })
  const held = (d: Data) => Object.fromEntries(savingsOf(d, "2026-12-10").goals.map((g) => [g.goal.name, g.saved / 100]))
  const here: Data = { entries: [saved("a", 5000)], budget: 0, goals: [{ id: "x", name: "Laptop", amount: 4500000, rest: true, at: 5 }] }
  const trip = { id: "y", name: "Baguio trip", amount: 1200000, rest: true, at: 9 }
  const tab = file({ entries: [saved("b", 700), saved("c", 300, "gone")], budget: 0, goals: [trip, { ...trip, id: "z", name: "Bag", rest: undefined }] })
  const once = restoreBackup(here, tab)
  assert.deepEqual(held(once.data), { Laptop: 5000, "Baguio trip": 1000, Bag: 0 })
  assert.deepEqual([restoreBackup(once.data, tab).updated, restoreBackup(once.data, tab).also], [0, []], "twice changes nothing")
  assert.deepEqual(held(restoreBackup({ ...EMPTY, entries: here.entries }, tab).data), { "Baguio trip": 6000, Bag: 0 }, "with no goal here, the file's goes on taking them")
  // In one notebook it's a choice, and the newest is the one that counts, whichever side it's on.
  const moved: Data = {
    ...here,
    goals: [
      { ...here.goals![0], rest: undefined, at: 20 },
      { ...trip, at: 20 },
    ],
  }
  for (const [older, newer] of [[here, moved], [moved, here]]) assert.deepEqual(held(restoreBackup(older, file(newer)).data), { Laptop: 0, "Baguio trip": 5000 }) // prettier-ignore
})

test("restoring never removes anything, also when the file says it was deleted", () => {
  const here: Data = { entries: [entry("a", 100), entry("b", 200)], budget: 0 }
  const r = restoreBackup(here, { ...file({ entries: [entry("c", 300)], budget: 0 }), deleted: { a: 99, d: 99 } })
  assert.deepEqual(r.data.entries.map((e) => e.id).sort(), ["a", "b", "c"])
  assert.deepEqual(r.data.deleted, { d: 99 })
})

test("a backup carries what this version can't read, and says how much that is", () => {
  const vet = { ...entry("v", 900), category: "pets" }
  const saved = { ...file({ entries: [entry("a", 100)], budget: 0 }), contains: undefined, entries: [entry("a", 100), vet], trips: [{ id: "t", at: 1 }] }
  const r = restoreBackup(EMPTY, saved)
  assert.deepEqual([r.added, r.skipped, r.data.unread], [1, 1, [vet]])
  const again = file(r.data)
  assert.deepEqual([again.unread, again.trips, again.version, again.contains], [[vet], saved.trips, 2, { entries: 1, first: "2026-12-01", last: "2026-12-01" }])
  assert.deepEqual(
    Object.keys(r.data).filter((k) => ["app", "version", "exportedAt", "contains"].includes(k)),
    [],
    "the file's own first lines stay in the file"
  )
  assert.ok(toBackup({ ...EMPTY, unread: [vet] }), "also when that's all there is")
})

test("a damaged copy that holds an entry twice counts it once", () => {
  const { data, skipped } = readData({ entries: [entry("a", 100), entry("a", 120, { updatedAt: 9 })], budget: 0 })!
  assert.deepEqual([data.entries.map((e) => e.amount), skipped], [[12000], 0])
})

test("a cut-off or wrong file is refused before anything changes", () => {
  const saved = file(sampleNotebook("2026-10-20"))
  assert.throws(() => restoreBackup(EMPTY, { ...saved, entries: (saved.entries as unknown[]).slice(0, 5) }), /incomplete/)
  for (const x of [null, 5, "x", [], {}, { entries: 5 }]) assert.throws(() => restoreBackup(EMPTY, x), /isn't a Tally backup/)
})

test("the newest version of an entry wins, unreadable lines are counted, and deleted ones are offered back", () => {
  const start: Data = { entries: [entry("a", 100), entry("b", 200)], budget: 0 }
  const saved = { ...file(start), contains: undefined, entries: [...start.entries, { id: "bad" }] }
  const edited = editEntry(start, entry("a", 150), 50)
  const now = removeEntries(edited, ["b"], 60).data
  const r = restoreBackup(now, saved)
  assert.deepEqual([r.data.entries.map((e) => [e.id, e.amount]), r.added, r.skipped, r.gone.entries.map((e) => e.id)], [[["a", 15000]], 0, 1, ["b"]])
  const all = bringBack(r.data, r.file, 70)
  assert.deepEqual(all.entries.map((e) => e.id).sort(), ["a", "b"])
  assert.equal(restoreBackup(now, JSON.parse(JSON.stringify(all))).data.entries.length, 2, "and they stay back")
})

test("a goal, a bill, a balance and a category that were removed here come back whole, and stay when the copies meet", () => {
  const pets = { id: "own:pets", name: "Pets", like: "groceries" as const, at: 1 }
  const whole: Data = {
    entries: [entry("a", 500, { category: "groceries", own: "own:pets" }), entry("s", 900, { category: "savings", goal: "trip" })],
    budget: 0,
    goals: [{ id: "trip", name: "Baguio trip", amount: 1200000, at: 1, start: 300000 }],
    planned: [{ id: "p", name: "gym", amount: 150000, category: "health", every: "month", from: "2026-12-05", at: 1 }],
    checks: [{ id: "c", of: "cash", date: "2026-12-01", at: 1, amount: 500000 }],
    categories: [pets],
  }
  const saved = file(whole)
  let now = withoutGoal(whole, "trip", 50)
  now = withoutPlanned(now, "p", 50)
  now = withoutCheck(now, "c", 50)
  now = withoutCategory(now, "own:pets", 50)
  const r = restoreBackup(now, saved)
  assert.deepEqual(inWords(r.gone), ["the goal Baguio trip", "the bill Gym", "a balance of ₱5,000", "the category Pets"])
  assert.deepEqual([r.added, r.also], [0, []], "and nothing of it comes by itself")
  const back = bringBack(r.data, r.file, 70)
  for (const d of [back, merge(back, now), merge(now, back)]) {
    assert.deepEqual([d.goals?.[0].name, d.goals?.[0].start, d.planned?.[0].name, d.checks?.map((c) => c.id), d.categories?.[0].name], ["Baguio trip", 300000, "gym", ["c"], "Pets"])
    assert.equal(d.entries.find((e) => e.id === "a")?.own, "own:pets")
  }
  assert.deepEqual(inWords(restoreBackup(back, saved).gone), [], "and then nothing is missing")
})

test("a file never changes or clears what's here unless it's newer", () => {
  const goal = { id: "goal", name: "Laptop", amount: 4500000, at: 5, rest: true }
  const here: Data = {
    entries: [entry("a", 120), entry("b", 90)],
    budget: 0,
    goals: [goal],
    bills: { rent: "bill" },
    quiet: ["2026-12-02"],
    aside: 10,
    stamps: { goal: 5, "bill:rent": 5, "quiet:2026-12-02": 5, aside: 5 },
  }
  // The same times with other amounts, one new entry, and settings cleared later than they were set here.
  const other = { ...file({ entries: [entry("a", 999), entry("b", 999, { updatedAt: 500 }), entry("c", 50)], budget: 0 }), stamps: { goal: 9, "bill:rent": 9, "quiet:2026-12-02": 9, aside: 9 } }
  const r = restoreBackup(here, other)
  assert.deepEqual([r.added, r.updated, r.also], [1, 1, []])
  assert.deepEqual(r.data.entries.map((e) => e.amount), [12000, 99900, 5000]) // prettier-ignore
  assert.deepEqual([r.data.goals, r.data.bills, r.data.quiet, r.data.aside], [[goal], { rent: "bill" }, ["2026-12-02"], 10])
})

test("a backup gives an entry back what an older version of the app left out of it", () => {
  const whole = entry("a", 500, { goal: "trip", covered: 20000, own: "own:pets" })
  const { goal, covered, own, ...less } = whole
  const back = restoreBackup({ ...EMPTY, entries: [less, entry("b", 90)] }, file({ ...EMPTY, entries: [whole, entry("b", 90)] }))
  assert.deepEqual([back.updated, back.data.entries.find((e) => e.id === "a")], [1, whole])
  // Changed in place without a new time, neither is more than the other, so what's here stays.
  assert.equal(restoreBackup({ ...EMPTY, entries: [{ ...less, note: "dinner" }] }, file({ ...EMPTY, entries: [whole] })).data.entries[0].note, "dinner")
})

test("a restore names every setting it changes", () => {
  const rent = { id: "r", name: "Rent", amount: 800000, category: "bills" as const, every: "month" as const, from: "2026-12-05", at: 1 }
  const here: Data = { entries: [entry("a", 100)], budget: 0, planned: [rent] }
  const other = file({
    ...here,
    planned: [{ ...rent, amount: 1500000, at: 9 }],
    carry: { auto: true },
    quiet: ["2026-12-02"],
    stamps: { carry: 9, "quiet:2026-12-02": 9 },
    checks: [{ id: "c", of: "cash", date: "2026-12-01", at: 9, amount: 5 }],
  })
  assert.deepEqual(restoreBackup(here, other).also, ["carry-over switched on", "a change to 1 bill", "1 balance", "a few settings"])
})

test("a restore says by name what it puts in the place of something here", () => {
  const bill = { id: "p", name: "rent", amount: 100, category: "bills" as const, every: "month" as const, from: "2026-12-05", at: 1 }
  const here: Data = {
    entries: [entry("a", 100)],
    budget: 3400000,
    budgets: { "2026-11": { amount: 3400000, at: 5 } },
    goals: [{ id: "goal", name: "Laptop", amount: 4500000, at: 5 }, { id: "g", name: "Bag", amount: 100, at: 5 }],
    planned: [bill],
    categories: [{ id: "leisure", name: "Lakwatsa", at: 5 }, { id: "food", name: "Kain", at: 5 }],
  } // prettier-ignore
  const also = (d: Partial<Data>, today = "2026-12-10") => restoreBackup(here, file({ ...here, ...d }), today).also
  assert.deepEqual(also({ goals: [{ id: "goal", name: "Baguio trip", amount: 1200000, at: 9 }, { ...here.goals![1], amount: 200, at: 9 }] }), ["Baguio trip in place of Laptop", "a change to 1 goal"]) // prettier-ignore
  assert.deepEqual(also({ planned: [{ ...bill, name: "mrt pass", at: 9 }] }), ["MRT pass in place of Rent"])
  assert.deepEqual(also({ categories: [{ id: "leisure", name: "", at: 9 }, { id: "food", name: "Kain", need: true, at: 9 }] }), ["Leisure in place of Lakwatsa", "a change to 1 category"]) // prettier-ignore
  // A budget is held against the one in force this month, whichever month that began in.
  const december = { budget: 1500000, budgets: { "2026-12": { amount: 1500000, at: 9 } } }
  assert.deepEqual(also(december), ["a budget of ₱15,000 in place of ₱34,000"])
  assert.deepEqual(also(december, "2026-11-30"), ["a change to the budget"], "this month keeps its own")
  assert.deepEqual(also({ budget: 0, budgets: { "2026-12": { amount: 0, at: 9 } } }), ["no budget in place of ₱34,000"])
})

test("a file that shares nothing with a notebook of some size may be somebody else's", () => {
  const some = (id: string, n: number): Data => ({ entries: Array.from({ length: n }, (_, i) => entry(`${id}${i}`, 100)), budget: 0 })
  const stranger = (here: Data, there: Data) => restoreBackup(here, file(there)).stranger
  assert.equal(stranger(some("a", 20), some("b", 3)), true)
  assert.equal(stranger(some("a", 19), some("b", 300)), false, "a few lines typed before restoring")
  assert.equal(stranger(some("a", 20), { ...some("b", 3), entries: [...some("b", 3).entries, entry("a7", 100)] }), false)
  assert.equal(stranger(removeEntries(some("a", 25), ["a7"], 9).data, { ...some("b", 0), entries: [entry("a7", 100)] }), false, "one that was deleted here")
})

test("an older file doesn't take over from a budget set after it, in any month", () => {
  const row = (amount: number, at: number) => ({ amount, at })
  const here: Data = { entries: [entry("a", 100)], budget: 1500000, budgets: { "2026-11": row(1500000, 20) } }
  // "Only November" writes a row for December too, on the same day.
  const other = file({ entries: [entry("a", 100), entry("b", 50)], budget: 2000000, budgets: { "2026-10": row(2000000, 5), "2026-11": row(3000000, 10), "2026-12": row(2000000, 10) } })
  assert.deepEqual(restoreBackup(here, other).data.budgets, { "2026-10": row(2000000, 5), "2026-11": row(1500000, 20) })
})

test("the spreadsheet adds up to what Tally says, and can't run a formula", () => {
  const entries = [
    entry("a", 2000, { note: "puregold", category: "groceries", parts: [{ category: "health", amount: 50000, note: "medicine" }] }),
    entry("b", 1200, { note: 'dinner, "late"', people: [{ name: "Ana", amount: 80000 }] }),
    entry("c", 3000, { note: "ana borrowed", category: "other", people: [{ name: "Ana", amount: 300000 }] }),
    entry("d", 500, { note: "refund", category: "shopping", income: true }),
    entry("e", 20000, { note: "=HYPERLINK(1)", category: "income", income: true }),
    entry("f", 1000, { note: "", category: "savings" }),
    ...sampleNotebook("2026-12-25").entries,
  ]
  const csv = toCsv(entries)
  assert.ok(csv.startsWith("\uFEFFDate,Type,Category,Note,Amount,Full amount,Entry,Goal,Paid from savings\r\n"))
  assert.ok(csv.includes("'=HYPERLINK(1)") && csv.includes('"dinner, ""late"""'))
  const rows = csv.trim().split("\r\n").slice(1)
  const sum = (type: string) => rows.filter((r) => r.split(",")[1] === type).reduce((n, r) => n + Math.round(Number(/,(\d+\.\d\d),\d+\.\d\d,[^,]+,[^,]*,[^,]*$/.exec(r)![1]) * 100), 0)
  const book = bookOf(entries)
  assert.equal(
    sum("Expense") - sum("Refund"),
    [...book.months.values()].reduce((n, m) => n + m.spent, 0)
  )
  assert.equal(
    sum("Income"),
    [...book.months.values()].reduce((n, m) => n + m.income, 0)
  )
  assert.equal(sum("To Ana"), 380000)
  const phone = entry("p", 12000, { note: "phone and case", category: "shopping", goal: "g", covered: 1000000, parts: [{ category: "other", amount: 100000 }] })
  const paid = toCsv([phone], undefined, [{ id: "g", name: "Phone", amount: 1000000, at: 1 }]).trim().split("\r\n").slice(1) // prettier-ignore
  assert.deepEqual(paid.map((r) => r.split(",").slice(-2)), [["Phone", "10000.00"], ["Phone", ""]]) // prettier-ignore
})

test("a restore that's taken back leaves the notebook as it was, also after the second copy is merged in", () => {
  // What a person sees of a notebook: no times, and each month's budget in place of when it was set.
  const seen = (d: Data) => {
    const { entries, goals, planned, checks, categories, bills, quiet, carry, aside, muted } = merge(d, d)
    const lists = [entries, goals, planned, checks, categories].map((x) => (x ?? []).map((y) => ({ ...y, at: 0, updatedAt: 0 })).sort((a, b) => (a.id < b.id ? -1 : 1)))
    const months = ["2026-12", "2027-01", "2027-06"].map((m) => budgetFor(d, m)).map((b) => (b ? [b.amount, b.limits ?? null] : [0, null]))
    return JSON.parse(JSON.stringify([lists, months, bills ?? {}, quiet ?? [], carry ?? null, aside ?? null, muted ?? []])) as unknown
  }
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]
  const T = Date.parse("2026-12-01T00:00:00Z")
  const some = (who: string): Data => {
    let d: Data = {
      entries: Array.from({ length: 6 }, (_, i) => entry(random() < 0.4 ? `both${i}` : `${who}${i}`, 100 * (i + 1), { createdAt: T + i, category: "food" })),
      budget: random() < 0.5 ? 1000000 : 0,
    }
    for (let i = 0; i < 8; i++) {
      const at = T + Math.floor(random() * 1e8)
      d = pick([
        () => withCarry(d, { auto: random() < 0.5 }, at),
        () => withAside(d, pick([5, 10, undefined]), at),
        () => withBill(d, pick(["rent", "gym"]), pick(["bill", "not", null]), at),
        () => withQuiet(d, pick(["2026-12-03", "2026-12-04"]), at),
        () => setBudget(d, pick(["2026-11", "2026-12", "2027-01"]), pick([0, 1000000, 2000000]), undefined, at),
        () => withGoal(d, { id: pick(["goal", "g2", "g9"]), name: pick(["Laptop", "Trip"]), amount: 100, rest: random() < 0.3 || undefined, at }),
        () => removeEntries(d, [pick(d.entries).id], at).data,
        () => editEntry(d, { ...pick(d.entries), amount: 7 }, at),
        () => (d.goals?.length ? withoutGoal(d, pick(d.goals).id, at) : d),
      ])()
      if (!d.entries.length) d = { ...d, entries: [entry(`${who}x`, 5)] }
    }
    return d
  }
  for (let i = 0; i < 300; i++) {
    const [here, other] = [some("a"), some("b")]
    const restored = merge(here, restoreBackup(here, file(other)).data)
    const undone = backTo(restored, here, T + 2e8)
    for (const [how, d] of [
      ["at once", undone],
      ["merged into", merge(undone, restored)],
      ["merged with", merge(restored, undone)],
    ] as const)
      assert.deepEqual(seen(d), seen(here), `round ${i}, ${how}`)
  }
})
