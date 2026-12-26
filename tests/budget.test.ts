// Budgets, carry-over, limits, people and cash in hand: the sums a person would check by hand.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { blankDays, bookOf, lastWritten, monthBook, spentOn } from "../src/lib/book.ts"
import { budgetFor, budgetPlan, carryInto } from "../src/lib/budget.ts"
import { firstShare, setBudget, leftFrom } from "../src/lib/set-budget.ts"
import { cashNow, savingsNow } from "../src/lib/cash.ts"
import { daysIn, pad, shiftDay } from "../src/lib/dates.ts"
import { dayLine } from "../src/lib/day.ts"
import { addEntries, editEntry, logMissing, withCheck } from "../src/lib/ledger.ts"
import { peopleOf } from "../src/lib/people.ts"
import type { Data, Entry, PlannedBill } from "../src/lib/model.ts"
import { unwritten, whenMissing } from "../src/lib/unwritten.ts"

let seq = 0
const entry = (date: string, pesos: number, note = "lunch", extra: Partial<Entry> = {}): Entry => ({
  id: `e${++seq}`,
  date,
  amount: Math.round(pesos * 100),
  income: false,
  note,
  category: "food",
  createdAt: seq,
  ...extra,
})
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, ...extra })
/** Every day of these months marked as one with nothing spent, so they were kept up whatever else is in them. */
const quiet = (...months: string[]) => months.flatMap((m) => Array.from({ length: daysIn(m) }, (_, i) => `${m}-${pad(i + 1)}`))

test("changing the budget never rewrites the months before", () => {
  let data = book([entry("2026-10-05", 100), entry("2026-11-05", 100)], { budget: 1000000 })
  assert.equal(budgetFor(data, "2026-10")?.amount, 1000000)
  data = setBudget(data, "2026-11", 500000, undefined, 1)
  assert.deepEqual(
    ["2026-09", "2026-10", "2026-11", "2027-03"].map((m) => budgetFor(data, m)?.amount),
    [undefined, 1000000, 500000, 500000]
  )
  assert.equal(data.budget, 500000, "older builds read this one")
  const planned = setBudget(book([], { budget: 1000000 }), "2027-01", 500000, undefined, 1)
  assert.equal(budgetFor(planned, "2026-12")?.amount, 1000000, "also before anything is written down")
  data = setBudget(data, "2026-12", 0, undefined, 2)
  assert.equal(budgetFor(data, "2026-12"), null, "removing it starts that month")
  assert.equal(budgetFor(data, "2026-11")?.amount, 500000)
})

test("what's left carries into the next month, both ways, only when you say so", () => {
  const entries = [entry("2026-10-02", 8000), entry("2026-11-10", 12500), entry("2026-12-01", 100)]
  const base = book(entries, { budget: 1000000, quiet: quiet("2026-10", "2026-11") })
  assert.equal(carryInto(base, "2026-11"), 0, "off until asked for")
  assert.equal(leftFrom(base, "2026-11"), 200000, "but it can say what was left")
  const auto = { ...base, carry: { auto: true } }
  assert.equal(carryInto(auto, "2026-11"), 200000)
  assert.equal(carryInto(auto, "2026-12"), -50000, "10,000 + 2,000 - 12,500")
  const fresh = { ...base, carry: { auto: true, months: { "2026-12": "fresh" as const } } }
  assert.equal(carryInto(fresh, "2026-12"), 0)
  const once = { ...base, carry: { auto: false, months: { "2026-11": "carry" as const } } }
  assert.deepEqual([carryInto(once, "2026-11"), carryInto(once, "2026-12")], [200000, 0])
})

test("a late entry for last month corrects this month by itself", () => {
  const data = book([entry("2026-11-02", 8000)], { budget: 1000000, carry: { auto: true }, quiet: quiet("2026-11") })
  assert.equal(carryInto(data, "2026-12"), 200000)
  assert.equal(carryInto({ ...data, entries: [...data.entries, entry("2026-11-28", 500)] }, "2026-12"), 150000)
})

test("carry-over has sane edges: silent months, huge leftovers and huge debts", () => {
  const auto = { auto: true }
  assert.equal(carryInto(book([entry("2026-09-10", 100), entry("2026-12-01", 100)], { budget: 1000000, carry: auto }), "2026-12"), 0, "nothing logged in November says nothing")
  const frugal = book([entry("2026-09-10", 1), entry("2026-10-10", 1), entry("2026-11-10", 1), entry("2026-12-01", 1)], { budget: 1000000, carry: auto, quiet: quiet("2026-09", "2026-10", "2026-11") })
  assert.equal(carryInto(frugal, "2026-12"), 1000000, "never more than one month's budget")
  assert.equal(carryInto(book([entry("2026-11-10", 90000)], { budget: 1000000, carry: auto }), "2026-12"), -500000, "never more than half taken back")
})

test("days nobody wrote down aren't money left over, unless you say they are", () => {
  // Written down on each of these days of November, and nothing on the others.
  const november = (days: number[], extra: Partial<Data> = {}) =>
    book([...days.map((d) => entry(`2026-11-${pad(d)}`, 100)), entry("2026-12-02", 100)], { budget: 1000000, carry: { auto: true }, ...extra })
  const from = (first: number, last = 30, step = 1) => Array.from({ length: Math.floor((last - first) / step) + 1 }, (_, i) => first + i * step)
  const says = (data: Data) => [blankDays(data, "2026-11"), carryInto(data, "2026-12")]
  assert.deepEqual(says(november(from(1))), [0, 700000])
  assert.deepEqual(says(november(from(7))), [0, 760000], "started within the first week")
  assert.deepEqual(says(november(from(1, 30, 2))), [0, 850000], "a day here and there had nothing to write")
  assert.deepEqual(says(november(from(28))), [27, 0], "started late")
  assert.deepEqual(says(november(from(1, 18))), [12, 0], "stopped writing on the 18th")
  assert.deepEqual(says(november(from(1, 30, 3))), [20, 0], "one day in three")
  assert.deepEqual(says(november(from(1, 18), { quiet: quiet("2026-11").slice(18) })), [0, 820000], "days marked as nothing spent are written down")
  assert.equal(carryInto(november(from(1, 18), { carry: { auto: true, months: { "2026-12": "carry" } } }), "2026-12"), 820000, "when you say so")
  const over = november(from(1, 18), { budget: 100000 })
  assert.deepEqual([leftFrom(over, "2026-12"), carryInto(over, "2026-12")], [-80000, -50000], "forgotten days only make it more over")
})

test("a first budget set late in the month gets the share of the days that are left", () => {
  const began = (day: string) => book([entry(day, 300)])
  const share = (data: Data, today = "2026-12-26") => firstShare(data, "2026-12", 2000000, today)
  assert.equal(share(began("2026-12-26")), 390000, "6 days of 31")
  assert.equal(share(book([])), 390000, "also before the first line")
  assert.equal(share(began("2026-12-08")), 1550000)
  assert.equal(share(began("2026-12-07")), null, "from the first week on it's a month")
  assert.equal(share(began("2026-11-28")), null, "it began before this month")
  assert.equal(share({ ...began("2026-12-26"), budget: 1000000 }), null, "it isn't the first one")
  assert.equal(firstShare(began("2026-12-26"), "2027-01", 2000000, "2026-12-26"), null, "a month that hasn't begun gets all of it")
  // The pace counts from the first line, so nobody is below it on their first day.
  const set = setBudget(setBudget(began("2026-12-26"), "2026-12", 390000, undefined, 1), "2027-01", 2000000, undefined, 1)
  assert.equal(budgetPlan(set, "2026-12", "2026-12-26")!.pace, 65000)
  assert.deepEqual([budgetFor(set, "2026-12")?.amount, budgetFor(set, "2027-01")?.amount, leftFrom(set, "2027-01")], [390000, 2000000, 360000])
  // Whoever had set a whole month's budget before: what's left of that was never there.
  assert.equal(leftFrom({ ...began("2026-12-26"), budget: 2000000 }, "2027-01"), null)
  assert.equal(leftFrom({ ...began("2026-12-26"), budget: 20000 }, "2027-01"), -10000, "over is over")
})

test("money a balance found missing went out on the days nobody wrote down", () => {
  const written = (...days: string[]) => book(days.map((d) => entry(d, 100)))
  const daily = Array.from({ length: 18 }, (_, i) => `2026-12-${pad(i + 1)}`)
  assert.equal(whenMissing(written(...daily), "2026-12-01", "2027-01-02"), "2026-12-26", "the middle of two weeks away")
  assert.equal(whenMissing(written(...daily), "2026-12-01", "2026-12-19"), "2026-12-19", "no gap")
  assert.equal(whenMissing(written(...daily), "2026-12-01", "2026-12-21"), "2026-12-21", "two days aren't one")
  assert.equal(whenMissing({ ...written(...daily), quiet: [shiftDay("2026-12-19", 1)] }, "2026-12-01", "2026-12-22"), "2026-12-22", "neither is a quiet day between two")
  assert.equal(whenMissing(written(...daily), "2026-12-30", "2027-01-02"), "2027-01-02", "the balance before it knew about that")
  assert.equal(whenMissing(written(...daily.slice(0, 9), ...daily.slice(12)), "2026-12-01", "2026-12-19"), "2026-12-11", "a long weekend you've just come back from")
  assert.equal(whenMissing(written(...daily.slice(0, 5), ...daily.slice(8)), "2026-12-01", "2026-12-19"), "2026-12-19", "one before that wasn't when all of it went")
  // It's before the balance, so what you have stays what you typed.
  const check = { id: "b", of: "cash" as const, date: "2027-01-02", at: 9e12, amount: 500000 }
  const data = withCheck(withCheck(written(...daily), { ...check, id: "a", date: "2026-12-01", at: 1, amount: 1000000 }), check)
  const after = logMissing(data, entry("2026-12-26", 3300, "not logged"), "b")
  assert.deepEqual([cashNow(after, "2027-01-02").amount, monthBook(bookOf(after.entries), "2026-12").spent], [500000, 510000])
})

test("a balance asks about pay that was due and never written down, before it says what went out", () => {
  // ₱15,000 on the 15th and ₱17,500 on the 30th, ₱300 a day, and ₱20,000 counted on 1 December.
  const pays = ["2026-09-30", "2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30", "2026-12-15"].map((d) =>
    entry(d, d.endsWith("15") ? 15000 : 17500, "salary", { income: true, category: "income" })
  )
  const days = Array.from({ length: 78 }, (_, i) => entry(shiftDay("2026-10-02", i), 300))
  const check = (date: string, amount: number, at: number) => ({ id: date, of: "cash" as const, date, at, amount: amount * 100 })
  const data = book([...days, ...pays], { checks: [check("2026-12-01", 20000, 1)] })
  // 20,000 and 15,000, less 18 days of 300 by the 18th: that of the 1st came after the count.
  assert.equal(cashNow(data, "2027-01-02").amount, 2960000)
  const pay = { date: "2026-12-30", amount: 1750000, note: "salary" }
  assert.deepEqual(unwritten(data, check("2027-01-02", 35000, 9e12)), { pays: [pay], out: 1210000, day: "2026-12-26" })
  assert.deepEqual(unwritten(data, check("2027-01-02", 6000, 9e12)), { pays: [pay], out: 4110000, day: "2026-12-26" })
  assert.deepEqual(unwritten(data, check("2026-12-29", 29000, 9e12))?.pays, [], "it wasn't due yet")
  assert.deepEqual(unwritten({ ...data, entries: [...data.entries, { ...pays[0], id: "p", date: "2026-12-29" }] }, check("2027-01-02", 6000, 9e12))?.pays, [], "it was written down")
  assert.deepEqual(unwritten({ ...data, checks: [check("2026-12-31", 20000, 1)] }, check("2027-01-02", 6000, 9e12))?.pays, [], "the balance before had it")
})

test("days nobody wrote down don't add their share to today's", () => {
  // ₱300 a day until the 14th, then nothing.
  const until = (last: number, extra: Partial<Data> = {}) =>
    book(
      [...Array.from({ length: last + 20 }, (_, i) => entry(shiftDay("2026-11-11", i), 300))].filter((e) => e.date <= `2026-12-${pad(last)}`),
      { budget: 3100000, ...extra }
    )
  const plan = (data: Data, today: string) => budgetPlan(data, "2026-12", today)!
  const kept = plan(until(20), "2026-12-21")
  const away = plan(until(14), "2026-12-21")
  assert.deepEqual(
    [kept.blank, away.blank],
    [
      { days: 0, cost: 0 },
      { days: 6, cost: 180000 },
    ]
  )
  assert.equal(away.perDay, kept.perDay, "the same as with those days written down")
  assert.equal(away.left, kept.left + 180000, "what's left goes by what's written")
  assert.equal(dayLine(until(14), "2026-12-21", "2026-12-21").detail, "₱26,800 left in December by what's written, with 6 blank days")
  assert.equal(plan(until(14), "2026-12-18").blank.days, 0, "three days may have been quiet ones")
  assert.equal(plan(until(14, { quiet: ["2026-12-17"] }), "2026-12-21").blank.days, 0, "and so may this")
  assert.equal(plan({ ...until(14), checks: [{ id: "c", of: "cash", date: "2026-12-21", at: 1, amount: 1 }] }, "2026-12-21").blank.days, 0, "a balance says what was missing")
  // Begun in the month before: the days of this month count, at what a day took before the gap.
  assert.deepEqual(plan(until(-5), "2026-12-05").blank, { days: 4, cost: 120000 })
})

test("the last day written down", () => {
  const data = book([entry("2026-12-03", 100), entry("2026-12-20", 100)], { quiet: ["2026-12-05"] })
  assert.deepEqual([lastWritten(data, "2026-12-10"), lastWritten(data, "2026-12-05"), lastWritten(data, "2026-12-01")], ["2026-12-05", "2026-12-03", null])
})

test("limits bigger than what an overspent month left don't push the rest below zero", () => {
  const data = book([entry("2026-11-02", 15000)], {
    budget: 1000000,
    budgets: { "2026-11": { amount: 1000000, at: 1, limits: { food: 500000, groceries: 400000 } } },
    carry: { auto: true },
  })
  const plan = budgetPlan(data, "2026-12", "2026-12-01")!
  assert.equal(plan.available, 500000)
  assert.deepEqual(plan.limits.at(-1), { category: null, limit: 0, spent: 0, left: 0 })
})

test("limits live inside the budget, and everything else is the rest", () => {
  const entries = [entry("2026-12-02", 3300), entry("2026-12-03", 1000, "meralco", { category: "bills" }), entry("2026-12-04", 500, "jeep", { category: "transport" })]
  const data = setBudget(book(entries), "2026-12", 1500000, { food: 300000, transport: 200000 }, 1)
  const plan = budgetPlan(data, "2026-12", "2026-12-10")!
  assert.deepEqual(
    plan.limits.map((l) => [l.category, l.limit, l.spent, l.left]),
    [
      ["food", 300000, 330000, -30000],
      ["transport", 200000, 50000, 150000],
      [null, 1000000, 100000, 900000],
    ]
  )
  assert.equal(
    plan.limits.reduce((n, l) => n + l.left, 0),
    plan.left
  )
  // Limits that no longer fit are dropped from the smallest up, never left adding to more than the total.
  assert.deepEqual(budgetFor(setBudget(data, "2026-12", 300000, { food: 300000, transport: 200000 }, 2), "2026-12")?.limits, { food: 300000 })
})

test("the daily amount leaves room for bills still to come, and today's spending doesn't shrink today", () => {
  const data = setBudget(book([entry("2026-12-01", 1000), entry("2026-12-22", 200)]), "2026-12", 1100000, undefined, 1)
  const plan = budgetPlan(data, "2026-12", "2026-12-22", 200000)!
  assert.deepEqual([plan.daysLeft, plan.perDay, plan.left], [10, 80000, 980000])
})

test("the Book counts your share, in the right category, once", () => {
  const entries = [
    entry("2026-12-01", 2000, "puregold", { category: "groceries", parts: [{ category: "health", amount: 50000, note: "medicine" }] }),
    entry("2026-12-02", 1200, "dinner", { people: [{ name: "Ana", amount: 80000 }] }),
    entry("2026-12-03", 3000, "lent ana", { category: "other", people: [{ name: "Ana", amount: 300000 }] }),
    entry("2026-12-04", 500, "refund", { category: "shopping", income: true }),
    entry("2026-12-05", 3800, "ana paid", { category: "income", income: true, people: [{ name: "Ana", amount: 380000 }] }),
    entry("2026-12-06", 1000, "", { category: "savings" }),
    entry("2026-12-07", 20000, "salary", { category: "income", income: true }),
  ]
  const m = monthBook(bookOf(entries), "2026-12")
  assert.deepEqual([m.spent, m.income, m.saved], [190000, 2000000, 100000])
  assert.deepEqual(
    ["groceries", "health", "food", "shopping", "other"].map((c) => spentOn(m, c)),
    [150000, 50000, 40000, -50000, 0]
  )
  assert.equal(
    m.daily.reduce((a, b) => a + b, 0),
    m.spent
  )
  assert.equal(peopleOf(entries)[0].balance, 0, "800 + 3,000 - 3,800")
  assert.equal(bookOf(entries), bookOf(entries), "built once")
})

test("one word you've used by itself names the item, places first", () => {
  const items = bookOf([
    entry("2026-12-01", 100, "grab", { category: "transport" }),
    entry("2026-12-02", 100, "Grab home", { category: "transport" }),
    entry("2026-12-03", 900, "noche buena Puregold", { category: "groceries" }),
    entry("2026-12-04", 90, "food"),
    entry("2026-12-05", 200, "dog food", { category: "groceries" }),
    entry("2026-12-06", 160, "wooden picture frame", { category: "shopping" }),
  ]).spends.map((s) => s.item)
  assert.deepEqual(items, ["grab", "grab", "puregold", "food", "dog food", "wooden picture frame"])
})

test("people: balances run both ways", () => {
  const [mama] = peopleOf([
    entry("2026-12-01", 500, "borrowed from mama", { income: true, category: "income", people: [{ name: "Mama", amount: 50000 }] }),
    entry("2026-12-02", 200, "paid mama", { category: "other", people: [{ name: "mama", amount: 20000 }] }),
  ])
  assert.deepEqual([mama.name, mama.balance, mama.lines.length], ["Mama", -30000, 2])
})

test("cash in hand starts from the balance you typed, and says what the log missed", () => {
  const entries = [entry("2026-12-01", 20000, "salary", { income: true, category: "income" }), entry("2026-12-02", 500), entry("2026-12-03", 1000, "", { category: "savings" })]
  const data = book(entries)
  assert.deepEqual(cashNow(data, "2026-12-03"), { amount: 1850000, known: false, since: null })
  const check = { id: "c1", of: "cash" as const, date: "2026-12-03", at: 1000, amount: 1800000 }
  assert.equal(unwritten(data, check), null, "the first balance has nothing to compare with")
  const later = { ...data, checks: [check], entries: [...entries, { ...entry("2026-12-03", 300), createdAt: 2000 }, { ...entry("2026-12-02", 50), createdAt: 3000 }] }
  assert.deepEqual(cashNow(later, "2026-12-04"), { amount: 1770000, known: true, since: "2026-12-03" }, "a late entry for an earlier day was already in the balance")
  assert.equal(unwritten(later, { ...check, id: "c2", at: 5000, date: "2026-12-04", amount: 1750000 })?.out, 20000)
  assert.equal(savingsNow(data, "2026-12-03").amount, 100000)
})

test("the figure on Today always means what's left for today", () => {
  const spent = (pesos: number) => dayLine(book([entry("2026-12-01", 100), entry("2026-12-12", pesos)], { budget: 1010000 }), "2026-12-12", "2026-12-12")
  assert.deepEqual([spent(200).main, spent(200).amount], ["left for today", "₱300"])
  const past = spent(1450)
  assert.deepEqual([past.main, past.amount, past.over], ["left for today", "₱0", undefined])
  assert.equal(past.detail, "₱950 past it. ₱450 a day from tomorrow still works")
})

test("money back is shared over the days left, not handed to today", () => {
  const plain = book([entry("2026-12-01", 100), entry("2026-12-12", 200)], { budget: 1010000 })
  const refund = entry("2026-12-12", 2000, "refund shopee", { category: "shopping", income: true })
  const back = { ...plain, entries: [...plain.entries, refund] }
  const plan = (data: Data) => budgetPlan(data, "2026-12", "2026-12-12")!
  assert.equal(plan(back).perDay - plan(plain).perDay, 10000, "₱2,000 over 20 days")
  assert.deepEqual([dayLine(plain, "2026-12-12", "2026-12-12").amount, dayLine(back, "2026-12-12", "2026-12-12").amount], ["₱300", "₱400"])
})

test("something bought and refunded the same day costs the day nothing", () => {
  const plain = book([entry("2026-12-01", 100), entry("2026-12-12", 200)], { budget: 1010000 })
  const order = [entry("2026-12-12", 3000, "lazada", { category: "shopping" }), entry("2026-12-12", 3000, "refund lazada", { category: "shopping", income: true })]
  const at = (entries: Entry[]) => dayLine({ ...plain, entries: [...plain.entries, ...entries] }, "2026-12-12", "2026-12-12")
  assert.deepEqual(at(order), at([]))
  assert.equal(at([order[0], { ...order[1], amount: 100000 }]).amount, "₱0", "₱2,000 of it was still spent")
})

test("a past day is held against a usual day with its bills apart", () => {
  const lunches = Array.from({ length: 12 }, (_, i) => entry(`2026-11-${10 + i}`, 200))
  const on = (...extra: Entry[]) => dayLine(book([...lunches, ...extra]), "2026-12-05", "2026-12-10")
  const rent = entry("2026-12-05", 6500, "rent", { category: "bills" })
  assert.deepEqual([on(entry("2026-12-05", 200), rent).amount, on(entry("2026-12-05", 200), rent).detail], ["₱6,700", "About a usual day"])
  assert.equal(on(rent).detail, "Bills only")
  const refund = entry("2026-12-05", 500, "refund lazada", { category: "shopping", income: true })
  assert.deepEqual([on(refund).amount, on(refund).main, on(refund).detail], ["₱500", "came back", "Nothing spent"])
  assert.equal(on(refund, entry("2026-12-05", 200)).detail, "After ₱200 spent")
  assert.equal(on(refund, entry("2026-12-05", 500, "lazada", { category: "shopping" })).detail, "Nothing spent in the end")
  assert.equal(on(entry("2026-12-05", 45000, "laptop", { category: "shopping", goal: "" })).detail, "Paid from savings")
  assert.equal(on(entry("2026-12-05", 600), rent).detail, "About 3 times a usual day")
})

test("over the budget, Today still has a figure to hold to: one of your own light days", () => {
  const days = [150, 200, 250, 300, 350, 400, 3000].map((pesos, i) => entry(`2026-12-0${i + 1}`, pesos))
  const rent = entry("2026-12-02", 6500, "rent", { category: "bills" })
  const at = (entries: Entry[]) => dayLine(book(entries, { budget: 1000000 }), "2026-12-12", "2026-12-12")
  const over = at([...days, rent])
  assert.deepEqual([over.amount, over.main, over.over, over.detail], ["₱200", "left for a light day", "₱1,150 over", "December's budget, 20 days to go"])
  assert.equal(at([...days, rent, entry("2026-12-12", 60)]).amount, "₱140", "what today already took comes off it")
  assert.equal(at([...days, rent, entry("2026-12-12", 900)]).amount, "₱0")
  // Too few days to know a light one: the figure keeps its plain meaning.
  const early = at([entry("2026-12-10", 11000)])
  assert.deepEqual([early.amount, early.main, early.over], ["₱0", "left for today", "₱1,000 over"])
})

test("a budget changed for one month alone leaves the next one as it was", () => {
  const before = setBudget(book([entry("2026-10-05", 100)]), "2026-10", 3400000, { food: 800000, shopping: 500000 }, 1)
  const kept = budgetFor(before, "2027-01")!
  const moved = setBudget(before, "2026-12", 3400000, { food: 900000, shopping: 400000 }, 2)
  const once = setBudget(moved, "2027-01", kept.amount, kept.limits, 2)
  assert.deepEqual(
    ["2026-11", "2026-12", "2027-01", "2027-02"].map((m) => budgetFor(once, m)?.limits?.food),
    [800000, 900000, 800000, 800000]
  )
})

test("an entry typed after a balance comes off it, even if the clock was set back", () => {
  const data = book([entry("2026-12-10", 500)], { checks: [{ id: "c", of: "cash", date: "2026-12-10", at: 10_000, amount: 100000 }] })
  const typed = { ...entry("2026-12-10", 120), createdAt: 8_000 }
  const after = addEntries(data, [typed])
  assert.equal(cashNow(after, "2026-12-10").amount, 88000)
  assert.equal(cashNow(editEntry(after, { ...typed, amount: 20000 }, 9_000), "2026-12-10").amount, 80000, "and after an edit")
})

test("the balance typed last is the one that counts, even if the clock was set back", () => {
  const check = (id: string, at: number, pesos: number, of: "cash" | "savings" = "cash") => ({ id, of, date: "2026-12-10", at, amount: pesos * 100 })
  const first = addEntries(withCheck(book([]), check("a", 10_000, 10000)), [{ ...entry("2026-12-10", 500), createdAt: 11_000 }])
  const second = withCheck(first, check("b", 4_000, 8000))
  assert.equal(cashNow(second, "2026-12-10").amount, 800000, "and the lunch before it is already in it")
  assert.equal(cashNow(addEntries(second, [{ ...entry("2026-12-10", 50), createdAt: 5_000 }]), "2026-12-10").amount, 795000)
  const both = withCheck(second, check("c", 4_000, 300, "savings"))
  assert.deepEqual([cashNow(both, "2026-12-10").amount, savingsNow(both, "2026-12-10").amount], [800000, 30000])
})

test("logging what a balance found missing doesn't take it off twice", () => {
  const check = { id: "b", of: "cash" as const, date: "2026-12-10", at: 20_000, amount: 850000 }
  const before = addEntries(withCheck(book([]), { ...check, id: "a", at: 10_000, amount: 1000000 }), [{ ...entry("2026-12-10", 500), createdAt: 11_000 }])
  assert.equal(unwritten(before, check)?.out, 100000)
  const missing = { ...entry("2026-12-10", 1000, "not logged"), createdAt: 25_000 }
  const typed = addEntries(withCheck(before, check), [{ ...entry("2026-12-10", 50), createdAt: 21_000 }])
  const after = logMissing(typed, missing, "b")
  assert.equal(cashNow(after, "2026-12-10").amount, 845000)
  assert.equal(monthBook(bookOf(after.entries), "2026-12").spent, 155000, "and it's in the month's spending")
})

test("what a day can take leaves room for the bills to come, the likely ones too", () => {
  const rent: PlannedBill = { id: "r", name: "Rent", amount: 600000, category: "bills", every: "month", from: "2026-12-28", at: 1 }
  const days = Array.from({ length: 16 }, (_, i) => entry(`2026-12-${String(i + 1).padStart(2, "0")}`, 300))
  const seen = ["2026-10-28", "2026-11-28"].map((d) => entry(d, 6000, "rent", { category: "bills" }))
  const says = (budget: number, extra: Partial<Data> = {}, more: Entry[] = []) => dayLine(book([...days, ...more], { budget: budget * 100, ...extra }), "2026-12-16", "2026-12-16").detail
  const feast = entry("2026-12-16", 600, "samgyup")
  assert.equal(says(16500, { planned: [rent] }, [feast]), "₱525 past it. ₱340 a day from tomorrow still works")
  assert.equal(says(16500, {}, [feast, ...seen]), "₱525 past it. ₱340 a day from tomorrow still works", "seen twice, it's likely enough to keep money for")
  assert.equal(says(12000, { planned: [rent] }), "₱206 past it. ₱7,200 left in December, ₱6,000 of it for bills", "₱80 is less than any day of yours")
  assert.equal(says(10000, { planned: [rent] }), "₱5,200 left in December, and ₱6,000 of bills to come")
  assert.equal(says(10000, {}, seen), "₱5,200 left in December, and ₱6,000 of likely bills to come")
  assert.equal(says(4920), "₱274 past it. ₱120 left in December", "₱8 a day isn't something to say works")
})
