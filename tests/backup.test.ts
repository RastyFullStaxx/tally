// Backups and the spreadsheet export: what leaves the phone has to come back whole, and an empty file must never look like
// a good one.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { bringBack, restoreBackup, toBackup, toCsv } from "../src/lib/backup.ts"
import { bookOf } from "../src/lib/book.ts"
import { editEntry, removeEntries } from "../src/lib/ledger.ts"
import { readData } from "../src/lib/merge.ts"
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
  assert.deepEqual([r.data.entries.map((e) => [e.id, e.amount]), r.added, r.skipped, r.deletedHere.map((e) => e.id)], [[["a", 15000]], 0, 1, ["b"]])
  const all = bringBack(r.data, r.deletedHere, 70)
  assert.deepEqual(all.entries.map((e) => e.id).sort(), ["a", "b"])
  assert.equal(restoreBackup(now, JSON.parse(JSON.stringify(all))).data.entries.length, 2, "and they stay back")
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
  assert.ok(csv.startsWith("\uFEFFDate,Type,Category,Note,Amount,Full amount,Entry\r\n"))
  assert.ok(csv.includes("'=HYPERLINK(1)") && csv.includes('"dinner, ""late"""'))
  const rows = csv.trim().split("\r\n").slice(1)
  const sum = (type: string) => rows.filter((r) => r.split(",")[1] === type).reduce((n, r) => n + Math.round(Number(/,(\d+\.\d\d),\d+\.\d\d,[^,]+$/.exec(r)![1]) * 100), 0)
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
})
