// Your own categories, and your names for the built-in ones: how they're stored, read, learned, counted and removed.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { factsOf } from "../src/lib/advice/facts.ts"
import { advise } from "../src/lib/advice/rules.ts"
import { restoreBackup, toBackup, toCsv } from "../src/lib/backup.ts"
import { bookOf, monthBook, spentOn } from "../src/lib/book.ts"
import { budgetPlan } from "../src/lib/budget.ts"
import { setBudget } from "../src/lib/set-budget.ts"
import { BUILT_IN, categoriesOf, filedUnder, keyOf } from "../src/lib/categories.ts"
import { predictCategory, trainCategoryModel } from "../src/lib/classifier.ts"
import { labelOf } from "../src/lib/describe.ts"
import { settle } from "../src/lib/ledger.ts"
import { moveCategory, restoreCategory, withCategory, withoutCategory } from "../src/lib/own-categories.ts"
import { asTheyWere, canFile, fileUnder, moveToDay } from "../src/lib/several.ts"
import { merge, readData } from "../src/lib/merge.ts"
import type { CategorySetting, Data, Entry } from "../src/lib/model.ts"
import { readLine } from "../src/lib/parse.ts"
import { search, suggest } from "../src/lib/search.ts"
import { alikeIn } from "../src/lib/tidy.ts"

const TODAY = "2026-12-20"
const PETS: CategorySetting = { id: "own:pets", name: "Pets", like: "groceries", art: "pets", at: 1 }
const COFFEE: CategorySetting = { id: "own:cafe", name: "Coffee", like: "food", art: "coffee", at: 1 }
let n = 0
const entry = (date: string, pesos: number, note: string, extra: Partial<Entry> = {}): Entry => ({
  id: `e${++n}`,
  date,
  amount: pesos * 100,
  income: false,
  note,
  category: "other",
  createdAt: n,
  ...extra,
})
const pets = { category: "groceries", own: PETS.id } as const
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, categories: [PETS, COFFEE], ...extra })

test("the built-in ones take your names, and Other can't be put away", () => {
  const mine = categoriesOf([
    { id: "leisure", name: "Gala", at: 1 },
    { id: "health", name: "", hidden: true, at: 1 },
    { id: "other", name: "", hidden: true, at: 1 },
  ])
  assert.equal(mine.get("leisure").name, "Gala")
  assert.equal(mine.get("health").name, "Health")
  assert.deepEqual(
    BUILT_IN.shown.map((c) => c.key).filter((key) => !mine.shown.some((c) => c.key === key)),
    ["health"]
  )
  assert.equal(mine.get("own:never-heard-of").name, "Other")
})

test("an entry in one of your own keeps a built-in category beside it, for a version that doesn't know yours", () => {
  const mine = categoriesOf([PETS])
  assert.deepEqual(filedUnder(PETS.id, mine), pets)
  assert.deepEqual(filedUnder("food", mine), { category: "food" })
  assert.equal(keyOf(pets), PETS.id)
  const saved = readData(JSON.parse(JSON.stringify(book([entry(TODAY, 500, "kibble", pets)]))))!
  assert.equal(saved.data.entries[0].own, PETS.id)
  assert.equal(saved.data.entries[0].category, "groceries")
  assert.deepEqual(saved.data.categories, [PETS, COFFEE])
})

test("yours is counted apart from the one it's like, everywhere", () => {
  const data = book([
    entry("2026-12-01", 900, "kibble", pets),
    entry("2026-12-02", 400, "rice", { category: "groceries" }),
    entry("2026-12-03", 1000, "puregold", { category: "groceries", parts: [{ ...pets, amount: 30000 }] }),
  ])
  const month = monthBook(bookOf(data.entries), "2026-12")
  assert.equal(spentOn(month, PETS.id), 120000)
  assert.equal(spentOn(month, "groceries"), 110000)
  const limited = setBudget(data, "2026-12", 500000, { [PETS.id]: 100000 }, 5)
  const [row] = budgetPlan(limited, "2026-12", TODAY)!.limits
  assert.deepEqual([row.category, row.spent, row.left], [PETS.id, 120000, -20000])
  const mine = categoriesOf(data.categories)
  const found = search(data.entries, "pets", [], TODAY, mine)
  assert.equal(found.spent, 120000)
  assert.equal(search(data.entries, "", [{ kind: "category", category: "groceries" }], TODAY, mine).spent, 110000)
  assert.ok(suggest(data.entries, "pe", TODAY, mine).some((s) => s.label === "Pets"))
  assert.match(toCsv(data.entries, mine), /Expense,Pets,kibble,900\.00/)
  assert.equal(labelOf(data.entries[0], mine), "Pets")
})

test("its name in a line picks it, and so does what you filed there before", () => {
  const entries = [entry("2026-12-01", 900, "kibble", pets)]
  const categories = categoriesOf([PETS, COFFEE])
  const model = trainCategoryModel(entries, categories)
  const guess = (note: string, amount: number) => predictCategory(model, note, amount).category
  const read = (text: string) => {
    const reading = readLine(text, { today: TODAY, guess, categories })
    return reading.kind === "entry" ? reading.draft : null
  }
  assert.deepEqual(filedOf(read("kibble 850")), pets)
  assert.deepEqual(filedOf(read("coffee 120")), { category: "food", own: COFFEE.id })
  assert.deepEqual(filedOf(read("lunch 120")), { category: "food" })
  assert.deepEqual(read("puregold 2000: pets 500, food 300")?.parts, [
    { ...pets, amount: 50000 },
    { category: "food", amount: 30000 },
  ])
  assert.equal(read("puregold 2000: pets 500, food 300")?.category, "groceries")
})

test("a built-in one is found by the name you gave it", () => {
  const named = categoriesOf([{ id: "leisure", name: "Gimik", at: 1 }])
  const model = trainCategoryModel([], named)
  assert.equal(predictCategory(model, "gimik", 20000).category, "leisure")
  assert.equal(predictCategory(trainCategoryModel([]), "gimik", 20000).category, "other")
})
const filedOf = (d: Pick<Entry, "category" | "own"> | null) => d && { category: d.category, ...(d.own ? { own: d.own } : {}) }

test("removing one puts its entries back, on this phone and on the next one that merges", () => {
  const bill = { id: "p", name: "Vet plan", amount: 50000, ...pets, every: "month" as const, from: "2026-12-01", at: 1 }
  const before = setBudget(book([entry("2026-12-01", 900, "kibble", pets), entry("2026-12-02", 50, "candy")], { planned: [bill] }), "2026-12", 500000, { [PETS.id]: 100000, food: 90000 }, 5)
  const after = withoutCategory(before, PETS.id, 100)
  assert.deepEqual(filedOf(after.entries[0]), { category: "groceries" })
  assert.equal(after.entries[1], before.entries[1])
  assert.deepEqual(after.budgets!["2026-12"].limits, { food: 90000 })
  assert.equal(after.planned![0].own, undefined)
  // The other phone logged one more there in the meantime.
  const there = { ...before, entries: [...before.entries, entry("2026-12-05", 300, "leash", pets)] }
  const merged = settle(merge(after, there), 150)
  assert.deepEqual(settle(merge(there, after), 150).entries.length, merged.entries.length)
  assert.deepEqual(
    merged.categories!.map((c) => c.id),
    [COFFEE.id]
  )
  assert.ok(merged.entries.every((e) => !e.own))
  assert.equal(merged.entries.find((e) => e.note === "leash")!.category, "groceries")
  // Undo: the category comes back, and so do its entries.
  const undone = fileUnder(withCategory(after, { ...PETS, at: 200 }), [before.entries[0].id], pets, 200)
  assert.equal(merge(undone, there).entries[0].own, PETS.id)
})

test("undoing a removal brings back its limits, its bills and its parts, and keeps what changed since", () => {
  const receipt = entry("2026-12-02", 2000, "puregold", { category: "groceries", parts: [{ category: "groceries", own: PETS.id, amount: 60000 }, { category: "health", amount: 100 }] }) // prettier-ignore
  const plan = { id: "p", name: "Vet plan", amount: 50000, category: "groceries" as const, own: PETS.id, every: "month" as const, from: "2026-12-20", at: 1 }
  const before = setBudget(book([entry("2026-12-01", 500, "kibble", pets), receipt], { planned: [plan] }), "2026-12", 2000000, { [PETS.id]: 350000, food: 100000 }, 1)
  const removed = withoutCategory(before, PETS.id, 100)
  const renamed = { ...removed, entries: removed.entries.map((e, i) => (i ? e : { ...e, note: "dog food", updatedAt: 150 })) }
  const back = restoreCategory(renamed, before, PETS.id, 200)
  assert.deepEqual(back.budgets!["2026-12"].limits, { [PETS.id]: 350000, food: 100000 })
  assert.deepEqual([back.planned![0].own, back.entries[0].own, back.entries[0].note, back.entries[1].parts?.[0].own], [PETS.id, PETS.id, "dog food", PETS.id])
  assert.equal(merge(removed, back).entries[1].parts?.[0].own, PETS.id, "newer than the removal")
})

test("making one a category for bills makes what's in it bills", () => {
  const receipt = entry("2026-12-02", 2000, "puregold", { category: "food", parts: [{ category: "groceries", own: PETS.id, amount: 60000 }] })
  const moved = moveCategory(book([entry("2026-12-01", 500, "vet plan", pets), receipt, entry("2026-12-01", 90, "taho")]), PETS.id, "bills", 100)
  assert.deepEqual(moved.entries.map((e) => [e.category, e.parts?.[0].category, e.updatedAt]), [["bills", undefined, 100], ["food", "bills", 100], ["other", undefined, undefined]]) // prettier-ignore
})

test("several entries move to a category or a day together, and back to where each one was", () => {
  const [kibble, vet, taho] = [entry("2026-12-01", 500, "kibble", pets), entry("2026-12-02", 900, "vet", { category: "health" }), entry("2026-12-03", 20, "taho", { category: "food" })]
  const before = book([kibble, vet, taho])
  const chosen = [kibble, vet]
  const ids = chosen.map((e) => e.id)
  const filed = fileUnder(before, ids, { category: "food", own: COFFEE.id }, 100)
  assert.deepEqual(filed.entries.map((e) => [e.category, e.own]), [["food", COFFEE.id], ["food", COFFEE.id], ["food", undefined]]) // prettier-ignore
  const moved = moveToDay(filed, ids, "2026-12-09", 100)
  assert.deepEqual(moved.entries.map((e) => [e.date, e.updatedAt]), [["2026-12-09", 101], ["2026-12-09", 101], ["2026-12-03", undefined]]) // prettier-ignore
  // What was written on one of them in between stays.
  const renamed = { ...moved, entries: moved.entries.map((e) => (e.id === vet.id ? { ...e, note: "vet and vaccine", updatedAt: 150 } : e)) }
  const back = asTheyWere(renamed, chosen, 120)
  assert.deepEqual(back.entries.map((e) => [e.date, e.category, e.own, e.note]), [["2026-12-01", "groceries", PETS.id, "kibble"], ["2026-12-02", "health", undefined, "vet and vaccine"], ["2026-12-03", "food", undefined, "taho"]]) // prettier-ignore
  assert.equal(merge(moved, back).entries[0].category, "groceries", "newer than the move")
  const loan = entry("2026-12-04", 500, "ana borrowed", { people: [{ name: "Ana", amount: 50000 }] })
  const kinds = [
    kibble,
    loan,
    entry("2026-12-05", 100, "salary", { income: true, category: "income" }),
    entry("2026-12-05", 100, "", { category: "savings" }),
    entry("2026-12-06", 90, "refund", { income: true, category: "shopping" }),
  ]
  assert.deepEqual(kinds.map(canFile), [true, false, false, false, true])
})

test("a new one finds the past entries that name it", () => {
  const entries = [
    entry("2026-12-01", 120, "iced coffee", { category: "food" }),
    entry("2026-12-02", 900, "Pet food", { category: "groceries" }),
    entry("2026-12-03", 90, "coffees for the team", { category: "food" }),
    entry("2026-12-04", 90, "+", { category: "income", income: true }),
    entry("2026-12-05", 90, "coffee table", { category: "shopping", own: "own:x" }),
  ]
  assert.deepEqual(alikeIn(entries, "Coffee"), [entries[0], entries[2]])
  assert.deepEqual(alikeIn(entries, "Pets"), [entries[1]])
  assert.deepEqual(alikeIn(entries, "My stuff"), [])
  const home = [
    entry(TODAY, 3000, "padala mama", { category: "other" }),
    entry(TODAY, 500, "ambag kuryente", { category: "other" }),
    entry(TODAY, 90, "papa johns", { category: "food" }),
    entry(TODAY, 80, "scissors", { category: "other" }),
  ]
  assert.deepEqual(alikeIn(home, "Family"), home.slice(0, 2), "what's sent home, and no pizza")
  assert.deepEqual(alikeIn(home, "Pamilya"), home.slice(0, 2))
  assert.deepEqual(alikeIn([entry(TODAY, 90, "milk tea"), entry(TODAY, 900, "nestogen baby milk")], "Baby milk").map((e) => e.note), ["nestogen baby milk"], "all of the name") // prettier-ignore
})

test("a backup carries them, and a damaged one keeps its entries", () => {
  const data = book([entry("2026-12-01", 900, "kibble", pets)])
  const back = restoreBackup({ entries: [], budget: 0 }, JSON.parse(toBackup(data)!) as unknown)
  assert.deepEqual(back.data.categories, data.categories)
  assert.equal(back.data.entries[0].own, PETS.id)
  const damaged = {
    ...data,
    categories: [
      { ...PETS, like: "nonsense" },
      { id: "own:x", name: "", like: "food", at: 1 },
      { id: "food", name: "Kain", at: 1 },
    ],
  }
  // The entries stay where they are, under a stand-in that's older than the real one.
  const broken = settle(readData(damaged)!.data, 9)
  assert.deepEqual(broken.categories!.map((c) => [c.id, c.name, c.like]), [["food", "Kain", undefined], [PETS.id, "Pets", "other"], ["own:x", "Your own", "food"]]) // prettier-ignore
  assert.equal(broken.entries[0].own, PETS.id)
  const fixed = merge(broken, { ...data, entries: [] })
  assert.deepEqual([fixed.categories!.find((c) => c.id === PETS.id), fixed.unread], [PETS, [damaged.categories[1]]])
})

test("advice asks for less of what's a choice, by your own say", () => {
  const month = (m: string, pesos: number) => Array.from({ length: 20 }, (_, i) => entry(`2026-${m}-${String(i + 1).padStart(2, "0")}`, pesos, "treats", pets))
  const entries = [...month("09", 100), ...month("10", 100), ...month("11", 100), ...month("12", 200)]
  const cards = (need: boolean) => advise(factsOf(book(entries, { categories: [{ ...PETS, need }] }), TODAY)).map((c) => c.headline)
  assert.ok(cards(false).includes("Pets is ₱2,000 above your usual"))
  assert.ok(!cards(true).some((h) => h.startsWith("Pets")))
})
