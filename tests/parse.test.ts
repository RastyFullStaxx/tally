// Reading a typed line. A plain line must never change meaning because of the patterns around it.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { parseAmount, readLine, readLines, type Draft } from "../src/lib/parse.ts"
import { mine, othersShare, spending, type Entry } from "../src/lib/model.ts"

type People = { name: string; balance: number }[]
const today = "2026-12-25" // a Friday
const read = (text: string, people: People = []) => readLine(text, { today, people })
const draft = (text: string, people?: People): Draft => {
  const r = read(text, people)
  assert.equal(r.kind, "entry", `${text}: ${r.kind === "hint" ? r.text : r.kind}`)
  return (r as { draft: Draft }).draft
}
const hint = (text: string) => {
  const r = read(text)
  assert.equal(r.kind, "hint", text)
  return (r as { text: string }).text
}
const entry = (d: Draft) => d as Entry

test("a plain line: the largest number is the amount, the rest is the note", () => {
  assert.deepEqual(draft("coffee 120"), { amount: 12000, income: false, note: "coffee", category: "food" })
  assert.equal(draft("120 coffee").amount, 12000)
  assert.equal(draft("grab 1,250.50").amount, 125050)
  assert.deepEqual(draft("7-eleven 85"), { amount: 8500, income: false, note: "7-eleven", category: "food" })
  assert.deepEqual([draft("2 coffees 240").amount, draft("2 coffees 240").note], [24000, "2 coffees"])
  assert.equal(draft("p150 lunch").amount, 15000)
  assert.equal(draft("₱99 snacks").amount, 9900)
  assert.equal(draft("lunch 150 pesos").note, "lunch")
  assert.equal(draft("bus p2p 45").amount, 4500)
  assert.equal(draft("receipt 120+80").amount, 20000)
  assert.deepEqual(draft("+25k salary"), { amount: 2500000, income: true, note: "salary", category: "income" })
  assert.deepEqual(draft("+ 500 sideline"), { amount: 50000, income: true, note: "sideline", category: "income" })
  assert.equal(draft("salary 12500").income, true)
})

test("the word list picks the longest phrase it knows, and a guesser can be plugged in", () => {
  assert.equal(draft("grab to office 186").category, "transport")
  assert.equal(draft("grab food 300").category, "food")
  assert.equal(draft("meralco 2340").category, "bills")
  assert.equal(draft("mystery 50").category, "other")
  const guessed = readLine("mystery 50", { today, guess: () => "health" })
  assert.equal(guessed.kind === "entry" && guessed.draft.category, "health")
})

test("money back lowers spending in its category and is never income", () => {
  const back = draft("refund 500 lazada")
  assert.deepEqual(back, { amount: 50000, income: true, note: "refund lazada", category: "shopping" })
  assert.deepEqual(spending(entry(back)), [{ category: "shopping", amount: -50000 }])
  assert.equal(draft("+50 refund").category, "other")
})

test("save and withdraw move money in and out of savings", () => {
  assert.deepEqual(draft("save 2000"), { amount: 200000, income: false, note: "", category: "savings" })
  assert.deepEqual(draft("save 2000 emergency fund"), { amount: 200000, income: false, note: "emergency fund", category: "savings" })
  assert.deepEqual(draft("1000 savings"), { amount: 100000, income: false, note: "", category: "savings" })
  assert.deepEqual(draft("withdraw 500 from savings"), { amount: 50000, income: true, note: "", category: "savings" })
  assert.deepEqual(draft("nag ipon para sa laptop 3000"), { amount: 300000, income: false, note: "laptop", category: "savings" })
  assert.notEqual(draft("save more 1500").category, "savings", "SaveMore is a supermarket")
})

test("one receipt over several categories always adds up", () => {
  const d = draft("puregold 2000: food 1500, health 500")
  assert.deepEqual(d, { amount: 200000, income: false, note: "puregold", category: "food", parts: [{ category: "health", amount: 50000 }] })
  assert.deepEqual(spending(entry(d)), [
    { category: "food", amount: 150000 },
    { category: "health", amount: 50000 },
  ])
  // What the parts leave belongs to the place.
  assert.deepEqual(draft("puregold 2000: medicine 500"), { amount: 200000, income: false, note: "puregold", category: "groceries", parts: [{ category: "health", amount: 50000, note: "medicine" }] })
  // No total: the parts are the total. One part without an amount takes the rest.
  assert.equal(draft("mall: shoes 1,500 and lunch 250").amount, 175000)
  assert.deepEqual(draft("puregold 2,000: food 1,500, health").parts, [{ category: "health", amount: 50000 }])
  assert.match(hint("puregold 2000: food 1500, health 700"), /₱200 more than ₱2,000/)
  assert.match(hint("puregold 2000: food 1500, health, bills"), /Only one part/)
  assert.match(hint("puregold: food 1500, health"), /total before the colon/)
})

test("lines that only look like splits stay ordinary", () => {
  for (const [text, amount] of [
    ["banana split 120", 12000],
    ["split type aircon 25000", 2500000],
    ["25000 split type aircon", 2500000],
    ["lunch 12:30 250", 25000],
    ["lunch: 120", 12000],
    ["note: lunch 120", 12000],
    ["borrowed book fine 50", 5000],
    ["paid parking 50", 5000],
  ] as const) {
    const d = draft(text)
    assert.deepEqual([d.amount, d.parts, d.people], [amount, undefined, undefined], text)
  }
})

test("a bill split with others counts only your share", () => {
  const three = draft("dinner 1200 split 3")
  assert.deepEqual([three.amount, three.category, mine(entry(three))], [120000, "food", 40000])
  assert.deepEqual(draft("dinner 1000 kkb 3").people, [{ name: "", amount: 66666 }], "you take the odd centavos")
  assert.deepEqual(draft("dinner 1200 split with ana, ben").people, [
    { name: "Ana", amount: 40000 },
    { name: "Ben", amount: 40000 },
  ])
  assert.deepEqual(draft("samgyup 900 hati kay ana").people, [{ name: "Ana", amount: 45000 }])
  assert.deepEqual(draft("samgyup 900 split ana", [{ name: "Ana", balance: 0 }]).people, [{ name: "Ana", amount: 45000 }])
  assert.deepEqual(draft("dinner 1200 ana owes 500").people, [{ name: "Ana", amount: 50000 }])
  assert.match(hint("dinner 1200 ana owes 1500"), /more than ₱1,200/)
})

test("every even split adds up to the centavo", () => {
  for (let amount = 1; amount < 4000; amount += 37) {
    for (let n = 2; n <= 20; n++) {
      const r = readLine(`dinner ${amount / 100} split ${n}`, { today })
      if (r.kind !== "entry" || !r.draft.people) continue
      const share = othersShare(r.draft)
      assert.equal(share + mine(entry(r.draft)), r.draft.amount)
      assert.ok(mine(entry(r.draft)) - share / (n - 1) < n, "yours is at most n - 1 centavos more")
    }
  }
})

test("lending, borrowing and paying back are neither spending nor income", () => {
  const passes = (d: Draft, text: string) => assert.deepEqual([mine(entry(d)), spending(entry(d))], [0, []], text)
  for (const text of ["ana borrowed 3000", "lent ana 3000", "lent 3000 to ana", "pahiram kay ana 3000", "utang ni ana 3000"]) {
    const d = draft(text)
    assert.deepEqual([d.income, d.people], [false, [{ name: "Ana", amount: 300000 }]], text)
    passes(d, text)
  }
  for (const text of ["borrowed 500 from mama", "utang kay mama 500", "hiram 500 kay mama"]) {
    const d = draft(text)
    assert.deepEqual([d.income, d.people], [true, [{ name: "Mama", amount: 50000 }]], text)
    passes(d, text)
  }
  const owing: People = [{ name: "Ana", balance: 300000 }]
  for (const text of ["ana paid 3000", "+3000 ana", "bayad ni ana 3000", "ana payment 3000"]) {
    const d = draft(text, owing)
    assert.deepEqual([d.income, d.people], [true, [{ name: "Ana", amount: 300000 }]], text)
    passes(d, text)
  }
  assert.equal(mine(entry(draft("ana paid 3500", owing))), 50000, "anything over what she owes is yours")
  const owed: People = [{ name: "Mama", balance: -50000 }]
  assert.deepEqual(draft("paid mama 500", owed).people, [{ name: "Mama", amount: 50000 }])
  assert.deepEqual(draft("paid back mama 500").people, [{ name: "Mama", amount: 50000 }])
  // Paying someone you owe nothing is spending, and money from someone who owes you nothing is income.
  assert.equal(draft("paid ben 1000").people, undefined)
  assert.equal(draft("electric payment 1500").category, "bills")
  assert.deepEqual([draft("+3000 ben").category, draft("+3000 ben").people], ["income", undefined])
})

test("a date at either end moves the line to that day", () => {
  const at = (text: string) => {
    const r = read(text)
    return r.kind === "entry" ? [r.date, r.draft.amount, r.draft.note] : r
  }
  assert.deepEqual(at("yesterday grab 120"), ["2026-12-24", 12000, "grab"])
  assert.deepEqual(at("grab 120 kahapon"), ["2026-12-24", 12000, "grab"])
  assert.deepEqual(at("3 days ago lunch 90"), ["2026-12-22", 9000, "lunch"])
  assert.deepEqual(at("last friday movie 380"), ["2026-12-18", 38000, "movie"])
  assert.deepEqual(at("last thursday movie 380"), ["2026-12-24", 38000, "movie"])
  assert.deepEqual(at("dec 20 gifts 1500"), ["2026-12-20", 150000, "gifts"])
  assert.deepEqual(at("gifts 1500 20 dec"), ["2026-12-20", 150000, "gifts"])
  assert.deepEqual(at("dec 30 party 500"), ["2025-12-30", 50000, "party"], "never in the future")
  assert.deepEqual(at("12/3 load 100"), ["2026-12-03", 10000, "load"])
  assert.deepEqual(at("today lunch 90"), [null, 9000, "lunch"])
  assert.deepEqual(at("feb 30 lunch 90"), [null, 9000, "feb 30 lunch"], "not a real date")
  assert.deepEqual(at("oct 3"), [null, 300, "oct"], "nothing would be left to be the amount")
  assert.deepEqual(at("black friday shoes 900"), [null, 90000, "black friday shoes"])
  assert.deepEqual(at("yesterday puregold 2000: food 1500, health 500"), ["2026-12-24", 200000, "puregold"])
  assert.deepEqual(at("yesterday dinner 900 split 3"), ["2026-12-24", 90000, "dinner"])
})

test("a real balance is read as one, and a balance bike is not", () => {
  assert.deepEqual(read("balance 12000"), { kind: "balance", of: "cash", amount: 1200000 })
  assert.deepEqual(read("savings balance 30k"), { kind: "balance", of: "savings", amount: 3000000 })
  assert.equal(draft("balance bike 5000").note, "balance bike")
})

test("a line Tally can't use says what to type instead", () => {
  assert.match(hint("coffee"), /coffee 120/)
  assert.match(hint("coffee 1,2"), /1,250/)
  assert.match(hint("x 9999999999"), /999,999,999/)
  assert.match(hint("-50 refund"), /refund 50/)
  assert.equal(parseAmount("0"), null)
  assert.equal(parseAmount("99999999+999999999"), null)
})

test("pasted lines are read one by one", () => {
  const { readings, skipped } = readLines("- coffee 120\nyesterday grab 90\n\nhello\n• lunch 150", { today })
  assert.deepEqual(
    readings.map((r) => [r.draft.note, r.date]),
    [
      ["coffee", null],
      ["grab", "2026-12-24"],
      ["lunch", null],
    ]
  )
  assert.equal(skipped, 1)
})
