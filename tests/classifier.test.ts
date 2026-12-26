// The category guesser: exact repeats, then your entries and the word list weighed together, then the letters.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { isSlip, predictCategory, trainCategoryModel } from "../src/lib/classifier.ts"
import type { CategoryId, Entry } from "../src/lib/model.ts"
import { readLine } from "../src/lib/parse.ts"

const DAY = 86_400_000
let seq = 0
const entry = (note: string, category: CategoryId, daysAgo = 1, extra: Partial<Entry> = {}): Entry => ({
  id: `c${++seq}`,
  date: "2026-10-10",
  amount: 20_000,
  income: false,
  note,
  category,
  createdAt: (1_000 - daysAgo) * DAY,
  ...extra,
})
const each = (notes: string[], category: CategoryId, daysAgo = 1) => notes.map((n) => entry(n, category, daysAgo))
const guess = (entries: Entry[], note: string, pesos = 200) => predictCategory(trainCategoryModel(entries), note, pesos * 100)
const category = (entries: Entry[], note: string, pesos?: number) => guess(entries, note, pesos).category

test("with no history, the word list decides", () => {
  const { category: found, source, confidence } = guess([], "jolibee lunch")
  assert.deepEqual([found, source], ["food", "known"])
  assert.ok(confidence > 0.5 && confidence < 1)
  assert.deepEqual(guess([], "zzqx"), { category: "other", confidence: 0, source: "default" })
  assert.equal(guess([], "").source, "default")
  assert.equal(guess([], "!!! 150").source, "default")
})

test("a phrase beats the words inside it", () => {
  // Water is a bill, food is Food, and neither says anything about these.
  const es = each(["maynilad water", "water bill oct", "water bill nov"], "bills")
  assert.equal(category(es, "bottled water"), "food")
  assert.equal(category([], "dog food 2kg"), "groceries")
  assert.equal(category([], "rice meal"), "food")
  assert.equal(category([], "starbucks gift card"), "shopping")
})

test("the thing says more than the place, the last word more than the first, and details the least", () => {
  const cases: [string, CategoryId][] = [
    ["7-eleven load", "bills"],
    ["load 7-eleven", "bills"],
    ["shell coffee", "food"],
    ["lunch sm", "food"],
    ["watsons shampoo", "groceries"],
    ["movie snacks", "food"],
    ["gym shoes", "shopping"],
    ["coffee subscription", "bills"],
    ["grab to dentist", "transport"],
    ["trike palengke", "transport"],
    ["dinner at hotel", "food"],
    ["regalo para sa birthday", "shopping"],
    ["gamot ng pusa", "health"],
    ["chicken rice", "food"],
    ["hulugan cellphone", "bills"],
    ["hulog sa laptop", "bills"],
  ]
  for (const [note, want] of cases) assert.equal(category([], note), want, note)
})

test("the amount only settles what the word leaves open", () => {
  assert.equal(category([], "water", 20), "food")
  assert.equal(category([], "water", 640), "bills")
  for (const pesos of [1, 200, 90_000]) {
    assert.equal(category([], "coffee", pesos), "food")
    assert.equal(guess(each(["rent", "condo dues"], "bills"), "zzqx", pesos).source, "default", "an amount like the rent isn't rent")
  }
})

test("an exact repeat takes the category you gave it last, counting edits as fresh", () => {
  assert.deepEqual(guess([entry("starbucks", "leisure", 5), entry("Starbucks", "food", 1)], "starbucks!"), { category: "food", confidence: 1, source: "repeat" })
  assert.equal(category([entry("milk tea", "food", 1), entry("milk tea", "leisure", 9, { updatedAt: 1_000 * DAY })], "milk tea"), "leisure")
  // The order the entries are kept in only matters at the same instant, as when several lines are pasted.
  assert.equal(category([entry("kape", "leisure", 1), entry("kape", "food", 30)], "kape"), "leisure")
  assert.equal(category([entry("kape", "leisure", 1), entry("kape", "food", 1)], "kape"), "food")
})

test("income is remembered by its exact note and never spreads", () => {
  const es = [entry("ana payment", "income", 1, { income: true })]
  assert.equal(guess(es, "Ana payment").category, "income")
  assert.equal(guess(es, "ana lunch").category, "food")
  assert.equal(guess(es, "ana").source, "default")
  const line = readLine("ana payment 300", { today: "2026-12-25", guess: (note, amount) => category(es, note, amount / 100) })
  assert.ok(line.kind === "entry" && line.draft.income)
})

test("a few entries in one category don't pull in notes that have nothing to do with them", () => {
  const early = each(["movie", "bowling", "climbing w/ ana"], "leisure")
  assert.equal(category(early, "starbucks"), "food")
  assert.equal(category(early, "netflix"), "bills")
  assert.equal(guess(early, "zzqx").source, "default")
  // Nor do many: what you spend on most says nothing about an unknown word.
  const lots = Array.from({ length: 300 }, (_, i) => entry(`lunch ${i}x`, "food"))
  assert.deepEqual(guess(lots, "zzqx vbnq"), { category: "other", confidence: 0, source: "default" })
})

test("two odd entries don't move a name on the list, and three do", () => {
  const odd = each(["starbucks venti", "starbucks grande", "starbucks tall"], "leisure")
  assert.equal(category(odd.slice(0, 1), "starbucks with ben"), "food")
  assert.equal(category(odd.slice(0, 2), "starbucks with ben"), "food")
  assert.equal(category(odd, "starbucks with ben"), "leisure")
  assert.equal(guess(odd, "starbucks with ben").source, "learned")
  assert.equal(category(odd, "jollibee with ben"), "food", "the rest of the list stays")
})

test("a habit isn't lost by not writing it for a while, and a new one replaces it quickly", () => {
  const old = each(["watsons sale", "watsons promo", "watsons haul", "watsons ulit"], "shopping", 700)
  assert.equal(category([...old, entry("jeep", "transport", 0)], "watsons muna"), "shopping")
  const before = Array.from({ length: 20 }, (_, i) => entry(`kwarto ${i}x`, "bills", 200))
  assert.equal(category([...before, ...each(["kwarto a", "kwarto b", "kwarto c", "kwarto d", "kwarto e", "kwarto f"], "leisure", 1)], "kwarto bago"), "leisure")
})

test("your own places are learned from the first entry", () => {
  const es = [entry("manang tess", "food"), entry("kanto brew", "food"), entry("dado works", "transport")]
  assert.deepEqual([guess(es, "manang tess kulang").category, guess(es, "manang tess kulang").source], ["food", "learned"])
  assert.equal(category(es, "dado works goma"), "transport")
})

test("a word that only came along isn't credited", () => {
  const es = Array.from({ length: 20 }, (_, i) => entry(i % 2 ? "grab to office" : "grab office", "transport"))
  assert.equal(category(es, "office snacks"), "food")
  assert.equal(category(es, "office"), "transport", "still the best there is on its own")
  const mama = [...Array.from({ length: 10 }, () => entry("dinner mama", "food")), ...Array.from({ length: 3 }, () => entry("gamot mama", "health"))]
  assert.equal(category(mama, "regalo mama"), "shopping")
  assert.equal(
    category(
      Array.from({ length: 30 }, (_, i) => entry(`grab to ${i}x`, "transport")),
      "gift to mama"
    ),
    "shopping",
    "joining words are never evidence"
  )
})

test("words you use for everything don't outvote the one that says what it was", () => {
  const spread = (["food", "food", "food", "food", "health", "health", "transport", "bills"] as const).flatMap((c, i) => [entry(`q${i}x mama`, c), entry(`v${i}x kanina`, c)])
  assert.equal(category(spread, "regalo mama kanina"), "shopping")
})

test("only spending with one category teaches", () => {
  const lent = entry("zzqx", "other", 1, { people: [{ name: "Ana", amount: 20_000 }] })
  const paidBack = entry("ana payment", "income", 1, { income: true, people: [{ name: "Ana", amount: 20_000 }] })
  const saved = entry("laptop fund", "savings")
  const receipt = entry("tindahan zz", "food", 1, { parts: [{ category: "health", amount: 5_000 }] })
  const es = [lent, paidBack, saved, receipt]
  for (const note of ["zzqx", "ana payment", "ana"]) assert.equal(guess(es, note).source, "default", note)
  assert.equal(category(es, "laptop fund"), "shopping")
  assert.equal(category(es, "tindahan zz"), "groceries")
  // Your share of a split bill is spending like any other.
  assert.equal(category([entry("kwarto", "leisure", 1, { people: [{ name: "Ben", amount: 10_000 }] })], "kwarto"), "leisure")
})

test("a refund teaches what it was for", () => {
  const es = [entry("refund zapatoz", "shopping", 1, { income: true })]
  assert.deepEqual(guess(es, "zapatoz"), { category: "shopping", confidence: 1, source: "repeat" })
  assert.equal(category(es, "zapatoz pang bahay"), "shopping")
  assert.equal(guess(es, "refund").source, "default", "the word refund itself means nothing")
})

test("a typo, a short form or words run together find the note they mean", () => {
  const es = [entry("kanto brew", "food"), entry("tita mel store", "groceries"), entry("dado works", "transport")]
  for (const [note, want] of [
    ["knato", "food"],
    ["kantobrew", "food"],
    ["kantobrw", "food"],
    ["titamel", "groceries"],
    ["dadoworks", "transport"],
  ] as const)
    assert.equal(category(es, note), want, note)
  const typo = guess([], "strabucks")
  assert.deepEqual([typo.category, typo.source], ["food", "similar"])
  assert.ok(typo.confidence < guess([], "starbucks").confidence)
  assert.equal(category([], "pureg"), "groceries")
  assert.equal(category([], "lunch parsing"), "food", "nearly a word counts for less than a word")
})

test("words that only share an ending, or a beginning too short to mean anything, are strangers", () => {
  const es = each(["parking", "vulcanizing", "manang tess"], "transport")
  for (const note of ["walking", "barking", "darkening", "organizing", "zing", "man", "pa"]) assert.equal(guess(es, note).source, "default", note)
  for (const note of ["mountain", "happy", "first"]) assert.equal(guess([], note).source, "default", `${note} isn't short for a phrase that starts with it`)
})

test("a slip is one letter added, dropped, changed or swapped, and never the first", () => {
  for (const [a, b] of [
    ["jollibee", "jolibee"],
    ["puregold", "puregoold"],
    ["meralco", "meralko"],
    ["grab", "garb"],
    ["same", "same"],
  ])
    assert.ok(isSlip(a, b) && isSlip(b, a), `${a} ${b}`)
  for (const [a, b] of [
    ["parking", "barking"],
    ["meralco", "maynilad"],
    ["jollibee", "jolibe"],
    ["abcd", "adcb"],
  ])
    assert.ok(!isSlip(a, b) && !isSlip(b, a), `${a} ${b}`)
})

test("odd data doesn't break it: a clock far in the future, very long notes, letters from anywhere", () => {
  const es = [entry("kanto brew", "food", 3), entry("jeep", "transport", -400_000), entry("名前 コーヒー", "food"), entry("constructor toString __proto__", "leisure")]
  const p = guess(es, "kanto brew ulit")
  assert.equal(p.category, "food")
  assert.ok(p.confidence > 0 && p.confidence <= 1)
  assert.equal(category(es, "名前"), "food")
  assert.equal(category(es, "constructor"), "leisure")
  assert.equal(guess([], "constructor").source, "default")
  assert.ok(guess(es, "kanto ".repeat(5_000)).confidence <= 1)
})

test("a guess is always a spending category, and its confidence a share", () => {
  const es = [...each(["kanto brew", "manang tess", "aling cora sabon"], "food"), entry("sweldo", "income", 1, { income: true }), entry("ipon", "savings")]
  for (const note of ["kanto", "tess", "cora load", "grab", "sweldo ko", "ipon", "zz", "sabn"]) {
    const { category: c, confidence } = guess(es, note)
    assert.ok(c !== "savings" && c !== "income", note)
    assert.ok(confidence >= 0 && confidence <= 1, note)
  }
})
