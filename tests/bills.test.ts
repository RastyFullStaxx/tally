// Which spending is a bill, when it's due next, and what's still to pay this month.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { alreadyDue, billsOf, comingBills, dueThisMonth, dueTotal, keptFor, likelyBills, mayHavePaid, maybeBills, type Bill } from "../src/lib/bills.ts"
import { dueIn } from "../src/lib/bills-ahead.ts"
import { shiftDay } from "../src/lib/dates.ts"
import { forecastMonth } from "../src/lib/forecast.ts"
import { merge } from "../src/lib/merge.ts"
import type { Cadence, CategoryId, Data, Entry, ExpenseId, PlannedBill, SavingGoal } from "../src/lib/model.ts"
import { unusual } from "../src/lib/needs.ts"
import { withoutBill } from "../src/lib/without-bill.ts"

let seq = 0
const entry = (date: string, pesos: number, note: string, category: CategoryId = "bills", extra: Partial<Entry> = {}): Entry => ({
  id: `e${++seq}`,
  date,
  amount: Math.round(pesos * 100),
  income: false,
  note,
  category,
  createdAt: seq,
  ...extra,
})
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, ...extra })
const on = (dates: string[], pesos: number, note: string, category?: CategoryId) => dates.map((d) => entry(d, pesos, note, category))
const every = (from: string, days: number, count: number) => Array.from({ length: count }, (_, i) => shiftDay(from, i * days))
const plan = (name: string, pesos: number, from: string, cadence: Cadence = "month", category: ExpenseId = "bills"): PlannedBill => ({
  id: `p${++seq}`,
  name,
  amount: pesos * 100,
  category,
  every: cadence,
  from,
  at: 1,
})
const one = (data: Data, today: string): Bill => {
  const bills = billsOf(data, today)
  assert.equal(bills.length, 1, `one bill, not ${bills.map((b) => b.name).join(", ") || "none"}`)
  return bills[0]
}

const TODAY = "2026-12-10"

test("one payment made early or late doesn't make a bill forgotten", () => {
  const rent = (...last: string[]) => book(on(["2026-08-05", "2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05", ...last], 6500, "rent"))
  assert.equal(one(rent("2026-12-29"), "2026-12-30").due, "2027-02-05", "paid before the holidays, for January")
  assert.equal(one(rent("2027-01-10"), "2027-01-10").due, "2027-02-05", "logged when Tally asked")
  assert.equal(one(rent("2027-01-20"), "2027-01-20").due, "2027-02-05")
  // On another day for good, the last three say which.
  const moved = book([...on(["2026-07-05", "2026-08-05", "2026-09-05"], 6500, "rent"), ...on(["2026-10-20", "2026-11-20", "2026-12-20"], 6500, "rent")])
  assert.equal(one(moved, "2026-12-26").due, "2027-01-20")
  // Dates that keep no pattern at all are asked about, and the money stays counted.
  const wild = book(on(["2026-07-02", "2026-08-19", "2026-09-05", "2026-10-25", "2026-11-08", "2026-12-14"], 6500, "rent"))
  assert.deepEqual([billsOf(wild, "2026-12-26").length, maybeBills(wild, "2026-12-26").map((b) => b.key)], [0, ["rent"]])
})

test("two parts of a bill a few days apart are one payment", () => {
  const months = ["2026-08-05", "2026-09-05", "2026-10-05", "2026-11-05"]
  const found = book([...on(months, 6500, "rent"), entry("2026-12-03", 3000, "rent"), entry("2026-12-07", 3500, "rent")])
  assert.deepEqual([one(found, TODAY).amount, one(found, TODAY).due, one(found, TODAY).last], [650000, "2027-01-05", "2026-12-07"])
  const added = book([entry("2026-12-03", 3000, "rent"), entry("2026-12-07", 3500, "rent")], { planned: [plan("Rent", 6500, "2026-12-05")] })
  assert.equal(one(added, TODAY).due, "2027-01-05")
})

test("a late payment settles the bill you added, and an extra one in between isn't the next", () => {
  const phone = (...paid: string[]) => book(on(paid, 1200, "phone plan"), { planned: [plan("Phone plan", 1200, "2026-10-27")] })
  assert.equal(one(phone("2026-10-27"), TODAY).due, "2026-11-27", "13 days late")
  assert.equal(one(phone("2026-10-27", "2026-12-10"), TODAY).due, "2026-12-27", "and now it's paid")
  const globe = book(on(["2026-12-09", "2026-12-22"], 300, "globe load"), { planned: [plan("Globe", 300, "2026-12-09")] })
  assert.equal(one(globe, "2026-12-26").due, "2027-01-09", "a second load in one month")
})

test("a bill you stop is gone, also the one Tally finds in its payments, and back whole", () => {
  const paid = on(["2026-09-12", "2026-10-12", "2026-11-12"], 199, "spotify")
  const cases: [string, Data][] = [
    ["added and logged", book(paid, { planned: [plan("Spotify", 199, "2026-09-12")] })],
    ["found, then given another price", book(paid, { planned: [{ ...plan("Spotify", 229, "2026-12-12"), item: "spotify" }] })],
    ["found", book(paid)],
  ]
  for (const [name, data] of cases) {
    const { data: gone, back } = withoutBill(data, one(data, TODAY), TODAY, 100)
    assert.deepEqual([billsOf(gone, TODAY).length, maybeBills(gone, TODAY).length, billsOf(merge(gone, data), TODAY).length], [0, 0, 0], name)
    assert.equal(one(merge(back(gone, 200), gone), TODAY).amount, one(data, TODAY).amount, name)
  }
})

test("three payments a month apart make a bill, with its next date", () => {
  const rent = one(book(on(["2026-10-05", "2026-11-05", "2026-12-05"], 8000, "rent")), TODAY)
  assert.deepEqual(rent, {
    key: "rent",
    name: "Rent",
    amount: 800000,
    category: "bills",
    base: "bills",
    every: "month",
    last: "2026-12-05",
    due: "2027-01-05",
    late: false,
    paid: true,
    source: "found",
    sure: true,
    fixed: true,
    change: null,
    times: null,
    left: null,
  })
})

test("the 30th and the 2nd are neighbours", () => {
  const bill = one(book(on(["2026-08-30", "2026-10-02", "2026-10-30", "2026-12-01"], 500, "condo dues")), TODAY)
  assert.equal(bill.every, "month")
  assert.ok(bill.due >= "2026-12-30" && bill.due <= "2027-01-02", bill.due)
})

test("a bill on the 31st takes the last day of shorter months, and goes back to the 31st", () => {
  const paid = ["2025-10-31", "2025-11-30", "2025-12-31", "2026-01-31"]
  assert.equal(one(book(on(paid, 900, "internet")), "2026-02-10").due, "2026-02-28")
  assert.equal(one(book(on([...paid, "2026-02-28"], 900, "internet")), "2026-03-05").due, "2026-03-31")
})

test("each cadence finds its next date", () => {
  const cases: [Cadence, string[], string][] = [
    ["week", every("2026-11-07", 7, 5), "2026-12-12"],
    ["fortnight", every("2026-10-23", 14, 4), "2026-12-18"],
    ["halfmonth", ["2026-09-30", "2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30"], "2026-12-15"],
    ["quarter", ["2026-06-05", "2026-09-05", "2026-12-05"], "2027-03-05"],
    ["year", ["2024-12-08", "2025-12-08"], "2026-12-08"],
  ]
  for (const [cadence, dates, due] of cases) {
    const bill = one(book(on(dates, 500, "insurance")), TODAY)
    assert.deepEqual([bill.every, bill.due], [cadence, due])
  }
})

test("a habit is never a bill, however regular, and isn't asked about", () => {
  const habits = [
    ...on(every("2026-09-18", 7, 12), 150, "lunch", "food"),
    ...on(every("2026-09-19", 7, 12), 3500, "puregold", "groceries"),
    ...on(every("2026-10-01", 1, 70), 120, "coffee", "food"),
    ...on(every("2026-10-01", 2, 35), 15, "jeep", "transport"),
    ...on(["2026-09-15", "2026-09-30", "2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30"], 900, "palengke", "groceries"),
  ]
  assert.deepEqual(billsOf(book(habits), TODAY), [])
  assert.deepEqual(maybeBills(book(habits), TODAY), [])
  const said = book(habits, { bills: { puregold: "bill" } })
  assert.deepEqual([one(said, TODAY).every, one(said, TODAY).due], ["week", "2026-12-12"], "unless you say so")
})

test("a shop that sells everything is never a bill", () => {
  const data = book(on(["2026-10-05", "2026-11-05", "2026-12-05"], 500, "shopee", "bills"), { bills: { shopee: "bill" } })
  assert.deepEqual([billsOf(data, TODAY), maybeBills(data, TODAY)], [[], []])
})

test("electricity moves with use, anything else needs a steady price or one more payment", () => {
  const amounts = [2300, 2700, 2100]
  const monthly = (note: string, category: ExpenseId, days = ["2026-10-12", "2026-11-12", "2026-12-08"]) => book(days.map((d, i) => entry(d, amounts[i % 3], note, category)))
  const power = one(monthly("meralco", "bills"), TODAY)
  assert.deepEqual([power.amount, power.fixed], [230000, false])
  assert.deepEqual(billsOf(monthly("laundry", "other"), TODAY), [])
  assert.equal(one(monthly("laundry", "other", ["2026-09-12", "2026-10-12", "2026-11-12", "2026-12-08"]), TODAY).fixed, false)
})

test("a month nobody wrote down doesn't break a bill, but scattered payments don't make one", () => {
  assert.equal(one(book(on(["2026-07-05", "2026-08-05", "2026-10-05", "2026-11-05", "2026-12-05"], 8000, "rent")), TODAY).due, "2027-01-05")
  assert.deepEqual(billsOf(book(on(["2026-07-05", "2026-09-05", "2026-12-05"], 8000, "rent")), TODAY), [])
})

test("two matching payments, or one to a known biller, are asked about and never assumed", () => {
  const data = book([
    ...on(["2026-11-05", "2026-12-05"], 1500, "gym", "health"),
    ...on(["2026-12-02"], 549, "netflix", "leisure"),
    ...on(["2026-12-03"], 1200, "raincoat", "shopping"),
    ...on(["2026-11-04", "2026-12-04"], 245, "jollibee", "food"),
  ])
  assert.deepEqual(billsOf(data, TODAY), [])
  const asked = maybeBills(data, TODAY)
  assert.deepEqual(
    asked.map((b) => [b.key, b.every, b.due, b.sure]),
    [
      ["netflix", "month", "2027-01-02", false],
      ["gym", "month", "2027-01-05", false],
    ]
  )
  const answered = { ...data, bills: { netflix: "bill", gym: "not" } as const }
  assert.deepEqual([billsOf(answered, TODAY).map((b) => b.key), maybeBills(answered, TODAY)], [["netflix"], []])
})

test("a weekly class or a price seen two Decembers running is a question, a rented van isn't", () => {
  const data = book([...on(every("2026-11-07", 7, 5), 300, "yoga", "leisure"), ...on(["2025-12-03", "2026-12-05"], 1200, "raincoat", "shopping"), ...on(["2026-12-06"], 3500, "rent van", "transport")])
  assert.deepEqual(billsOf(data, TODAY), [])
  assert.deepEqual(
    maybeBills(data, TODAY).map((b) => [b.key, b.every]),
    [
      ["yoga", "week"],
      ["raincoat", "year"],
    ]
  )
})

test("twice a month from the last day means the 15th next", () => {
  const data = book([entry("2026-10-31", 1000, "loan")], { planned: [plan("Loan", 1000, "2026-10-31", "halfmonth")] })
  assert.equal(one(data, "2026-11-10").due, "2026-11-15")
})

test("at most three questions, the strongest first", () => {
  const data = book([...["netflix", "spotify", "pldt", "rent"].flatMap((n) => on(["2026-12-01"], 500, n)), ...on(["2026-11-03", "2026-12-03"], 500, "maynilad")])
  const asked = maybeBills(data, TODAY)
  assert.equal(asked.length, 3)
  assert.equal(asked[0].key, "maynilad")
})

test("a bill you turned down stays out, and an item can have any name", () => {
  const paid = ["2026-10-05", "2026-11-05", "2026-12-05"]
  assert.deepEqual(billsOf(book(on(paid, 8000, "rent"), { bills: { rent: "not" } }), TODAY), [])
  assert.equal(one(book(on(paid, 300, "constructor"), { bills: { rent: "not" } }), TODAY).key, "constructor")
})

test("a bill you confirmed counts even when its payments keep no rhythm", () => {
  const data = book(on(["2026-09-01", "2026-10-20", "2026-11-28"], 700, "tutor", "other"), { bills: { tutor: "bill" } })
  const bill = one(data, TODAY)
  assert.deepEqual([bill.every, bill.due, bill.sure], ["month", "2026-12-28", true])
})

test("late the day after it's due, gone half a period later", () => {
  const data = book(on(["2026-08-05", "2026-09-05", "2026-10-05"], 8000, "rent"))
  const at = (today: string) => billsOf(data, today).map((b) => [b.due, b.late, b.paid])
  assert.deepEqual(at("2026-11-01"), [["2026-11-05", false, false]], "coming up isn't paid")
  assert.deepEqual(at("2026-11-05"), [["2026-11-05", false, false]])
  assert.deepEqual(at("2026-11-06"), [["2026-11-05", true, false]])
  assert.deepEqual(at("2026-12-10"), [], "it stopped")
})

test("a new price shows from its first payment, and never for electricity", () => {
  const paid = (pesos: number[], note = "spotify") => book(pesos.map((p, i) => entry(`2026-${String(13 - pesos.length + i).padStart(2, "0")}-08`, p, note)))
  assert.deepEqual(one(paid([149, 149, 149, 169, 169]), TODAY).change, { from: 14900, to: 16900 })
  assert.deepEqual(one(paid([149, 149, 149, 169]), TODAY).change, { from: 14900, to: 16900 })
  assert.equal(one(paid([149, 149, 149, 169]), TODAY).amount, 16900, "the next one is set aside at the new price")
  assert.equal(one(paid([149, 149, 169, 169, 169]), TODAY).change, null, "by the third payment it's simply the price")
  assert.equal(one(paid([1129, 1202, 1202], "meralco"), TODAY).change, null, "one payment before it isn't a price")
  assert.equal(one(paid([149, 149, 154, 154]), TODAY).change, null, "under ten pesos")
  assert.equal(one(paid([8000, 8000, 8100, 8100], "rent"), TODAY).change, null, "under 2%")
  assert.equal(one(paid([2300, 2900, 2500, 2100, 2100], "meralco"), TODAY).change, null)
  assert.equal(one(paid([149, 149, 149, 169, 169]), TODAY).amount, 16900)
})

test("two halves on one day are one payment, a refund isn't one, and your share is what counts", () => {
  const data = book([
    ...on(["2026-10-05", "2026-10-05", "2026-11-05", "2026-11-05", "2026-12-05", "2026-12-05"], 4000, "rent"),
    entry("2026-11-20", 4000, "rent", "bills", { income: true }),
    ...["2026-10-08", "2026-11-08", "2026-12-08"].map((d) => entry(d, 550, "netflix", "bills", { people: [{ name: "Ana", amount: 27500 }] })),
  ])
  assert.deepEqual(
    billsOf(data, TODAY).map((b) => [b.key, b.amount]),
    [
      ["rent", 800000],
      ["netflix", 27500],
    ]
  )
})

test("an entry dated later this month counts as paid, one far ahead changes nothing", () => {
  const rent = on(["2026-09-20", "2026-10-20", "2026-11-20"], 8000, "rent")
  assert.equal(one(book(rent), TODAY).due, "2026-12-20")
  assert.equal(one(book([...rent, entry("2026-12-20", 8000, "rent")]), TODAY).due, "2027-01-20")
  assert.equal(one(book([...rent, entry("2062-12-20", 8000, "rent")]), TODAY).due, "2026-12-20")
})

test("a bill you added is paid by an entry near its date that starts with its name", () => {
  const planned = [plan("Rent", 8000, "2026-11-05")]
  const at = (entries: Entry[], today = TODAY) => {
    const b = one(book(entries, { planned }), today)
    return [b.due, b.late, b.paid, b.last]
  }
  assert.deepEqual(at([]), ["2026-12-05", true, false, null])
  assert.deepEqual(at([entry("2026-12-03", 8000, "rent december")]), ["2027-01-05", false, true, "2026-12-03"])
  assert.deepEqual(at([entry("2026-12-03", 300, "rental bike", "leisure")]), ["2026-12-05", true, false, null], "another word")
  assert.deepEqual(at([entry("2026-11-05", 8000, "rent")]), ["2026-12-05", true, false, "2026-11-05"], "last month's")
  assert.deepEqual(at([entry("2026-11-05", 8000, "rent"), entry("2026-12-05", 8000, "rent"), entry("2026-12-29", 8000, "rent")], "2026-12-30"), ["2027-02-05", false, true, "2026-12-29"], "paid early")
})

test("a bill is paid by all that was paid for it: with savings, and with the shares of others in it", () => {
  const insurance = { planned: [plan("Car insurance", 12000, "2026-12-08", "year")] }
  const rent = { planned: [plan("Rent", 15000, "2026-12-05")] }
  const thirds = { people: ["Ana", "Ben"].map((name) => ({ name, amount: 500000 })) }
  const half = (pesos: number) => ({ people: [{ name: "Ben", amount: pesos * 50 }] })
  const months = (pesos: number, note: string, extra: Partial<Entry>) => ["10", "11", "12"].map((m) => entry(`2026-${m}-05`, pesos, note, "bills", extra))
  const cases: [string, Entry[], Partial<Data>, Partial<Bill>][] = [
    ["all of it from savings", [entry("2026-12-08", 12000, "car insurance", "bills", { goal: "car" })], insurance, { paid: true, due: "2027-12-08" }],
    ["most of it", [entry("2026-12-08", 12000, "car insurance", "bills", { goal: "car", covered: 1000000 })], insurance, { paid: true, due: "2027-12-08" }],
    [
      "one Tally found, once",
      [...on(["2026-09-08", "2026-10-08", "2026-11-08"], 1699, "converge"), entry("2026-12-08", 1699, "converge", "bills", { goal: "" })],
      {},
      { paid: true, due: "2027-01-08" },
    ],
    ["split in three, still one bill", ["10", "11", "12"].map((m) => entry(`2026-${m}-05`, 15000, "rent", "bills", thirds)), rent, { paid: true, amount: 1500000 }],
    ["found, split in three", ["10", "11", "12"].map((m) => entry(`2026-${m}-05`, 15000, "rent", "bills", thirds)), {}, { paid: true, amount: 500000, whole: 1500000 }],
    ["added at your share of it", months(12000, "rent", half(12000)), { planned: [plan("Rent", 6000, "2026-12-05")] }, { paid: true, amount: 600000, whole: 1200000 }],
    ["added whole", months(12000, "rent", half(12000)), { planned: [plan("Rent", 12000, "2026-12-05")] }, { paid: true, amount: 1200000, whole: undefined }],
    ["paid in two parts on one day", [...months(6000, "rent", half(6000)), ...months(6000, "rent", half(6000))], {}, { amount: 600000, whole: 1200000 }],
    ["on a receipt with something else", months(12000, "rent", { ...half(12000), parts: [{ category: "other", amount: 100000 }] }), {}, { amount: 600000, whole: 1200000 }],
    // With other words in the note the amount has to be close, to the whole of it or to your share.
    ["in your words, added at your share", months(12000, "renta kay aling nena", half(12000)), { planned: [plan("Rent", 6000, "2026-12-05")] }, { paid: true, whole: 1200000 }],
    ["in your words, added whole", months(12000, "renta kay aling nena", half(12000)), { planned: [plan("Rent", 12000, "2026-12-05")] }, { paid: true, whole: undefined }],
    ["never split", on(["2026-10-05", "2026-11-05", "2026-12-05"], 8000, "rent"), {}, { amount: 800000, whole: undefined }],
  ]
  for (const [what, entries, extra, want] of cases) {
    const bill = one(book(entries, extra), TODAY)
    for (const [key, value] of Object.entries(want)) assert.equal(bill[key as keyof Bill], value, `${what}: ${key}`)
  }
  // What savings didn't cover is the bill as well, and no reason to expect ₱400 a day.
  const partly = book([...on(every("2026-11-01", 1, 40), 200, "lunch", "food"), ...cases[1][1]], insurance)
  assert.equal(forecastMonth(partly, TODAY, billsOf(partly, TODAY)).rate, 20000)
  const other = entry("2026-12-08", 12000, "axa 0917", "bills", { goal: "" })
  assert.equal(mayHavePaid(book([other], insurance), other, TODAY)?.plan.name, "Car insurance", "and it's asked about under another name")
})

test("what a bill's own goal holds is taken from neither the budget nor the cash", () => {
  const today = "2026-12-16"
  const goal = (name: string, extra: Partial<SavingGoal> = {}): SavingGoal => ({ id: "g", name, amount: 1500000, at: 1, ...extra })
  const put = (pesos: number) => (pesos ? [entry("2026-12-05", pesos, "", "savings", { goal: "g" })] : [])
  const paid = (note: string, from: (string | undefined)[]) =>
    ["2026-03-20", "2026-06-20", "2026-09-20"].flatMap((d, i) => [
      ...(from[i] ? [entry(shiftDay(d, -9), 15000, "", "savings", { goal: from[i] })] : []),
      entry(d, 15000, note, "bills", from[i] ? { goal: from[i] } : {}),
    ])
  const always = ["g", "g", "g"]
  const half = { people: [{ name: "Ben", amount: 750000 }] }
  const planned = (name: string) => ({ planned: [plan(name, 15000, "2026-12-20", "year")] })
  const cases: [string, Entry[], Partial<Data>, yours: number, hand: number][] = [
    ["found, and all of it there", [...paid("tuition", always), ...put(15000)], { goals: [goal("Tuition")] }, 0, 0],
    ["half of it", [...paid("tuition", always), ...put(7500)], { goals: [goal("Tuition")] }, 7500, 7500],
    ["nothing left in it", paid("tuition", always), { goals: [goal("Tuition")] }, 15000, 15000],
    ["more than it takes", [...paid("tuition", always), ...put(40000)], { goals: [goal("Tuition")] }, 0, 0],
    ["from a goal with another name", [...paid("tuition", [undefined, "g", "g"]), ...put(15000)], { goals: [goal("For school")] }, 0, 0],
    ["out of an emergency fund once", [...paid("tuition", [undefined, undefined, "g"]), ...put(15000)], { goals: [goal("Emergency fund")] }, 15000, 15000],
    ["added, and all of it there", put(15000), { ...planned("Car insurance"), goals: [goal("Car insurance")] }, 0, 0],
    ["added, half of it", put(7500), { ...planned("Car insurance"), goals: [goal("Car insurance")] }, 7500, 7500],
    ["added, nothing yet", [], { ...planned("Car insurance"), goals: [goal("Car insurance")] }, 15000, 15000],
    ["by what kind of bill it is", put(15000), { ...planned("Car insurance"), goals: [goal("Insurance")] }, 0, 0],
    ["a car isn't its insurance", put(15000), { ...planned("Car insurance"), goals: [goal("Car")] }, 15000, 15000],
    ["a goal that's finished", put(15000), { ...planned("Car insurance"), goals: [goal("Car insurance", { done: "2026-12-10" })] }, 15000, 15000],
    ["more than there is in all", [...put(15000), entry("2026-12-06", 9000, "", "savings", { income: true })], { ...planned("Car insurance"), goals: [goal("Car insurance")] }, 9000, 9000],
    // Savings pay for Ben's half first, the way a paid one is counted.
    ["split, and a third of it there", [...["2026-10-20", "2026-11-20"].map((d) => entry(d, 15000, "rent", "bills", half)), ...put(5000)], { goals: [goal("Rent")] }, 7500, 10000],
    ["split, and most of it there", [...["2026-10-20", "2026-11-20"].map((d) => entry(d, 15000, "rent", "bills", half)), ...put(12000)], { goals: [goal("Rent")] }, 3000, 3000],
  ]
  for (const [what, entries, extra, yours, hand] of cases) {
    const data = book([...on(every("2026-10-01", 1, 77), 300, "lunch", "food"), ...entries], extra)
    const due = dueThisMonth(comingBills(data, today), today)
    assert.deepEqual([due.map((d) => d.amount / 100), due.map((d) => d.hand / 100)], [[yours], [hand]], what)
    assert.equal(forecastMonth(data, today, billsOf(data, today)).due, yours * 100, `${what}: the forecast`)
  }
  // Each peso pays once: this month's, then what's left of it for the next.
  const dues = book([...on(["2026-10-20", "2026-11-20"], 2000, "condo dues"), entry("2026-12-05", 3000, "", "savings", { goal: "g" })], { goals: [goal("Dues")] })
  const coming = comingBills(dues, today)
  assert.deepEqual([dueTotal(coming, today), dueIn(coming, "2027-01")[0].amount, dueIn(coming, "2027-02")[0].amount], [0, 100000, 200000])
})

test("a goal that's kept back from the budget doesn't take its bill off it a second time", () => {
  const goal: SavingGoal = { id: "g", name: "Car insurance", amount: 1200000, by: "2027-01-31", from: "2026-10-01", first: true, again: "year", at: 1 }
  const says = (due: string, extra: Partial<SavingGoal>, today = "2026-12-16") => {
    const data = book([entry("2026-10-05", 8000, "", "savings", { goal: "g" })], { planned: [plan("Car insurance", 12000, due, "year")], goals: [{ ...goal, ...extra }] })
    return dueIn(comingBills(data, today), due.slice(0, 7)).map((d) => [d.amount / 100, d.hand / 100])[0]
  }
  assert.deepEqual(says("2027-01-31", {}), [0, 4000], "₱4,000 is kept back in the months up to it, and still leaves your hand")
  assert.deepEqual(says("2027-01-31", { first: undefined }), [4000, 4000])
  assert.deepEqual(says("2026-12-28", {}), [4000, 4000], "the bill comes before the plan is done")
  assert.deepEqual(says("2026-12-20", { by: "2026-11-30", again: undefined }), [4000, 4000], "a date that has passed keeps nothing back")
})

test("one insurance payment is a question, and rent is kept for from the first one", () => {
  const seen = (note: string, dates = ["2026-11-20"]) => book(on(dates, 12000, note))
  for (const [note, want] of Object.entries({ "axa insurance": 0, maxicare: 0, rent: 1200000, meralco: 1200000, internet: 1200000 })) {
    assert.equal(dueTotal(likelyBills(seen(note), TODAY), TODAY), want, note)
    assert.equal(maybeBills(seen(note), TODAY).length, 1, `${note} is asked about`)
  }
  assert.equal(dueTotal(likelyBills(seen("axa insurance", ["2026-10-20", "2026-11-20"]), TODAY), TODAY), 1200000, "a second one a month later says it's monthly")
  assert.equal(one({ ...seen("axa insurance"), bills: { axa: "bill" } }, TODAY).every, "year")
})

test("a payment typed the way people talk settles the bill", () => {
  const paid = (name: string, pesos: number, note: string, amount = pesos) =>
    one(book([entry("2026-12-05", amount, note)], { planned: [plan(name, pesos, "2026-12-05")], bills: { [note]: "not" } }), TODAY).paid
  const ways: Record<string, string[]> = {
    Rent: ["bayad renta", "bayad rent", "paid rent", "renta", "upa", "december rent", "monthly rent", "bayad sa rent", "rent payment", "renta kay aling nena", "bayad ng upa"],
    "Cellphone hulugan": ["hulugan cellphone", "hulugan ng cellphone", "bayad cellphone hulugan"],
    Kuryente: ["bayad kuryente", "bayad sa kuryente", "electricity", "electric bill", "meralco", "bayad meralco"],
    "Water bill": ["tubig", "bayad tubig", "water"],
    "Credit card": ["cc payment", "bayad cc"],
  }
  for (const [name, notes] of Object.entries(ways)) for (const note of notes) assert.ok(paid(name, 6500, note), `${note} pays ${name}`)
  for (const note of ["van rent", "bayad", "december", "load", "rental van"]) assert.ok(!paid("Rent", 6500, note, 4000), note)
  assert.ok(!paid("Rent", 6500, "car rent baguio", 4000), "another thing called rent, for another amount")
  assert.ok(!paid("Phone", 1000, "phone case", 300))
})

test("another thing that shares a word leaves the bill due", () => {
  const paid = (name: string, pesos: number, note: string, amount: number, category: ExpenseId) =>
    billsOf(book([entry("2026-12-08", amount, note, category)], { planned: [plan(name, pesos, "2026-12-15")], bills: { [note]: "not" } }), TODAY)[0].paid
  const others: [string, number, string, number, ExpenseId][] = [
    ["Electric bill", 1000, "electric fan", 900, "shopping"],
    ["Gas", 1000, "gasolina", 500, "transport"],
    ["Phone bill", 500, "phone", 400, "shopping"],
    ["Water bill", 300, "water", 150, "food"],
  ]
  for (const args of others) assert.ok(!paid(...args), `${args[2]} doesn't pay ${args[0]}`)
  assert.ok(paid("Water bill", 300, "water", 150, "bills"), "filed under Bills it does")
  assert.ok(paid("Kuryente", 2000, "meralco", 2900, "bills"))
  assert.ok(paid("Gym", 1500, "bayad gym", 1500, "health"), "its own name is enough, whatever the category")
  assert.ok(paid("Gym", 1500, "bayad gym kay coach", 1500, "health"))
})

test("a found bill you rename stays one bill, and its old name still pays it", () => {
  const meralco = on(["2026-09-08", "2026-10-08", "2026-11-08", "2026-12-08"], 1700, "meralco")
  const renamed: Partial<Data> = { planned: [{ ...plan("Ilaw sa bahay", 1700, "2026-12-08"), item: "meralco" }] }
  const b = one(book(meralco, renamed), TODAY)
  assert.deepEqual([b.name, b.paid, b.due, dueTotal([b], TODAY)], ["Ilaw sa bahay", true, "2027-01-08", 0])
  const before = one(book(meralco.slice(0, 3), renamed), "2026-12-01")
  assert.equal(dueTotal([before], "2026-12-01"), 170000, "set aside once")
})

test("something kept for one day is due once, and paid once", () => {
  const data = book(on(["2026-12-08", "2026-12-09"], 180, "grab home", "transport"))
  const kept = keptFor(data, { note: "grab", amount: 20000, category: "transport" }, "2026-12-11", "k", 1e6)
  assert.deepEqual([kept.name, kept.times, kept.from, kept.category], ["grab", 1, "2026-12-11", "transport"])
  const at = (entries: Entry[], today: string) => {
    const b = billsOf({ ...data, entries: [...data.entries, ...entries], planned: [kept] }, today).find((x) => x.key === "grab")!
    return [b.left, dueTotal([b], today) / 100]
  }
  assert.deepEqual(at([], TODAY), [1, 200], "yesterday's ride isn't tomorrow's")
  assert.deepEqual(at([entry("2026-12-11", 190, "grab", "transport", { createdAt: 2e6 })], "2026-12-11"), [0, 0])
  assert.deepEqual(at([entry("2026-12-10", 200, "grab", "transport", { createdAt: 2e6 })], TODAY), [0, 0], "early, and after it was written down")
  assert.deepEqual(at([entry("2026-12-20", 200, "grab", "transport", { createdAt: 2e6 })], "2026-12-20"), [0, 0], "late")
  assert.deepEqual(billsOf({ ...data, planned: [kept] }, "2027-01-20"), [], "never logged, it doesn't stay for ever")
})

test("a ride kept for tomorrow doesn't take every other ride out of the forecast", () => {
  const rides = Array.from({ length: 60 }, (_, i) => entry(shiftDay("2026-10-12", i), 200, "grab", "transport"))
  const data = book(rides)
  const kept: Partial<Data> = { planned: [keptFor(data, { note: "grab", amount: 20000, category: "transport" }, "2026-12-11", "k", 1e6)] }
  const rate = (d: Data, today = TODAY) => forecastMonth(d, today, billsOf(d, today)).rate
  assert.equal(rate({ ...data, ...kept }), rate(data))
  const next = [...rides, ...["2026-12-11", "2026-12-12", "2026-12-13"].map((d) => entry(d, 200, "grab", "transport", { createdAt: 2e6 }))]
  assert.ok(rate({ ...data, ...kept, entries: next }, "2026-12-13") > rate({ ...data, entries: next }, "2026-12-13") * 0.9, "only the one it was for")
})

test("a second thing kept under the same name gets a number, and one payment settles one of them", () => {
  const draft = { note: "dentist", amount: 150000, category: "health" as const }
  const first = keptFor(book([]), draft, "2026-12-18", "a", 1)
  const second = keptFor(book([], { planned: [first] }), draft, "2026-12-29", "b", 2)
  assert.equal(second.name, "dentist 2")
  const data = book([entry("2026-12-18", 1500, "dentist", "health", { createdAt: 50 })], { planned: [first, second] })
  assert.deepEqual(
    billsOf(data, "2026-12-19").map((b) => [b.name, b.left]),
    [
      ["dentist", 0],
      ["dentist 2", 1],
    ]
  )
})

test("what's typed for a day ahead isn't added to a bill that already covers it", () => {
  const rent = book([], { planned: [plan("Rent", 6500, "2026-12-05")] })
  assert.equal(alreadyDue(rent, { note: "renta", amount: 650000, category: "bills" }, "2026-12-15", TODAY)?.name, "Rent")
  assert.equal(alreadyDue(rent, { note: "dentist", amount: 150000, category: "health" }, "2026-12-15", TODAY), undefined)
  const kept = book([], { planned: [keptFor(rent, { note: "grab", amount: 20000, category: "transport" }, "2026-12-11", "k", 1)] })
  assert.ok(alreadyDue(kept, { note: "grab", amount: 20000, category: "transport" }, "2026-12-11", TODAY), "the same line twice")
  assert.equal(alreadyDue(kept, { note: "grab", amount: 20000, category: "transport" }, "2026-12-12", TODAY), undefined, "another day")
  // A bill Tally found goes by its place, whatever else the note says.
  const found = book([...on(["2026-08-20", "2026-09-20", "2026-10-20", "2026-11-20"], 2300, "meralco bill"), ...on(["2026-09-18", "2026-10-18", "2026-11-18"], 999, "globe")])
  const due = (note: string, pesos: number) => alreadyDue(found, { note, amount: pesos * 100, category: "bills" }, "2026-12-20", TODAY)?.name
  for (const note of ["meralco", "meralco bill", "bayad meralco"]) assert.equal(due(note, 2300), "Meralco", note)
  assert.deepEqual([due("globe postpaid", 999), due("maynilad", 450)], ["Globe", undefined])
})

test("an entry of a due bill's exact amount under another name asks once, and the answer pays it", () => {
  const paid = entry("2026-12-05", 6500, "kay aling nena")
  const data = book([paid], { planned: [plan("Rent", 6500, "2026-12-05")] })
  const found = mayHavePaid(data, paid, TODAY)
  assert.deepEqual([found?.plan.name, found?.item], ["Rent", "kay aling nena"])
  const answered = { ...data, planned: [{ ...data.planned![0], item: found!.item }] }
  assert.equal(one(answered, TODAY).paid, true)
  assert.equal(mayHavePaid(answered, paid, TODAY), undefined)
  const other = entry("2026-12-05", 6400, "kay aling nena")
  assert.equal(mayHavePaid({ ...data, entries: [other] }, other, TODAY), undefined, "not the same amount")
  const shoes = entry("2026-12-05", 6500, "shoes", "shopping")
  assert.equal(mayHavePaid({ ...data, entries: [shoes] }, shoes, TODAY), undefined, "not a bill")
})

test("money put aside pays a bill that was planned for it", () => {
  const turn: Entry = { ...entry("2026-12-07", 500, "paluwagan"), category: "savings" }
  const planned = [plan("Paluwagan", 500, "2026-12-07", "week")]
  assert.deepEqual([one(book([turn], { planned }), "2026-12-08").due, one(book([], { planned }), "2026-12-08").due], ["2026-12-14", "2026-12-07"])
})

test("a small buy with the same first word doesn't pay a bill you added", () => {
  const unpaid = (name: string, pesos: number, bought: Entry) => one(book([bought], { planned: [plan(name, pesos, "2026-12-10")] }), "2026-12-09").paid === false
  assert.ok(unpaid("Water", 800, entry("2026-12-08", 25, "water", "food")))
  assert.ok(unpaid("Globe", 1699, entry("2026-12-08", 50, "globe load")))
  assert.ok(unpaid("Rent", 8000, entry("2026-12-08", 3000, "rent a car baguio", "leisure")))
  assert.ok(!unpaid("Water", 800, entry("2026-12-08", 520, "water")), "a cheaper month still counts")
})

test("a yearly bill added with the day it last fell on isn't due every month until the next", () => {
  const data = book([], { planned: [plan("Insurance", 12000, "2026-03-15", "year")] })
  assert.deepEqual([one(data, "2026-12-10").due, dueTotal(billsOf(data, "2026-12-10"), "2026-12-10")], ["2027-03-15", 0])
  assert.deepEqual([one(data, "2026-04-02").due, one(data, "2026-04-02").late], ["2026-03-15", true], "a month to pay it late")
  const tuition = book([], { planned: [plan("Tuition", 9000, "2026-09-10", "quarter")] })
  assert.equal(dueTotal(billsOf(tuition, "2026-12-05"), "2026-12-05"), 900000, "the one coming, not the last one again")
})

test("an installment counts its payments down, and stops after the last one", () => {
  const phone = { ...plan("Phone", 1000, "2026-10-15"), times: 3 }
  const paid = (...dates: string[]) => book(on(dates, 1000, "phone", "shopping"), { planned: [phone] })
  const at = (data: Data, today: string) => {
    const b = one(data, today)
    return [b.due, b.left, b.late, dueTotal([b], today) / 100]
  }
  assert.deepEqual(at(paid(), "2026-10-01"), ["2026-10-15", 3, false, 1000])
  assert.deepEqual(at(paid("2026-10-15"), "2026-11-01"), ["2026-11-15", 2, false, 1000])
  assert.deepEqual(at(paid("2026-10-15", "2026-11-14"), "2026-12-17"), ["2026-12-15", 1, true, 1000], "the last one, late")
  const done = paid("2026-10-15", "2026-11-14", "2026-12-16")
  assert.deepEqual(at(done, "2026-12-20"), ["2026-12-15", 0, false, 0])
  assert.deepEqual([billsOf(done, "2027-01-05"), maybeBills(done, "2027-01-05")], [[], []], "gone, and not found again as a habit")
  assert.deepEqual(billsOf(paid("2026-10-15"), "2027-01-20"), [], "a last payment nobody logged doesn't stay due for ever")
  const weekly = { ...plan("Paluwagan", 500, "2026-12-07", "week"), times: 2 }
  assert.equal(dueTotal(billsOf(book([], { planned: [weekly] }), "2026-12-01"), "2026-12-01"), 100000, "two weeks of the four left in the month")
})

test("what's bought by an installment's name once it's over is something new", () => {
  const paid = on(["2026-08-05", "2026-09-05", "2026-10-05"], 2000, "phone", "shopping")
  const phone = { ...plan("Phone", 2000, "2026-08-05", "month", "shopping"), times: 3 }
  const next = entry("2026-12-08", 15000, "phone", "shopping")
  const data = book([...every("2026-08-01", 1, 131).map((d) => entry(d, 200, "lunch", "food")), ...paid, next], { planned: [phone] })
  assert.deepEqual(
    unusual(data, TODAY, billsOf(data, TODAY)).map((s) => s.date),
    ["2026-12-08"]
  )
})

test("a bill named with only an emoji can be paid", () => {
  const data = book([entry("2026-12-04", 8000, "🏠")], { planned: [plan("🏠", 8000, "2026-12-05")] })
  assert.equal(one(data, "2026-12-06").paid, true)
})

test("an answer outlives its item getting a shorter name", () => {
  const gym = on(["2026-08-05", "2026-09-05", "2026-10-05", "2026-11-05"], 900, "gym monthly fee", "health")
  const said: Partial<Data> = { bills: { "gym monthly fee": "not" } }
  assert.deepEqual(billsOf(book(gym, said), "2026-11-20"), [])
  assert.deepEqual(billsOf(book([...gym, entry("2026-12-05", 900, "gym", "health")], said), "2026-12-10"), [])
})

test("a bill you added starts on the date you gave, and is never late before it", () => {
  const b = one(book([], { planned: [plan("Insurance", 2000, "2027-01-15", "quarter")] }), TODAY)
  assert.deepEqual([b.due, b.late, b.paid, b.last], ["2027-01-15", false, false, null])
})

test("a bill you added replaces the same one found, and is never asked about", () => {
  const paid = ["2026-10-08", "2026-11-08", "2026-12-08"]
  const data = book([...on(paid, 549, "netflix"), ...on(["2026-12-02"], 25, "water", "food"), ...on(["2026-12-05"], 8000, "rent december")], {
    planned: [plan("Netflix Premium", 549, "2026-10-08"), plan("Water bill", 600, "2026-12-03"), plan("Rent", 8000, "2026-12-05")],
  })
  assert.deepEqual(
    billsOf(data, TODAY).map((b) => [b.name, b.source, b.paid, b.late]),
    [
      ["Water bill", "planned", false, true],
      ["Rent", "planned", true, false],
      ["Netflix Premium", "planned", true, false],
    ]
  )
  assert.deepEqual(maybeBills(data, TODAY), [])
})

test("what's still due this month: every weekly date, a missed one once, nothing twice", () => {
  const planned = [
    plan("Helper", 500, "2026-11-07", "week"),
    plan("Rent", 8000, "2026-12-05"),
    plan("Loan", 1000, "2026-12-15", "halfmonth"),
    plan("Gym", 1500, "2026-12-31"),
    plan("Dues", 700, "2027-01-02"),
  ]
  const data = book([entry("2026-12-05", 500, "helper")], { planned })
  const bills = billsOf(data, TODAY)
  assert.deepEqual(
    dueThisMonth(bills, TODAY).map((d) => [d.date, d.bill.name]),
    [
      ["2026-12-10", "Rent"],
      ["2026-12-12", "Helper"],
      ["2026-12-15", "Loan"],
      ["2026-12-19", "Helper"],
      ["2026-12-26", "Helper"],
      ["2026-12-30", "Loan"],
      ["2026-12-31", "Gym"],
    ]
  )
  assert.equal(dueTotal(bills, TODAY), 100 * (8000 + 3 * 500 + 2 * 1000 + 1500))
  const last = billsOf(data, "2026-12-31")
  assert.deepEqual(
    dueThisMonth(last, "2026-12-31").map((d) => [d.date, d.bill.name]),
    [
      ["2026-12-31", "Rent"],
      ["2026-12-31", "Gym"],
      ["2026-12-31", "Loan"],
      ["2026-12-31", "Helper"],
    ]
  )
})

test("next month's bills are the dates that fall in it, and an installment that ends this month isn't there", () => {
  const planned = [plan("Rent", 8000, "2026-12-31"), plan("Helper", 500, "2026-12-14", "week"), { ...plan("Phone", 1000, "2026-11-20"), times: 2 }, { ...plan("Fridge", 1500, "2026-12-20"), times: 2 }]
  const bills = billsOf(book([entry("2026-11-20", 1000, "phone")], { planned }), TODAY)
  assert.deepEqual(
    dueIn(bills, "2027-01").map((d) => [d.date, d.bill.name]),
    [
      ["2027-01-04", "Helper"],
      ["2027-01-11", "Helper"],
      ["2027-01-18", "Helper"],
      ["2027-01-20", "Fridge"],
      ["2027-01-25", "Helper"],
      ["2027-01-31", "Rent"],
    ]
  )
})

test("an empty notebook has no bills", () => {
  assert.deepEqual([billsOf(book([]), TODAY), maybeBills(book([]), TODAY), dueTotal([], TODAY)], [[], [], 0])
})
