// Merging two copies of the notebook, checked on thousands of made-up ones instead of a few chosen by hand. Everything is
// seeded, so a failure names a round that fails again the same way.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { budgetFor } from "../src/lib/budget.ts"
import { setBudget } from "../src/lib/set-budget.ts"
import { addEntries, changedAt, editEntry, removeEntries, restoreEntries, withCheck, withGoal, withPlanned, withQuiet, withoutCheck, withoutPlanned, withoutQuiet } from "../src/lib/ledger.ts"
import { withBill, withCarry, withAside, withoutGoal, withVote, withoutVote } from "../src/lib/changes.ts"
import { merge, readData } from "../src/lib/merge.ts"
import { EXPENSES, type CategorySetting, type Check, type Data, type Entry, type PlannedBill, type SavingGoal, type TipVote } from "../src/lib/model.ts"

type Random = { chance: (p: number) => boolean; int: (from: number, to: number) => number; pick: <T>(list: readonly T[]) => T }

function random(seed: number): Random {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1))
  return { chance: (p) => next() < p, int, pick: (list) => list[int(0, list.length - 1)] }
}

const EMPTY: Data = { entries: [], budget: 0 }
const MONTHS = ["2026-10", "2026-11", "2026-12"]
const ITEMS = ["meralco", "netflix", "rent"]
const day = (r: Random) => `${r.pick(MONTHS)}-${String(r.int(1, 30)).padStart(2, "0")}`

const entry = (id: string, at: number, extra: Partial<Entry> = {}): Entry => ({ id, date: "2026-12-01", amount: 10000, income: false, note: "lunch", category: "food", createdAt: at, ...extra })

function someEntry(r: Random, id: string, at: number): Entry {
  const e = entry(id, at, { date: day(r), amount: r.int(500, 5000) * 100, note: r.pick(["lunch", "grab home", "₱ piña", ""]), category: r.pick(EXPENSES) })
  if (r.chance(0.3)) e.people = [{ name: r.pick(["Ana", "Ben", "Carlo", "Mama"]), amount: r.int(1, 200) * 100 }]
  if (r.chance(0.2)) e.parts = [{ category: "health", amount: 10000, ...(r.chance(0.5) ? { note: "vitamins" } : {}) }]
  if (r.chance(0.3)) e.own = r.pick(["own:x", "own:y"])
  if (r.chance(0.2)) e.updatedAt = at + r.int(0, 3)
  return e
}

/**
 * A copy with anything in it, from a handful of ids and times, so two of them clash all the time: the same entry changed
 * at the same moment, removed before, after and at the time of an edit, a setting with a stamp and without.
 */
function anyNotebook(r: Random): Data {
  const some = <T>(from: readonly string[], p: number, make: (id: string) => T): T[] => from.filter(() => r.chance(p)).map(make)
  const record = <T>(from: readonly string[], p: number, make: () => T) => Object.fromEntries(some(from, p, (k): [string, T] => [k, make()]))
  const data: Data = { entries: some(["a", "b", "c", "d", "e", "f"], 0.6, (id) => someEntry(r, id, r.int(1, 6))), budget: r.pick([0, 500000, 900000]) }
  if (r.chance(0.5)) data.budgets = record(MONTHS, 0.6, () => ({ amount: r.pick([0, 500000, 800000]), at: r.int(0, 3), ...(r.chance(0.4) ? { limits: { food: r.int(1, 3) * 1000 } } : {}) }))
  if (r.chance(0.5))
    data.goals = some(["goal", "g2"], 0.6, (id): SavingGoal => ({ id, name: r.pick(["laptop", "trip"]), amount: r.int(1, 3) * 1000, at: r.int(1, 4), ...(r.chance(0.3) ? { rest: true } : {}) }))
  if (r.chance(0.3)) data.aside = r.pick([10, 20])
  if (r.chance(0.3)) data.muted = [r.pick(["habits", "people"])]
  if (r.chance(0.5)) data.carry = { auto: r.chance(0.5), ...(r.chance(0.5) ? { months: { "2026-12": r.pick(["carry", "fresh"] as const) } } : {}) }
  if (r.chance(0.5)) data.bills = record(ITEMS, 0.6, () => r.pick(["bill", "not"] as const))
  if (r.chance(0.7)) data.stamps = record(["aside", "muted", "carry", ...ITEMS.map((i) => `bill:${i}`)], 0.6, () => r.int(1, 3))
  if (r.chance(0.5)) data.votes = some(["t1", "t2", "t3"], 0.6, (id): TipVote => ({ id, kind: "limit", vote: r.pick([1, -1]), at: r.int(1, 3), features: { spent: r.int(1, 2) } }))
  if (r.chance(0.5))
    data.planned = some(["p1", "p2"], 0.6, (id): PlannedBill => ({
      id,
      name: r.pick(ITEMS),
      amount: r.int(1, 2) * 1000,
      category: "bills",
      every: "month",
      from: "2026-12-05",
      ...(r.chance(0.4) ? { item: r.pick(ITEMS) } : {}),
      at: r.int(1, 4),
    }))
  if (r.chance(0.5)) data.checks = some(["k1", "k2"], 0.6, (id): Check => ({ id, of: r.pick(["cash", "savings"] as const), date: day(r), at: r.int(1, 4), amount: r.int(-1, 2) * 1000 }))
  if (r.chance(0.5))
    data.categories = some(["own:x", "own:y", "food"], 0.6, (id): CategorySetting => ({
      id,
      name: r.pick(["Pets", "Coffee"]),
      ...(id === "food" ? {} : { like: r.pick(["food", "other"] as const) }),
      at: r.int(1, 4),
    }))
  if (r.chance(0.5)) data.quiet = some(["2026-12-01", "2026-12-02", "2026-12-03"], 0.5, (d) => d)
  if (r.chance(0.6)) data.deleted = record(["a", "b", "c", "d", "p1", "k1", "own:x", "goal", "t1", "u"], 0.5, () => r.int(1, 8))
  // What a newer version could have left: a list, a setting with a stamp and one without, marks on an entry, and things
  // this version can't read, some with an id that is also here in a form it can.
  if (r.chance(0.4)) data.unread = some(["a", "b", "p1", "u"], 0.5, (id) => ({ id, shape: r.pick(["new", "newer"]), updatedAt: r.int(1, 8) }))
  if (r.chance(0.3)) Object.assign(data, { trips: some(["t1", "t2"], 0.7, (id) => ({ id, name: r.pick(["Baguio", "Cebu"]), at: r.int(1, 4) })) })
  if (r.chance(0.3)) Object.assign(data, { rounding: r.pick([null, 0, 5, "ten"]) })
  if (r.chance(0.3)) data.stamps = { ...data.stamps, rounding: r.int(1, 3) }
  if (r.chance(0.2)) Object.defineProperty(data, "__proto__", { value: { odd: r.int(1, 2) }, enumerable: true, configurable: true, writable: true })
  if (r.chance(0.3)) data.entries = data.entries.map((e) => ({ ...e, trip: r.pick(["t1", "t2"]) }))
  return data
}

/** The same notebook with its lists by id: which copy came first decides the order they're kept in, and nothing else. */
function sorted(d: Data): Data {
  const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1))
  return {
    ...d,
    entries: byId(d.entries),
    ...(d.planned ? { planned: byId(d.planned) } : {}),
    ...(d.checks ? { checks: byId(d.checks) } : {}),
    ...(d.categories ? { categories: byId(d.categories) } : {}),
    ...(d.goals ? { goals: byId(d.goals) } : {}),
  }
}

const same = (a: Data, b: Data, message: string) => assert.deepEqual(sorted(a), sorted(b), message)
const ROUNDS = 4000
const find = (d: Data, id: string) => d.entries.find((e) => e.id === id)

/** Changes to a copy must never reach the one it was made from. */
function frozen<T>(x: T): T {
  if (x && typeof x === "object") Object.values(Object.freeze(x)).forEach(frozen)
  return x
}

test("it doesn't matter which copy comes first, how they're grouped, or how often it's repeated", () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    const [a, b, c] = [frozen(anyNotebook(r)), frozen(anyNotebook(r)), frozen(anyNotebook(r))]
    const ab = merge(a, b)
    same(ab, merge(b, a), `round ${seed}: order`)
    same(merge(ab, c), merge(a, merge(b, c)), `round ${seed}: grouping`)
    same(merge(ab, b), ab, `round ${seed}: the same copy again`)
    same(merge(ab, ab), ab, `round ${seed}: with itself`)
  }
})

test("merging in nothing new gives the same text back, which is how a sync knows it has nothing to send", () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    const [a, b] = [anyNotebook(r), anyNotebook(r)]
    const ab = merge(a, b)
    assert.equal(JSON.stringify(merge(ab, a)), JSON.stringify(ab), `round ${seed}`)
    assert.equal(JSON.stringify(merge(ab, b)), JSON.stringify(ab), `round ${seed}`)
  }
})

test("no entry disappears unless it was deleted after its last change, and the newest version is the one kept", () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    const [a, b] = [anyNotebook(r), anyNotebook(r)]
    const merged = merge(a, b)
    for (const id of new Set([...a.entries, ...b.entries].map((e) => e.id))) {
      const versions = [find(a, id), find(b, id)].filter((e) => !!e)
      const newest = Math.max(...versions.map(changedAt))
      const deleted = Math.max(a.deleted?.[id] ?? 0, b.deleted?.[id] ?? 0)
      const left = find(merged, id)
      assert.equal(!left, deleted >= newest, `round ${seed}: ${id}`)
      if (left) {
        assert.equal(changedAt(left), newest, `round ${seed}: ${id}`)
        assert.ok(versions.includes(left), `round ${seed}: ${id} is one of the two, not a mix`)
      }
    }
  }
})

test("each setting comes from the copy that changed it last, also when that change was to clear it", () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    const [a, b] = [anyNotebook(r), anyNotebook(r)]
    const merged = merge(a, b)
    const check = (key: string, read: (d: Data) => unknown) => {
      const [p, q] = [a.stamps?.[key] ?? 0, b.stamps?.[key] ?? 0]
      if (p !== q) assert.deepEqual(read(merged), read(p > q ? a : b), `round ${seed}: ${key}`)
      else assert.equal(read(merged) === undefined, read(a) === undefined && read(b) === undefined, `round ${seed}: ${key}, neither newer`)
    }
    check("aside", (d) => d.aside)
    check("muted", (d) => d.muted)
    check("carry", (d) => d.carry)
    for (const item of ITEMS) check(`bill:${item}`, (d) => d.bills?.[item])
    for (const month of MONTHS) {
      const [p, q] = [a.budgets?.[month], b.budgets?.[month]]
      if (p && q && p.at !== q.at) assert.deepEqual(merged.budgets?.[month], p.at > q.at ? p : q, `round ${seed}: ${month}`)
    }
  }
})

test("deleting and then undoing survives a merge with the copy that only saw the delete", () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    const start = merge(anyNotebook(r), addEntries(EMPTY, [someEntry(r, "mine", r.int(1, 6))]))
    // The phone's clock can be anywhere, also behind the entry it deletes.
    const { data: without, removed } = removeEntries(start, ["mine"], r.int(1, 8))
    const undone = restoreEntries(without, removed, r.int(1, 8))
    assert.equal(find(merge(start, without), "mine"), undefined, `round ${seed}: the delete goes across`)
    for (const both of [merge(undone, without), merge(without, undone), merge(merge(undone, start), without)]) {
      assert.equal(find(both, "mine")?.amount, removed[0].amount, `round ${seed}: and so does the undo`)
    }
    const again = removeEntries(undone, ["mine"], 1)
    assert.equal(find(merge(again.data, undone), "mine"), undefined, `round ${seed}: and deleting it once more`)
  }
})

test("a phone with a slow clock still wins when it changes something it has seen", () => {
  const seen = withBill(withCarry(withGoal(addEntries(EMPTY, [entry("x", 5000, { updatedAt: 9000 })]), { id: "g", name: "trip", amount: 100, at: 9000 }), { auto: true }, 9000), "rent", "bill", 9000)
  const slow = 100
  assert.equal(find(merge(seen, editEntry(seen, { ...seen.entries[0], amount: 77700 }, slow)), "x")?.amount, 77700)
  assert.equal(find(merge(seen, removeEntries(seen, ["x"], slow).data), "x"), undefined)
  assert.equal(merge(seen, withoutGoal(seen, "g", slow)).goals, undefined)
  assert.equal(merge(seen, withGoal(seen, { id: "g", name: "trip", amount: 200, at: slow })).goals?.[0].amount, 200)
  assert.deepEqual(merge(seen, withCarry(seen, { auto: false }, slow)).carry, { auto: false })
  assert.equal(merge(seen, withBill(seen, "rent", "not", slow)).bills?.rent, "not")
  assert.equal(merge(seen, withBill(seen, "rent", null, slow)).bills, undefined)
})

/** Three phones, each with its own wrong clock, used at random and synced with one another now and then. */
function phones(r: Random) {
  const clocks = [0, r.int(-5000, 5000), r.int(-5000, 5000)]
  const copies: Data[] = [EMPTY, EMPTY, EMPTY]
  const removedOnce = new Set<string>()
  const added = new Set<string>()
  for (let step = 0; step < 60; step++) {
    const p = r.int(0, 2)
    const now = 10000 + step * r.int(1, 40) + clocks[p]
    const data = copies[p]
    const e = data.entries.length ? r.pick(data.entries) : null
    const does = r.int(0, 9)
    if (does <= 2 || !e) {
      copies[p] = addEntries(data, [someEntry(r, `e${step}`, now)])
      added.add(`e${step}`)
    } else if (does <= 4) copies[p] = editEntry(data, { ...e, amount: r.int(500, 900) * 100 }, now)
    else if (does === 5) {
      const { data: without, removed } = removeEntries(data, [e.id], now)
      copies[p] = r.chance(0.5) ? restoreEntries(without, removed, now + 1) : without
      if (!find(copies[p], e.id)) removedOnce.add(e.id)
    } else if (does === 6)
      copies[p] = r.chance(0.7) ? withGoal(data, { id: r.pick(["goal", "g2"]), name: "trip", amount: step + 1, at: now, ...(r.chance(0.5) ? { rest: true } : {}) }) : withoutGoal(data, "goal", now)
    else if (does === 7) copies[p] = r.chance(0.5) ? withBill(data, r.pick(ITEMS), r.pick(["bill", "not", null]), now) : setBudget(data, "2026-12", r.int(1, 9) * 10000, { food: 5000 }, now)
    else {
      const q = r.int(0, 2)
      copies[p] = copies[q] = merge(data, copies[q])
    }
  }
  return { copies, added, removedOnce }
}

test("three phones with wrong clocks all end up with the same notebook, and nothing nobody deleted is missing", () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const { copies, added, removedOnce } = phones(random(seed))
    const [a, b, c] = copies
    const all = merge(merge(a, b), c)
    same(merge(c, merge(b, a)), all, `round ${seed}`)
    same(merge(merge(b, c), a), all, `round ${seed}`)
    for (const id of added) if (!removedOnce.has(id)) assert.ok(find(all, id), `round ${seed}: ${id} is gone`)
  }
})

test("a notebook comes back from its own JSON exactly", () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    // Read once first: that's where an older build's single budget gets its month.
    const { data } = readData(merge(anyNotebook(r), anyNotebook(r)))!
    assert.deepEqual(readData(JSON.parse(JSON.stringify(data))), { data, skipped: 0 }, `round ${seed}`)
  }
})

test("a notebook from a newer version keeps what this one doesn't know, through any change, save and merge", () => {
  const newer = `{
    "entries": [
      { "id": "x", "date": "2026-12-01", "amount": 10000, "income": false, "note": "lunch", "category": "food", "createdAt": 1, "trip": "t", "__proto__": { "odd": 1 }, "constructor": 5,
        "people": [{ "name": "Ana", "amount": 5000, "due": "2026-12-05" }], "parts": [{ "category": "health", "amount": 100, "brand": "x" }] },
      { "id": "y", "date": "2026-12-01", "amount": 90000, "income": false, "note": "vet", "category": "pets", "createdAt": 2 }
    ],
    "planned": [{ "id": "p", "name": "Gym", "amount": 100, "category": "health", "every": "fourweeks", "from": "2026-12-01", "at": 1 }],
    "budget": 500000, "budgets": { "2026-12": { "amount": 500000, "at": 3, "only": true } },
    "goals": [{ "id": "g", "name": "Laptop", "amount": 100, "at": 1, "shared": true }], "carry": { "auto": true, "most": 5 },
    "trips": [{ "id": "t", "name": "Baguio", "at": 1 }], "rounding": { "to": 5 }, "__proto__": { "odd": 2 }, "hasOwnProperty": 1
  }`
  const start = readData(JSON.parse(newer))!
  assert.equal(start.skipped, 1, "one entry couldn't be read")
  assert.deepEqual(
    start.data.entries.map((e) => e.id),
    ["x"],
    "and it isn't counted as money"
  )
  let data = withAside(addEntries(start.data, [entry("z", 9)]), 10, 9)
  data = editEntry(data, entry("x", 1, { note: "dinner", people: start.data.entries[0].people, parts: start.data.entries[0].parts }), 9)
  data = removeEntries(data, ["z"], 10).data
  const saved = readData(JSON.parse(JSON.stringify(data)))!
  assert.equal(saved.skipped, 0, "said once")
  const older = readData({ entries: [entry("x", 1)], budget: 0 })!.data // a tab that never knew any of it
  const raw = JSON.parse(newer)
  for (const d of [saved.data, merge(saved.data, older), merge(older, saved.data), merge(saved.data, saved.data)]) {
    const [x] = d.entries as unknown as Record<string, unknown>[]
    assert.deepEqual([x.note, x.trip, x.constructor, Object.getOwnPropertyDescriptor(x, "__proto__")?.value], ["dinner", "t", 5, { odd: 1 }])
    assert.deepEqual([x.people, x.parts], [raw.entries[0].people, raw.entries[0].parts])
    assert.deepEqual(new Set(d.unread), new Set([raw.entries[1], raw.planned[0]]))
    const top = d as unknown as Record<string, unknown>
    assert.deepEqual([top.trips, top.rounding, top.hasOwnProperty], [raw.trips, raw.rounding, 1])
    assert.deepEqual(Object.getOwnPropertyDescriptor(d, "__proto__")?.value, { odd: 2 })
    assert.equal(Object.getPrototypeOf(d), Object.prototype)
    assert.deepEqual([d.budgets, d.goals, d.carry], [raw.budgets, raw.goals, raw.carry])
  }
})

test("a list this version doesn't know is put together item by item, and what was deleted stays deleted", () => {
  const trips = (list: object[], extra: Partial<Data> = {}) => ({ ...EMPTY, ...extra, trips: list }) as Data
  const [baguio, cebu] = [
    { id: "t1", name: "Baguio", at: 1 },
    { id: "t2", name: "Cebu", at: 2 },
  ]
  const sagada = { ...baguio, name: "Sagada", at: 5 }
  assert.deepEqual(merge(trips([baguio, cebu]), trips([sagada])), trips([cebu, sagada]))
  assert.deepEqual(merge(trips([sagada]), trips([baguio, cebu])), trips([cebu, sagada]))
  assert.deepEqual(merge(trips([baguio, cebu]), { ...EMPTY, deleted: { t1: 9 } }), trips([cebu], { deleted: { t1: 9 } }))
  // A list of anything else is one value: its order means something, and so does what's no longer in it.
  const pinned = (list: string[], at?: number) => ({ ...EMPTY, ...(at ? { stamps: { pinned: at } } : {}), pinned: list }) as unknown as Data
  const same = pinned(["transport", "food", "bills", "food"])
  assert.deepEqual(merge(same, same), same)
  assert.deepEqual(merge(pinned(["food", "bills"], 1), pinned(["food"], 2)), pinned(["food"], 2))
  assert.deepEqual(merge(pinned(["food"], 2), pinned(["food", "bills"], 1)), pinned(["food"], 2))
})

test("changing a bill here keeps what a newer version wrote on it", () => {
  const plan = { id: "p", name: "Rent", amount: 100, category: "bills" as const, every: "month" as const, from: "2026-12-05", times: 3, at: 1, account: "gcash" }
  const { account: _, times: __, ...mine } = plan
  assert.deepEqual(withPlanned({ ...EMPTY, planned: [plan] }, { ...mine, amount: 200, at: 5 }).planned, [{ ...mine, account: "gcash", amount: 200, at: 5 }])
})

test("at the same instant, the copy with more in it wins", () => {
  // Version 2.0.0 leaves out what it doesn't know, and keeps the time.
  const whole = entry("a", 5, { own: "own:pets", parts: [{ category: "health", amount: 100 }] })
  const { own: _, ...less } = whole
  for (const poorer of [less, entry("a", 5)])
    for (const [a, b] of [[whole, poorer], [poorer, whole]]) assert.deepEqual(merge({ ...EMPTY, entries: [a] }, { ...EMPTY, entries: [b] }).entries, [whole]) // prettier-ignore
})

test("an id that every object already has can't come back after it's deleted, because it's never read", () => {
  const read = readData({ entries: [JSON.parse(`{ "id": "__proto__", "date": "2026-12-01", "amount": 100, "income": false, "note": "x", "category": "food", "createdAt": 1 }`)], budget: 0 })!
  assert.deepEqual([read.data.entries, read.skipped], [[], 1])
})

test("something set aside comes back when a version can read it, and goes when it's deleted or replaced", () => {
  const vet = entry("v", 5)
  const aside: Data = { ...EMPTY, unread: [{ ...vet, category: "pets" }] }
  const known = readData({ ...EMPTY, unread: [vet, { ...vet, id: "w", category: "pets" }] })!
  assert.deepEqual([known.data.entries, known.data.unread?.length, known.skipped], [[vet], 1, 0])
  const gym = { id: "p", name: "Gym", amount: 100, category: "health", every: "fourweeks", from: "2026-12-01", at: 1 }
  const twice = readData(readData({ ...EMPTY, planned: [gym] })!.data)!.data
  assert.deepEqual([twice.unread, twice.goals], [[gym], undefined], "a bill never comes back as a goal")
  const newer = { ...vet, updatedAt: 9 }
  for (const [a, b] of [
    [aside, { ...EMPTY, entries: [newer] }],
    [{ ...EMPTY, entries: [newer] }, aside],
    [aside, { ...EMPTY, deleted: { v: 9 } }],
  ])
    assert.equal(merge(a, b).unread, undefined)
  // An older version of it here is shown until then, and the newer one is still kept.
  const both = merge({ ...EMPTY, entries: [entry("v", 1)] }, aside)
  assert.deepEqual([both.entries.length, both.unread?.length], [1, 1])
})

test("garbage never throws, and whatever is read from it can be merged and read again", () => {
  for (const x of [undefined, NaN, () => 1, Symbol("x"), 1n, [], new Map(), { entries: [undefined, NaN, () => 1] }]) assert.doesNotThrow(() => readData(x))
  // As text, so every piece is a new one and nothing can end up inside itself.
  const JUNK = ["null", "true", "-1", "0", "1.5", "1e999", '""', '"x"', '"2026-02-31"', "[]", "{}", "[null]", "[[]]", '{"id":1}', '{"__proto__":1}', '{"constructor":{"x":1}}']
  for (const x of JUNK) assert.doesNotThrow(() => readData(JSON.parse(x)))
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const r = random(seed)
    // A good notebook with junk written over random places in it.
    const data = JSON.parse(JSON.stringify(anyNotebook(r)))
    for (let i = 0; i < 6; i++) {
      let at = data
      while (true) {
        const key = r.pick(Object.keys(at).length ? Object.keys(at) : ["x"])
        if (at[key] && typeof at[key] === "object" && r.chance(0.7)) at = at[key]
        else {
          at[r.chance(0.1) ? "extra" : key] = JSON.parse(r.pick(JUNK))
          break
        }
      }
    }
    const read = readData(data)
    if (!read) {
      assert.ok(!Array.isArray(data.entries), `round ${seed}: only something without entries isn't a notebook`)
      continue
    }
    assert.equal(read.data.entries.length + read.skipped, data.entries.length, `round ${seed}: everything is counted`)
    assert.deepEqual(readData(read.data)?.data, read.data, `round ${seed}: reading it again changes nothing`)
    assert.doesNotThrow(() => merge(read.data, anyNotebook(r)), `round ${seed}`)
  }
})

// Smaller cases that went wrong once, each as short as it can be.

test("editing an entry that was deleted elsewhere a moment ago keeps the edit", () => {
  const seen = addEntries(EMPTY, [entry("x", 5)])
  const without = removeEntries(seen, ["x"], 10).data
  const edited = editEntry(without, { ...seen.entries[0], amount: 77700 }, 20)
  assert.equal(edited.entries.length, 1)
  assert.equal(find(merge(edited, without), "x")?.amount, 77700)
})

test("a slow clock still wins for a budget, a planned bill and a vote", () => {
  const bill: PlannedBill = { id: "p", name: "rent", amount: 1000, category: "bills", every: "month", from: "2026-12-05", at: 9000 }
  const vote: TipVote = { id: "t", kind: "limit", vote: 1, at: 9000, features: {} }
  const seen = withVote(withPlanned(setBudget(EMPTY, "2026-12", 1000, undefined, 9000), bill), vote)
  const got = [
    merge(seen, setBudget(seen, "2026-12", 2000, undefined, 100)).budgets?.["2026-12"].amount,
    merge(seen, withPlanned(seen, { ...bill, amount: 2000, at: 100 })).planned?.[0].amount,
    merge(seen, withVote(seen, { ...vote, vote: -1, at: 100 })).votes?.[0].vote,
  ]
  assert.deepEqual(got, [2000, 2000, -1])
})

test("a vote that was taken back stays back, and can be given again", () => {
  const vote: TipVote = { id: "habit:coffee:2026-12", kind: "habit", vote: -1, at: 9000, features: {} }
  const seen = withVote(EMPTY, vote)
  const without = withoutVote(seen, vote.id, 100) // on a phone whose clock is behind
  const again = withVote(without, { ...vote, vote: 1, at: 100 })
  assert.deepEqual([merge(seen, without).votes, merge(without, seen).votes], [undefined, undefined])
  for (const both of [merge(seen, again), merge(again, without)]) assert.equal(both.votes?.[0].vote, 1)
})

test("putting back a planned bill or a balance after removing it survives a merge", () => {
  const bill: PlannedBill = { id: "p", name: "rent", amount: 1000, category: "bills", every: "month", from: "2026-12-05", at: 5 }
  const check: Check = { id: "k", of: "cash", date: "2026-12-01", at: 5, amount: 1000 }
  const seen = withCheck(withPlanned(EMPTY, bill), check)
  const undone = withCheck(withPlanned(withoutCheck(withoutPlanned(seen, "p", 10), "k", 10), bill), check)
  const merged = merge(undone, undone)
  assert.deepEqual([merged.planned?.length, merged.checks?.length], [1, 1])
})

test("a day that's no longer marked quiet stays that way", () => {
  const seen = withQuiet(EMPTY, "2026-12-01", 5)
  const gone = withoutQuiet(seen, "2026-12-01", 1) // on a phone whose clock is behind
  assert.equal(merge(gone, seen).quiet, undefined)
  assert.equal(merge(seen, gone).quiet, undefined)
  assert.deepEqual(merge(withQuiet(gone, "2026-12-01", 1), gone).quiet, ["2026-12-01"])
})

test("the same entry twice in one copy keeps the newest, whichever side that copy is on", () => {
  const twice: Data = { entries: [entry("x", 1, { updatedAt: 9, note: "new" }), entry("x", 1, { updatedAt: 5, note: "old" })], budget: 0 }
  assert.deepEqual([find(merge(twice, EMPTY), "x")?.note, find(merge(EMPTY, twice), "x")?.note], ["new", "new"])
})

test("an entry whose time isn't a real number isn't kept, or it's lost on the next save", () => {
  const read = readData(JSON.parse(`{"budget":0,"entries":[${JSON.stringify(entry("x", 1)).replace('"createdAt":1', '"createdAt":1e999')}]}`))!
  assert.equal(readData(JSON.parse(JSON.stringify(read.data)))!.data.entries.length, read.data.entries.length)
})

test("an old copy's one budget still covers its months after a merge with a newer notebook", () => {
  // Reading a copy from an older build writes its one number down under the notebook's first month.
  const old = readData({ entries: [entry("x", 1, { date: "2026-10-05" })], budget: 800000 })!.data
  const now = setBudget(addEntries(EMPTY, [entry("y", 2)]), "2026-12", 500000, undefined, 5)
  assert.equal(budgetFor(merge(old, now), "2026-10")?.amount, 800000)
})

test("removing thousands of entries is quick", () => {
  const entries = Array.from({ length: 20_000 }, (_, i) => ({ id: `e${i}`, date: "2026-12-01", amount: 100, income: false, note: "x", category: "food" as const, createdAt: 1 }))
  const start = performance.now()
  const { data } = removeEntries(
    { entries, budget: 0 },
    entries.slice(0, 5000).map((e) => e.id),
    2
  )
  assert.equal(data.entries.length, 15_000)
  assert.ok(performance.now() - start < 1000)
})
