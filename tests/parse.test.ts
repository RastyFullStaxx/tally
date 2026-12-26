// Reading a typed line. A plain line must never change meaning because of the patterns around it.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { parseAmount } from "../src/lib/line/amounts.ts"
import { readLine, readLines, readMany } from "../src/lib/parse.ts"
import type { Draft } from "../src/lib/line/reading.ts"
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

test("a list copied out of a chat keeps the day each message was sent, and loses its sender", () => {
  const pasted = (text: string, today = "2026-12-26") => readLines(text, { today }).readings.map((r) => [r.draft.note, r.draft.amount / 100, r.date])
  assert.deepEqual(pasted("[24/12/2026, 9:41:05 PM] Ana: pamasahe 45\n[25/12/2026, 8:02:11 AM] Ana: ham 900\nqueso 250"), [["pamasahe", 45, "2026-12-24"], ["ham", 900, "2026-12-25"], ["queso", 250, "2026-12-25"]]) // prettier-ignore
  assert.deepEqual(pasted("12/24/26, 21:41 - Ana Cruz: grab 180\n\u200e[12/5/26, 9:41\u202fPM] Ben: lunch 120"), [["grab", 180, "2026-12-24"], ["lunch", 120, "2026-12-05"]]) // prettier-ignore
  assert.deepEqual(pasted("12/20 dentist 1500\nlunch: 150"), [
    ["dentist", 1500, "2026-12-20"],
    ["lunch", 150, null],
  ])
})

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
    return r.kind === "entry" || r.kind === "later" ? [r.date, r.draft.amount, r.draft.note] : r
  }
  assert.deepEqual(at("yesterday grab 120"), ["2026-12-24", 12000, "grab"])
  assert.deepEqual(at("grab 120 kahapon"), ["2026-12-24", 12000, "grab"])
  assert.deepEqual(at("3 days ago lunch 90"), ["2026-12-22", 9000, "lunch"])
  assert.deepEqual(at("last friday movie 380"), ["2026-12-18", 38000, "movie"])
  assert.deepEqual(at("last thursday movie 380"), ["2026-12-24", 38000, "movie"])
  assert.deepEqual(at("dec 20 gifts 1500"), ["2026-12-20", 150000, "gifts"])
  assert.deepEqual(at("gifts 1500 20 dec"), ["2026-12-20", 150000, "gifts"])
  assert.deepEqual(at("dec 30 party 500"), ["2026-12-30", 50000, "party"], "five days ahead, not a year ago")
  assert.equal(read("dec 30 party 500").kind, "later", "and not spent yet")
  assert.deepEqual(at("mar 30 party 500"), ["2026-03-30", 50000, "party"], "further off, it's the one gone by")
  assert.deepEqual(at("12/3 load 100"), ["2026-12-03", 10000, "load"])
  assert.deepEqual(at("today lunch 90"), ["2026-12-25", 9000, "lunch"], "said, so it holds on another day's page too")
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

test("a year is part of the date, or of a planner's name, never the price", () => {
  const at = (text: string) => {
    const r = read(text)
    return r.kind === "entry" ? [r.date, r.draft.amount, r.draft.note] : r
  }
  for (const text of [
    "dec 3 2026 coffee 120",
    "coffee 120 dec 3 2026",
    "coffee 120 dec 3, 2026",
    "3 dec 2026 coffee 120",
    "12/3/2026 coffee 120",
    "coffee 120 12/3/26",
    "2026-12-03 coffee 120",
    "coffee 120 on dec 3",
  ]) {
    assert.deepEqual(at(text), ["2026-12-03", 12000, "coffee"], text)
  }
  assert.deepEqual(at("planner 2027 350"), [null, 35000, "planner 2027"])
  assert.deepEqual(at("rent 2000 water 500"), [null, 200000, "rent water 500"])
  assert.deepEqual(at("phone 2026"), [null, 202600, "phone"], "with nothing else it could be")
  assert.deepEqual(at("2 shoes 2026"), [null, 202600, "2 shoes"])
  assert.deepEqual(at("feb 29 coffee 20"), ["2024-02-29", 2000, "coffee"])
})

test("half a kilo isn't the 2nd of January, and 7/11 isn't in July", () => {
  const at = (text: string) => {
    const r = read(text)
    return r.kind === "entry" ? [r.date, r.draft.amount, r.draft.note] : r
  }
  assert.deepEqual(at("1/2 kilo pork 180"), [null, 18000, "1/2 kilo pork"])
  assert.deepEqual(at("rice 15 1/2"), [null, 1500, "rice 1/2"])
  assert.deepEqual(at("7/11 85"), [null, 8500, "7/11"])
  assert.deepEqual(at("711 85"), [null, 8500, "711"])
  assert.equal(draft("7/11 85").category, "food")
})

test("a number that can't be read never leaves a smaller one behind", () => {
  assert.match(hint("coffee -120 dec 3"), /refund/)
  assert.match(hint("coffee 1,25 2"), /1,250/)
  assert.deepEqual([draft("candy 0.01 split 2").amount, draft("candy 0.01 split 2").people], [1, undefined])
  assert.equal(draft("+639171234567 load 50").category, "bills")
  const start = performance.now()
  readLine(`1${".".repeat(50_000)}x 120`, { today })
  assert.ok(performance.now() - start < 100, "a long run of dots is quick to give up on")
})

test("leftovers don't stay in the note", () => {
  assert.equal(draft("coffee - 120").note, "coffee")
  assert.equal(draft("₱ 250 lunch").note, "lunch")
  assert.equal(draft("lunch 250 pesos").note, "lunch")
  assert.deepEqual([draft("dinner 1200 split 3 ways").note, mine(entry(draft("dinner 1200 split 3 ways")))], ["dinner", 40000])
})

test("pay is income wherever it's said, but not somebody else's", () => {
  for (const text of [
    "sahod 15000",
    "christmas bonus 5000",
    "13th month pay 20000",
    "december salary 15000",
    "my salary 15000",
    "received 500 from mama",
    "natanggap 500 kay mama",
    "allowance 2000",
    "salary for december 15000",
  ]) {
    assert.equal(draft(text).category, "income", text)
  }
  for (const text of ["sweldo ni yaya 5000", "driver salary 3000", "allowance ni junjun 500", "allowance for junjun 500"]) assert.equal(draft(text).income, false, text)
})

test("who owes whom, however it's said", () => {
  const says = (text: string, people: People = []) => {
    const d = draft(text, people)
    return [d.income ? "in" : "out", ...(d.people ?? []).map((p) => `${p.name} ${p.amount / 100}`)]
  }
  for (const text of [
    "lent money to ana 500",
    "lent 500 cash to ana",
    "pahiram ng 500 kay ana",
    "pahiram muna kay ana 500",
    "may utang si ana 500",
    "ana may utang 500",
    "nagpahiram ako kay ana 500",
    "pinahiram ko si ana 500",
    "ana owes me 500",
    "ana borrowed 500 from me",
  ]) {
    assert.deepEqual(says(text), ["out", "Ana 500"], text)
  }
  for (const text of [
    "ana lent me 500",
    "ana lent me 500 for rent",
    "pinahiram ako ni ana 500",
    "pinautang ako ni ana 500",
    "i owe ana 500",
    "nanghiram ako kay ana 500",
    "may utang ako kay ana 500",
  ]) {
    assert.deepEqual(says(text), ["in", "Ana 500"], text)
  }
  assert.deepEqual(says("ana and ben borrowed 500"), ["out", "Ana 250", "Ben 250"])
  assert.deepEqual(says("lent 100.01 to ana, ben and carlo"), ["out", "Ana 33.34", "Ben 33.34", "Carlo 33.33"])
  assert.deepEqual(says("ana and ben borrowed 0.01"), ["out", "Ana 0.01"], "nobody owes nothing")
  assert.deepEqual(says("may borrowed 500"), ["out", "May 500"], "May is also a name")

  const owed: People = [{ name: "Ana", balance: -50000 }]
  for (const text of ["bayad utang kay ana 500", "bayad ng utang kay ana 500", "paid my utang to ana 500", "binayaran ko si ana 500"]) assert.deepEqual(says(text, owed), ["out", "Ana 500"], text)
  const owing: People = [{ name: "Ana", balance: 50000 }]
  for (const text of ["binayaran ako ni ana 500", "binayaran na ako ni ana 500", "nagbayad na si ana 500", "received 500 from ana"]) assert.deepEqual(says(text, owing), ["in", "Ana 500"], text)
})

test("a split never counts you, or a joining word, as one of the others", () => {
  const shares = (text: string, people: People = []) => (draft(text, people).people ?? []).map((p) => [p.name, p.amount / 100])
  assert.deepEqual(shares("dinner 1200 split with ana and me"), [["Ana", 600]])
  assert.deepEqual(shares("dinner 1200 split with ana on dec 3"), [["Ana", 600]])
  assert.deepEqual(shares("dinner 1200 split with ana marie", [{ name: "Ana Marie", balance: 0 }]), [["Ana Marie", 600]])
  const both = draft("dinner 1200, ana owes 400, ben owes 400")
  assert.deepEqual([both.note, mine(entry(both))], ["dinner", 40000])
})

test("a balance is never spending, whatever else is on the line", () => {
  for (const text of ["balance 12000 pesos", "cash balance 12000 php", "balance na lang 12000", "cash on hand 12000", "total balance 12000"]) {
    assert.deepEqual(read(text), { kind: "balance", of: "cash", amount: 1200000 }, text)
  }
  assert.deepEqual(read("balance 0"), { kind: "balance", of: "cash", amount: 0 })
  assert.match(hint("gcash balance 500"), /one balance/)
})

test("a pasted list keeps its days and leaves out its totals", () => {
  const { readings, skipped } = readLines("Dec 23\ncoffee - 120\nlunch: 150\nTotal: 270\n\nDec 24:\n1. grocery 1,250.50\n2) 50 load\nyesterday jeep 15", { today })
  assert.deepEqual(
    readings.map((r) => [r.date, r.draft.note, r.draft.amount]),
    [
      ["2026-12-23", "coffee", 12000],
      ["2026-12-23", "lunch", 15000],
      ["2026-12-24", "grocery", 125050],
      ["2026-12-24", "load", 5000],
      ["2026-12-24", "jeep", 1500],
    ]
  )
  assert.equal(skipped, 1)
})

test("a pasted line with several prices is several entries", () => {
  const { readings, skipped } = readLines("lunch 150, coffee 90, total 240\njeep 13 tricycle 20\nload 50\nshopee 599, voucher 50\nDec 23\nlunch 120, sukli 30\ncoffee 90, grab 180 dec 22", { today })
  assert.deepEqual(
    readings.map((r) => [r.date, r.draft.note, r.draft.amount / 100]),
    [
      [null, "lunch", 150],
      [null, "coffee", 90],
      [null, "jeep", 13],
      [null, "tricycle", 20],
      [null, "load", 50],
      [null, "shopee voucher 50", 599],
      ["2026-12-23", "lunch sukli 30", 120],
      ["2026-12-22", "coffee", 90],
      ["2026-12-22", "grab", 180],
    ]
  )
  assert.equal(skipped, 0)
})

test("a heading that's a period says when the lines under it were", () => {
  const dates = (heading: string) => readLines(`${heading}\nrent 8000\ncoffee 120 dec 3`, { today }).readings.map((r) => r.date)
  for (const [heading, date] of [
    ["Dec 20-22", "2026-12-20"],
    ["Dec 20 to 22:", "2026-12-20"],
    ["November", "2026-11-30"],
    ["Nov 2026", "2026-11-30"],
    ["December", today],
    ["This week", today],
    ["last month -", "2026-11-30"],
    ["Last week:", "2026-12-20"],
    ["Dec 16 Wed", "2026-12-16"],
    ["Dec 14 (Mon)", "2026-12-14"],
    ["Tuesday, December 15", "2026-12-15"],
    ["Monday", "2026-12-21"],
  ])
    assert.deepEqual(dates(heading), [date, "2026-12-03"], heading)
  // What's under a month still to come hasn't been spent.
  assert.deepEqual(dates("January"), ["2026-12-03"])
})

test("a price beside @ is for a kilo, or a liter of fuel", () => {
  const reads = (line: string) => {
    const r = readLine(line, { today })
    return r.kind === "entry" && r.draft.amount / 100
  }
  for (const [line, amount] of [
    ["chicken 2kg @ 180", 360],
    ["chicken 1.5 kg @ 180", 270],
    ["pork 1/2 kilo @ 340", 170],
    ["diesel 40.5L @ 58.20", 2357.1],
    ["coke 1.5L @ 75", 75],
    ["2 coke 1.5L @ 75", 150],
    ["2 rice 5kg @ 260", 520],
    ["rice 25 kg @ 1250", 1250],
    ["rice 5kg 260", 260],
    ["gas 500 @ 62 8L", 500],
  ] as const) assert.equal(reads(line), amount, line) // prettier-ignore
})

test("a pasted list can end in its total, however that's written", () => {
  const pasted = (text: string) => {
    const { readings, skipped } = readLines(text, { today })
    return [readings.map((r) => [r.date, r.draft.note, r.draft.amount / 100]), skipped]
  }
  assert.deepEqual(pasted("load 50\nyosi 20\n70 total"), [
    [
      [null, "load", 50],
      [null, "yosi", 20],
    ],
    1,
  ])
  assert.deepEqual(pasted("milk 95, bread 60 = 155\nDec 23: lunch 120, coffee 90\n2 siomai 30 each coke 25"), [
    [
      [null, "milk", 95],
      [null, "bread", 60],
      ["2026-12-23", "lunch", 120],
      ["2026-12-23", "coffee", 90],
      [null, "2 siomai", 60],
      [null, "coke", 25],
    ],
    0,
  ])
})

test("two prices on one line are two entries, and one thing with a number isn't", () => {
  const several = (text: string) => readMany(text, { today })?.map((r) => [r.draft.note, r.draft.amount / 100, r.date])
  assert.deepEqual(several("lunch 150, coffee 90"), [
    ["lunch", 150, null],
    ["coffee", 90, null],
  ])
  assert.deepEqual(several("yesterday lunch 1,250.50 and 2 coffees 240, jeep 15"), [
    ["lunch", 1250.5, "2026-12-24"],
    ["2 coffees", 240, "2026-12-24"],
    ["jeep", 15, "2026-12-24"],
  ])
  assert.deepEqual(several("150 lunch, 90 coffee")?.length, 2)
  assert.deepEqual(several("fish and chips 200, coke 50")?.[0], ["fish and chips", 200, null])
  for (const text of [
    "shoes 1200, size 42",
    "gifts 500, 10 kids",
    "fish and chips 200",
    "coffee 120, dec 3",
    "coffee, 120",
    "dinner 1200, ana owes 400",
    "puregold 2000: food 1500, health 500",
    "lent 500 to ana, ben",
    "coffee 120",
  ]) {
    assert.equal(several(text), undefined, text)
  }
})

test("a distance isn't the price of a race", () => {
  const read = (text: string) => [draft(text).note, draft(text).amount / 100]
  assert.deepEqual(read("fun run 5k 800"), ["fun run 5k", 800])
  assert.deepEqual(read("800 marathon 21k"), ["marathon 21k", 800])
  assert.deepEqual(read("fun run 1k"), ["fun run", 1000], "with no other price it is the price")
  assert.deepEqual(read("rent 5k"), ["rent", 5000])
  assert.deepEqual(read("laptop 25k 500 shipping"), ["laptop 500 shipping", 25000])
})
