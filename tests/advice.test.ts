// The advisor. Each rule is checked on a notebook made for it, then every card on hundreds of days of made-up lives.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { canAfford } from "../src/lib/advice/afford.ts"
import { questions } from "../src/lib/advice/ask.ts"
import { factsOf } from "../src/lib/advice/facts.ts"
import { paysOf } from "../src/lib/pay.ts"
import { advise, LIMITS, runsOut, shortlist, verdict, type Card } from "../src/lib/advice/rules.ts"
import { billsOf } from "../src/lib/bills.ts"
import { dueIn } from "../src/lib/bills-ahead.ts"
import { bookOf, daysKept, type Money } from "../src/lib/book.ts"
import { payLine, type GoalDraft } from "../src/lib/advice/card.ts"
import { setBudget } from "../src/lib/set-budget.ts"
import { dayInMonth, monthOf, pad, shiftDay } from "../src/lib/dates.ts"
import { dayLine } from "../src/lib/day.ts"
import { savingsOf } from "../src/lib/goals.ts"
import { addEntries } from "../src/lib/ledger.ts"
import { outOfGoal } from "../src/lib/changes.ts"
import { readLine } from "../src/lib/parse.ts"
import { markLoans } from "../src/lib/tidy.ts"
import type { Data, Entry, PlannedBill, SavingGoal } from "../src/lib/model.ts"
import { sampleNotebook } from "../scripts/sample-notebook.ts"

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
const pay = (date: string, pesos: number, note = "salary") => entry(date, pesos, note, { income: true, category: "income" })
/** Something every day from one date to another, so the log has no gaps. */
const daily = (from: string, to: string, pesos: number, note = "lunch", extra: Partial<Entry> = {}) => {
  const list: Entry[] = []
  for (let d = from; d <= to; d = shiftDay(d, 1)) list.push(entry(d, pesos, note, extra))
  return list
}
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, ...extra })
const cards = (data: Data, today: string) => advise(factsOf(data, today), data.votes)
const kind = (data: Data, today: string, k: string): Card | undefined => cards(data, today).find((c) => c.kind === k)
const answer = (data: Data, today: string, id: string) => questions(factsOf(data, today)).find((q) => q.id === id)?.reply
const paydays = (incomes: Money[], today: string) => {
  const { rhythm } = paysOf(incomes, today)
  return rhythm && { gap: rhythm.gap, next: rhythm.next }
}
const afford = (pesos: number, data: Data, today: string) => canAfford(pesos * 100, factsOf(data, today))
/** A balance typed at the end of that day. */
const inHand = (date: string, pesos: number): Partial<Data> => ({ checks: [{ id: "c", of: "cash", date, at: 1e15, amount: pesos * 100 }] })
const bill = (name: string, pesos: number, from: string, extra: Partial<PlannedBill> = {}): PlannedBill => ({
  id: name,
  name,
  amount: pesos * 100,
  category: "bills",
  every: "month",
  from,
  at: 1,
  ...extra,
})
/** Pay on these days of each month from July on, up to a date. */
const payOn = (days: number[], pesos: number, to: string, from = "2026-07-01") =>
  ["07", "08", "09", "10", "11", "12"].flatMap((m) => days.map((d) => `2026-${m}-${pad(m === "09" || m === "11" ? Math.min(d, 30) : d)}`)).filter((d) => d >= from && d <= to).map((d) => pay(d, pesos)) // prettier-ignore

test("an empty notebook gets no advice", () => {
  assert.deepEqual(cards(book([]), "2026-12-10"), [])
  assert.match(verdict(factsOf(book([]), "2026-12-10")).headline, /Nothing spent/)
})

test("money lent and money moved in and out of savings never read as spending or saving", () => {
  const data = book(
    [
      ...daily("2026-10-01", "2026-12-10", 200),
      entry("2026-12-02", 5000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 500000 }] }),
      entry("2026-12-03", 20000, "", { category: "savings" }),
      entry("2026-12-04", 20000, "", { category: "savings", income: true }),
    ],
    { budget: 700000 }
  )
  const f = factsOf(data, "2026-12-10")
  assert.equal(f.now.spent, 200000)
  assert.equal(f.savings.amount, 0)
  assert.equal(kind(data, "2026-12-10", "budget-over"), undefined)
  assert.ok(!cards(data, "2026-12-10").some((c) => /save 20000|borrowed/i.test(JSON.stringify(c))))
})

test("over budget: names the cause, or offers a budget that fits when this one never could", () => {
  const steady = [...daily("2026-09-01", "2026-12-20", 300), ...daily("2026-12-01", "2026-12-20", 300, "shopee", { category: "shopping" })]
  const near = kind(book(steady, { budget: 1000000 }), "2026-12-20", "budget-over")!
  assert.match(verdict(factsOf(book(steady, { budget: 1000000 }), "2026-12-20")).headline, /₱2,000 over budget/)
  assert.equal(near.headline, "It comes down to shopping")
  assert.match(near.reason, /₱6,000 above your usual/)
  assert.deepEqual(near.action?.do, { type: "search", text: "this month", category: "shopping" })
  const tiny = kind(book(steady, { budget: 200000 }), "2026-12-20", "budget-over")!
  assert.equal(tiny.action?.do.type, "budget")
  assert.match(tiny.headline, /Your months cost more than ₱2,000/)
})

test("one big thing that took the month over is named, and nothing else is blamed for it", () => {
  const hospital = [
    ...daily("2026-09-01", "2026-12-12", 300),
    ...daily("2026-09-01", "2026-12-12", 40, "jeep", { category: "transport" }),
    entry("2026-12-11", 68000, "hospital", { category: "health" }),
  ]
  const data = book(hospital, { budget: 3300000 })
  const over = kind(data, "2026-12-12", "budget-over")!
  assert.equal(over.headline, "Hospital made this month different")
  assert.equal(over.reason, "Without it you'd be at ₱4,080 of ₱33,000. It's counted once.")
  assert.equal(kind(data, "2026-12-12", "big-day"), undefined, "no easy day evens out a hospital bill")
  assert.equal(factsOf(data, "2026-12-13").basics, factsOf(data, "2026-12-11").basics, "and it isn't what a day of needs costs")
  // Food at its usual is never where to start.
  const dearer = [...hospital, ...daily("2026-12-01", "2026-12-12", 900, "tuition fees", { category: "other" })]
  assert.doesNotMatch(JSON.stringify(cards(book(dearer, { budget: 1000000 }), "2026-12-12")), /Start with food/)
})

test("a forecast over budget offers a limit, and says nothing while the log is too thin", () => {
  const data = book([...daily("2026-10-01", "2026-12-15", 500), ...daily("2026-12-01", "2026-12-15", 100, "movie", { category: "leisure" })], { budget: 1750000 })
  const card = kind(data, "2026-12-15", "budget-heading")!
  assert.equal(card.headline, "₱530 a day from tomorrow keeps you in budget")
  assert.match(card.reason, /leisure|Leisure/)
  // Three days into a month nobody gets told to live on a hundred pesos.
  const early = kind(book(daily("2026-10-01", "2026-12-03", 500), { budget: 500000 }), "2026-12-03", "budget-heading")!
  assert.deepEqual(early.action?.do.type === "budget" && !!early.action.do.amount, true)
  const thin = book([entry("2026-12-01", 5000), entry("2026-12-12", 100)], { budget: 600000 })
  assert.equal(kind(thin, "2026-12-15", "budget-heading"), undefined)
})

test("cash that won't last gives the day it runs out, only once you've said what's in hand", () => {
  const base = book([...daily("2026-10-01", "2026-12-10", 300), entry("2026-12-01", 0.01, "x")])
  const paid = [pay("2026-10-15", 14000), pay("2026-10-30", 14000), pay("2026-11-15", 14000), pay("2026-11-30", 14000)]
  assert.equal(runsOut(factsOf(base, "2026-12-10")), null)
  const told = { ...base, checks: [{ id: "c", of: "cash" as const, date: "2026-12-10", at: 1e15, amount: 200000 }] }
  assert.equal(runsOut(factsOf(told, "2026-12-10")), "2026-12-17", "2,000 at 300 a day lasts six days after today")
  const open = kind(told, "2026-12-10", "cash-short")!
  assert.deepEqual([open.headline, open.reason], ["₱2,000 lasts until about 17 Dec", "Needs come to about ₱3,900 over the next 13 days. Hold everything else."], "nobody knows when pay comes")
  assert.equal(kind({ ...told, checks: [{ ...told.checks[0], amount: 10000 }] }, "2026-12-10", "cash-short")!.headline, "₱100 won't cover a day of needs")
  // Nobody holds less than nothing: the count is wrong, and nothing is worked out from it.
  const off = { ...told, checks: [{ ...told.checks[0], amount: -510000 }] }
  const wrong = kind(off, "2026-12-10", "cash-short")!
  assert.deepEqual([wrong.headline, wrong.action!.do], ["Your count is ₱5,100 below zero", { type: "write", text: "balance " }])
  assert.equal(canAfford(10000, factsOf(off, "2026-12-10")).verdict, "unknown")
  // Pay that lands after the money is gone is what the warning is about, not a reason to stay quiet.
  const waits = { ...told, entries: [...told.entries, ...paid], checks: [{ ...told.checks[0], amount: 50000 }] }
  const card = kind(waits, "2026-12-10", "cash-short")!
  assert.equal(runsOut(factsOf(waits, "2026-12-10")), "2026-12-12")
  assert.equal(card.headline, "₱500 has to last until 15 Dec")
  assert.equal(card.reason, "Needs come to about ₱1,200 until pay on 15 Dec. Hold everything else.")
  assert.equal(kind({ ...waits, checks: [{ ...told.checks[0], amount: 200000 }] }, "2026-12-10", "cash-short"), undefined, "2,000 reaches the 15th")
  // Needs are covered, but not at the pace of the usual days.
  const lively = { ...waits, entries: [...waits.entries, ...daily("2026-10-01", "2026-12-10", 400, "shopee", { category: "shopping" })], checks: [{ ...told.checks[0], amount: 200000 }] }
  const pace = kind(lively, "2026-12-10", "cash-pace")!
  assert.deepEqual([pace.headline, pace.reason], ["₱400 a day gets you to 15 Dec", "That's when pay usually comes. At your usual ₱700 a day, what's in hand lasts until about 13 Dec."])
  // ₱1,320 covers the four days after today at ₱300 of needs. Shared over five it would be less than any day takes.
  const close = { ...lively, checks: [{ ...told.checks[0], amount: 132000 }] }
  assert.deepEqual(
    [kind(close, "2026-12-10", "cash-pace")!.headline, answer(close, "2026-12-10", "lasts")!.headline],
    ["₱330 a day from tomorrow gets you to 15 Dec", "Yes, ₱330 a day from tomorrow until 15 Dec"]
  )
  // Rent on the 1st counts on the 30th, though the month ends in between.
  const rent = [{ id: "r", name: "Rent", amount: 800000, category: "bills" as const, every: "month" as const, from: "2026-10-01", at: 1 }]
  const eve = {
    ...base,
    planned: rent,
    entries: [
      ...base.entries,
      ...daily("2026-12-11", "2026-12-30", 300),
      ...paid,
      pay("2026-12-15", 14000),
      pay("2026-12-30", 14000),
      ...["10", "11", "12"].map((m) => entry(`2026-${m}-01`, 8000, "rent", { category: "bills" })),
    ],
    checks: [{ ...told.checks[0], date: "2026-12-30", amount: 700000 }],
  }
  assert.equal(kind(eve, "2026-12-30", "cash-short")!.headline, "₱7,000 won't cover Rent, ₱8,000")
})

test("on payday, bills and needs until the next one come before any saving", () => {
  const paid = [pay("2026-10-15", 15000), pay("2026-10-30", 15000), pay("2026-11-15", 15000), pay("2026-11-30", 15000), pay("2026-12-15", 15000), pay("2026-12-30", 15000)]
  const planned = [
    { id: "r", name: "Rent", amount: 800000, category: "bills" as const, every: "month" as const, from: "2026-10-01", at: 1 },
    { id: "i", name: "Car insurance", amount: 1200000, category: "bills" as const, every: "year" as const, from: "2027-01-10", at: 1 },
  ]
  const rents = ["10", "11", "12"].map((m) => entry(`2026-${m}-01`, 8000, "rent", { category: "bills" }))
  const data = book([...daily("2026-10-01", "2026-12-30", 200), ...paid, ...rents], { planned })
  const has = (pesos: number) => ({ ...data, checks: [{ id: "c", of: "cash" as const, date: "2026-12-30", at: 1e15, amount: pesos * 100 }] })
  assert.ok(!cards(has(18000), "2026-12-30").some((c) => c.saves), "₱20,000 of bills are due by the 10th")
  const enough = kind(has(40000), "2026-12-30", "payday")!
  assert.match(enough.headline, /^Payday: ₱[\d,]+ for Car insurance$|^Payday: put ₱[\d,]+ aside first$/)
  assert.match(enough.reason, /Bills and needs until 15 Jan are covered/)
  const spent = kind({ ...data, budget: 100000 }, "2026-12-30", "payday")!
  assert.equal(spent.headline, "₱15,000 came in. Bills first")
  assert.ok(!spent.saves)
})

test("payday names the goal, by your own rule when you have one", () => {
  const paid = ["2026-09-15", "2026-10-15", "2026-11-15", "2026-12-15"].map((d) => pay(d, 20000))
  const goals = [{ id: "goal", name: "Laptop", amount: 4500000, rest: true, at: 1 }]
  const data = book([...daily("2026-09-01", "2026-12-15", 200), ...paid], { goals })
  const plain = kind(data, "2026-12-15", "payday")!
  assert.equal(plain.headline, "Payday: ₱1,000 for Laptop")
  assert.deepEqual(plain.action!.do, { type: "write", text: "save 1000 laptop" })
  assert.equal(kind({ ...data, aside: 15 }, "2026-12-15", "payday")!.headline, "Payday: ₱3,000 for Laptop")
  const dated = { ...data, goals: [{ ...goals[0], by: "2028-06-15" }] }
  assert.equal(kind(dated, "2026-12-15", "payday")!.headline, "Payday: ₱2,350 for Laptop", "₱45,000 over 19 months")
})

test("a payday is a rhythm, not money that comes every few days", () => {
  const on = (...dates: string[]) => dates.map((date, i) => ({ id: `${i}`, date, amount: 1500000, note: "salary", item: "salary", at: i }))
  assert.deepEqual(paydays(on("2026-10-15", "2026-10-30", "2026-11-13", "2026-11-30", "2026-12-15"), "2026-12-16"), { gap: 15, next: "2026-12-30" })
  assert.deepEqual(paydays(on("2026-10-31", "2026-11-30"), "2026-12-02"), { gap: 30, next: "2026-12-31" }, "two a month apart are enough")
  assert.equal(paydays(on("2026-10-31", "2026-11-30"), "2027-01-02")?.next, "2027-01-03", "two days late is any day now")
  assert.equal(paydays(on("2026-12-04", "2026-12-11", "2026-12-18"), "2026-12-20")?.next, "2026-12-25", "weekly")
  for (const none of [on("2026-12-01"), on("2026-12-01", "2026-12-04", "2026-12-07", "2026-12-10"), on("2026-08-03", "2026-08-29", "2026-10-10", "2026-10-14", "2026-12-01")])
    assert.equal(paydays(none, "2026-12-20"), null)
  const small = [...on("2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30"), { ...on("2026-12-02")[0], amount: 20000 }]
  assert.equal(paydays(small, "2026-12-03")?.next, "2026-12-15", "a small gift in between isn't pay")
})

test("the next payday goes by the pay, whatever else came in", () => {
  const got = (...list: [date: string, pesos: number, note?: string][]) =>
    list.map(([date, pesos, note = "salary"], i) => ({ id: `${i}`, date, amount: pesos * 100, note, item: note, at: i })).sort((a, b) => (a.date < b.date ? -1 : 1))
  const monthly = ["2026-08-30", "2026-09-30", "2026-10-30", "2026-11-30"].map((d): [string, number] => [d, 20000])
  const twice = ["2026-09-30", "2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30"].map((d): [string, number] => [d, 10000])
  const wage = Array.from({ length: 14 }, (_, i): [string, number, string] => [shiftDay("2026-09-07", i * 7), 2500, "wage"])
  const rewards = Array.from({ length: 16 }, (_, i): [string, number, string] => [shiftDay("2026-08-25", i * 7), 50, "reward"])
  const cases: [string, Parameters<typeof got>, string, string | null][] = [
    ["the 30th stays the 30th", monthly, "2026-12-12", "2026-12-30"],
    ["the 28th too, after a February", ["2026-11-28", "2026-12-28", "2027-01-28", "2027-02-28"].map((d) => [d, 20000]), "2027-03-05", "2027-03-28"],
    ["the last day stays the last", ["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"].map((d) => [d, 20000]), "2026-12-12", "2026-12-31"],
    ["the 1st, once paid a day early", ["2026-09-01", "2026-10-01", "2026-10-31"].map((d) => [d, 20000]), "2026-11-12", "2026-12-01"],
    ["13th month pay", [...monthly, ["2026-12-10", 20000, "13th month"]], "2026-12-12", "2026-12-30"],
    ["and for someone paid twice a month", [...twice, ["2026-12-10", 10000, "13th month pay"]], "2026-12-11", "2026-12-15"],
    ["a gift", [...monthly, ["2026-12-08", 9000, "gift from mama"]], "2026-12-12", "2026-12-30"],
    ["a gift bigger than all the pay", [...monthly, ["2026-10-12", 90000, "gift"]], "2026-12-12", "2026-12-30"],
    ["a reward every week", [...twice, ...rewards], "2026-12-11", "2026-12-15"],
    ["pay with another note each time, and two rewards", [...monthly.map(([d, p], i): [string, number, string] => [d, p, `batch ${i}`]), ["2026-11-10", 50, "reward"], ["2026-11-25", 50, "reward"]], "2026-12-12", "2026-12-30"],
    // Pay under another name is still pay, on the day it's due.
    ["pay under another name, the day after", [...twice, ["2026-12-15", 10000, "acme"]], "2026-12-16", "2026-12-30"],
    ["and twice in a row", [...twice, ["2026-12-14", 10000, "acme"], ["2026-12-29", 10000, "net pay"]], "2026-12-30", "2027-01-15"],
    ["the same by the month", [...monthly.map(([d, p]): [string, number] => [d.replace("30", "15"), p]), ["2026-12-15", 20000, "acme"]], "2026-12-16", "2027-01-15"],
    ["pay and 13th month on one line", [...twice, ["2026-12-15", 20000, "sweldo and 13th month"]], "2026-12-16", "2026-12-30"],
    ["pay with a bonus", [...twice, ["2026-12-15", 15000, "net pay with bonus"]], "2026-12-16", "2026-12-30"],
    ["13th month pay two days early", [...twice, ["2026-12-13", 10000, "13th month pay"]], "2026-12-14", "2026-12-15"],
    ["a small gift on payday", [...twice, ["2026-12-15", 500, "gift"]], "2026-12-16", "2026-12-17"],
    ["the date in the note", [["2026-09-29", 9000, "sweldo 29th"], ["2026-10-14", 9000, "sweldo 14th"], ["2026-10-29", 9000, "sweldo 29th"], ["2026-11-14", 9000, "sweldo 14th"], ["2026-11-29", 9000, "sweldo 29th"]], "2026-12-08", "2026-12-14"],
    // The biggest payments keep no rhythm, and a smaller source does.
    ["a weekly wage beside two commissions", [...wage, ["2026-10-14", 25000, "commission"], ["2026-11-20", 25000, "commission"]], "2026-12-09", "2026-12-14"],
    ["beside a scholarship", [...wage, ["2026-10-14", 110000, "scholarship"]], "2026-12-09", "2026-12-14"],
    ["and a commission since", [...wage, ["2026-10-14", 25000, "commission"], ["2026-12-08", 25000, "commission"]], "2026-12-09", "2026-12-14"],
    ["an allowance beside two commissions", [...["08", "09", "10", "11"].map((m): [string, number, string] => [`2026-${m}-15`, 6000, "allowance"]), ["2026-08-20", 20000, "commission"], ["2026-11-25", 20000, "commission"]], "2026-12-09", "2026-12-15"],
    ["projects, and a small reward every week", [...rewards, ["2026-09-03", 20000, "project"], ["2026-10-20", 30000, "project"], ["2026-11-01", 25000, "project"]], "2026-12-12", null],
    // Twice a month keeps two dates, and the shorter months take their last day.
    ["the 15th and 30th, in February", ["2026-12-15", "2026-12-30", "2027-01-15", "2027-01-30", "2027-02-15"].map((d) => [d, 10000]), "2027-02-20", "2027-02-28"],
    ["and after it", ["2026-12-15", "2026-12-30", "2027-01-15", "2027-01-30", "2027-02-15", "2027-02-28"].map((d) => [d, 10000]), "2027-03-20", "2027-03-30"],
    ["the 15th and 31st", ["2026-10-15", "2026-10-31", "2026-11-15", "2026-11-30", "2026-12-15"].map((d) => [d, 10000]), "2026-12-16", "2026-12-31"],
    ["paid early for a weekend", ["2026-09-30", "2026-10-15", "2026-10-30", "2026-11-13", "2026-11-27", "2026-12-15"].map((d) => [d, 10000]), "2026-12-16", "2026-12-30"],
    ["every two weeks keeps its weekday", ["2026-10-09", "2026-10-23", "2026-11-06", "2026-11-20", "2026-12-04"].map((d) => [d, 10000]), "2026-12-08", "2026-12-18"],
    ["nothing but bonuses", [["2026-10-30", 9000, "bonus"], ["2026-11-30", 9000, "bonus"]], "2026-12-12", null],
  ] // prettier-ignore
  for (const [what, list, today, next] of cases) assert.equal(paydays(got(...list), today)?.next ?? null, next, what)
  // The usual payment goes by the same ones, and a reward after pay isn't the last pay.
  const days = daily("2026-07-01", "2026-12-17", 300)
  const reward = Array.from({ length: 17 }, (_, i) => pay(shiftDay("2026-08-27", i * 7), 50, "reward"))
  const data = book([...days, ...payOn([15, 30], 10000, "2026-12-17"), ...reward], inHand("2026-12-17", 3000))
  assert.deepEqual([factsOf(data, "2026-12-17").pay!.usual, factsOf(data, "2026-12-17").pay!.last.date], [1000000, "2026-12-15"])
  assert.equal(kind(data, "2026-12-17", "cash-short")!.headline, "₱3,000 has to last until 30 Dec")
  // The day after pay that has another name, the money has to last until the next one as well.
  const said = payOn([15, 30], 10000, "2026-11-30")
  const other = book([...daily("2026-07-01", "2026-12-16", 300), ...said, pay("2026-12-15", 10000, "sweldo")], { planned: [bill("Rent", 2500, "2026-12-28")], ...inHand("2026-12-16", 3000) })
  assert.equal(kind(other, "2026-12-16", "cash-short")!.figure, 340000)
  assert.equal(afford(500, other, "2026-12-16").verdict, "no")
})

test("pay that's months away is what the money has to last to", () => {
  const paid = ["2026-07-10", "2026-09-08", "2026-11-07"].map((d) => pay(d, 40000, "project"))
  const data = book([...daily("2026-07-10", "2026-11-12", 300), ...paid], inHand("2026-11-12", 12000))
  assert.equal(kind(data, "2026-11-12", "cash-short")!.headline, "₱12,000 has to last until 6 Jan")
  assert.match(answer(data, "2026-11-12", "lasts")!.detail, /^It would run out around 23 December\. ₱210 a day/)
})

test("less than needs take is never the amount to hold to", () => {
  // Food is ₱500 a day whatever happens, and the budget leaves ₱406 a day.
  const data = book([...daily("2026-10-01", "2026-12-15", 500), ...daily("2026-12-01", "2026-12-15", 100, "movie", { category: "leisure" })], { budget: 1550000 })
  const card = kind(data, "2026-12-15", "budget-heading")!
  assert.deepEqual([card.headline, card.reason.slice(0, 27)], ["Needs alone take more than what's left", "It comes down to leisure. T"])
  assert.deepEqual(card.why.slice(-2), [["Left for each day after today", "₱400"], ["A day of needs costs you", "about ₱500"]]) // prettier-ignore
  assert.equal(dayLine(data, "2026-12-15", "2026-12-15").detail, "₱182 past it. ₱6,500 left in December")
})

test("Today and Insights go by the same day of needs, also for someone who shops once a week", () => {
  // Lunch is ₱120, and ₱900 of groceries every Saturday make a day of needs ₱249. ₱221 a day is left.
  const today = "2026-12-16"
  const weekly = Array.from({ length: 20 }, (_, i) => entry(shiftDay("2026-08-01", i * 7), 900, "palengke", { category: "groceries" }))
  const says = (budget: number, ...more: Entry[]) => {
    const data = book([...daily("2026-08-01", today, 120), ...weekly, entry(today, 150, "milktea"), ...more], { budget: budget * 100 })
    return [dayLine(data, today, today).detail, kind(data, today, "budget-heading")?.headline]
  }
  assert.deepEqual(says(7200), ["₱45 past it. ₱3,330 left in December", "Needs alone take more than what's left"])
  assert.deepEqual(says(7650), ["₱17 past it. ₱250 a day from tomorrow still works", "₱250 a day from tomorrow keeps you in budget"])
  // A hospital bill isn't what a day costs on either of them.
  assert.equal(says(27650, entry("2026-12-12", 20000, "hospital", { category: "health" }))[0], "₱17 past it. ₱250 a day from tomorrow still works")
  // In the first week nobody knows what a day needs, so no amount is said to work.
  const first = book([entry("2026-12-01", 200), entry("2026-12-02", 5000, "palengke", { category: "groceries" }), entry("2026-12-03", 250), entry("2026-12-04", 4000, "phone", { category: "shopping" })], { budget: 1000000 }) // prettier-ignore
  assert.equal(dayLine(first, "2026-12-04", "2026-12-04").detail, "₱3,838 past it. ₱550 left in December")
  const seventh = book([...daily("2026-12-04", "2026-12-10", 200), entry("2026-12-05", 7000, "palengke", { category: "groceries" })], { budget: 1000000 })
  assert.equal(kind(seventh, "2026-12-10", "budget-heading")!.headline, "₱1,600 left for 22 days")
})

test("a likely bill counts everywhere money is said to last, and it's called likely", () => {
  const today = "2026-12-16"
  const seen = [entry("2026-10-28", 8000, "rent", { category: "bills" }), entry("2026-11-28", 8000, "rent", { category: "bills" })]
  const entries = [...daily("2026-10-06", today, 300), ...payOn([15, 30], 12000, today, "2026-10-15"), ...seen]
  const budget = book(entries, { budget: 1600000 })
  const heading = kind(budget, today, "budget-heading")!
  // 4,800 spent, 8,000 of rent and 15 days: 16,000 leaves 213 a day.
  assert.equal(heading.reason, "They come to about ₱300 a day, and ₱210 is left for each. Leaving the rest for January keeps the gap small.")
  assert.equal(dayLine(budget, today, today).detail, "₱81 past it. ₱11,200 left in December, ₱8,000 of it for likely bills")
  assert.deepEqual([factsOf(budget, today).plan!.due, factsOf(budget, today).forecast.due], [800000, 800000])
  assert.deepEqual([afford(3000, budget, today).verdict, afford(4000, budget, today).verdict], ["tight", "no"])
  const cash = book(entries, inHand(today, 9000))
  const short = kind(cash, today, "cash-short")!
  assert.deepEqual([short.figure, short.action], [290000, null], "the list of bills doesn't have it yet, so there's no button to it")
  assert.ok(short.why.some(([label, value]) => label === "Likely bills until 30 Dec" && value === "₱8,000"))
  assert.equal(kind({ ...cash, ...inHand(today, 5000) }, today, "cash-short")!.headline, "₱5,000 won't cover Rent, likely ₱8,000")
  assert.match(answer(cash, today, "lasts")!.headline, /^Not/)
  assert.equal(afford(3000, cash, today).verdict, "no")
  assert.match(answer(cash, today, "save")!.sums.find(([l]) => l === "Free")![1], /^-₱2,900$/, "counted once")
  assert.equal(kind(cash, today, "payday"), undefined, "the warning says it better")
  const owing = entry("2026-11-01", 2000, "mama lent me", { income: true, category: "income", people: [{ name: "Mama", amount: 200000 }] })
  const first = kind(book([...entries, owing], inHand(today, 12000)), today, "payday")!
  assert.equal(first.reason, "₱8,000 of likely bills come before 30 Dec. After those, what's in hand is about ₱280 a day.")
  assert.ok(first.why.some(([label]) => label === "Rent, 28 Dec, likely"))
  // The same in what's coming, and in what a month has to pay.
  const both = { ...budget, planned: [bill("Netflix", 549, "2026-12-20")] }
  const [coming, fixed] = ["coming", "fixed"].map((id) => answer(both, today, id)!)
  assert.deepEqual([coming.headline, coming.detail, coming.sums[1]], ["₱25,647 of bills in 90 days", "The biggest is Rent, likely ₱8,000 on 28 Dec.", ["28 Dec Rent, likely", "₱8,000"]])
  assert.deepEqual([fixed.headline.slice(0, 14), fixed.sums], ["₱8,549 a month", [["Rent, likely", "₱8,000"], ["Netflix", "₱549"]]]) // prettier-ignore
  assert.equal(answer(budget, today, "coming")!.headline, "₱24,000 of likely bills in 90 days")
  assert.deepEqual(afford(700, both, today).sums, [
    ["Left in December's budget", "₱11,200"],
    ["Bills still to come", "-₱549"],
    ["Likely bills", "-₱8,000"],
    ["This", "-₱700"],
    ["Leaves, for 15 days", "₱130 a day"],
    ["A usual December day", "₱345"],
  ])
})

test("with no payday known, the bills right after the days looked at count too", () => {
  const today = "2026-12-20"
  const says = (pesos: number, ...planned: PlannedBill[]) => {
    const data = book([...daily("2026-10-01", today, 460), pay("2026-12-01", 30000, "project")], { planned, ...inHand(today, pesos) })
    const [lasts, save] = ["lasts", "save"].map((id) => questions(factsOf(data, today)).find((q) => q.id === id)!)
    return { ask: lasts.ask, lasts: [lasts.reply.headline, lasts.reply.detail], save: [save.reply.headline, save.reply.detail], free: save.reply.sums.at(-1)![1], can: afford(500, data, today) }
  }
  const rent = bill("Rent", 6500, "2027-01-05")
  const short = says(8800, rent)
  assert.equal(short.ask, "Will it last until 3 Jan?", "that's no payday")
  assert.deepEqual(short.lasts, ["Yes until 3 Jan, but not for Rent on 5 Jan", "Needs of about ₱460 a day leave ₱2,820 by then, and it takes ₱6,500. Tally can't tell yet when pay comes."])
  assert.deepEqual([...short.save, short.free], ["Not today, it's needed for the days ahead", "About ₱12,480 goes to bills and needs until 3 Jan and Rent on 5 Jan.", "-₱3,680"])
  assert.deepEqual([short.can.verdict, short.can.headline, short.can.detail], ["tight", "Yes, but then comes Rent on 5 Jan", "Needs until then leave about ₱2,320, and it takes ₱6,500."])
  const enough = says(20000, rent)
  assert.deepEqual(enough.lasts, ["Yes, ₱960 a day until 3 Jan", "Your needs come to about ₱460 a day, bills apart. Rent on 5 Jan is kept apart too. Tally can't tell yet when pay comes."])
  assert.deepEqual([enough.save[0], enough.can.verdict], ["About ₱3,750 is safe to put aside", "yes"])
  assert.equal(says(8800, rent, bill("Water", 400, "2027-01-08")).lasts[0], "Yes until 3 Jan, but not for 2 bills by 8 Jan")
  assert.equal(says(8800).lasts[0], "Yes, ₱620 a day until 3 Jan")
})

test("a bill right after an unknown payday is in every answer about a price, and most of all about a dear one", () => {
  const fun = (from: string, to: string, pesos: number, every: number) => daily(from, to, pesos, "shopee", { category: "shopping" }).filter((_, i) => i % every === 0)
  const said = (data: Data, today: string, pesos: number) => (({ verdict, headline, detail }) => [verdict, headline, detail])(afford(pesos, data, today))
  // ₱8,500 is there. 13 days of needs take ₱2,600, and the rent on the 5th takes ₱6,500.
  const today = "2026-12-20"
  const short = book([...daily("2026-09-01", today, 200), ...fun("2026-09-01", today, 800, 2)], { planned: [bill("Rent", 6500, "2027-01-05")], ...inHand(today, 8500) })
  const then = (left: string) => ["tight", "Yes, but then comes Rent on 5 Jan", `Needs until then leave about ${left}, and it takes ₱6,500.`]
  assert.deepEqual([said(short, today, 300), said(short, today, 1000), said(short, today, 5000)], [then("₱5,600"), then("₱4,900"), then("₱900")])
  assert.equal(said(short, today, 6000)[0], "no", "₱2,500 is less than those days need")
  assert.deepEqual(afford(1000, short, today).sums, [["In hand", "₱8,500"], ["This", "-₱1,000"], ["Leaves, for 13 days", "₱577 a day"], ["A day of needs", "₱200"], ["Rent, 5 Jan", "₱6,500"]]) // prettier-ignore
  // ₱18,000 less a chair and the rent leaves ₱2,500 for 13 days, and a usual one takes about ₱270.
  const january = "2027-01-06"
  const chair = book([...daily("2026-09-01", january, 130), ...fun("2026-09-01", january, 400, 3)], { planned: [bill("Rent", 4500, "2027-02-01")], ...inHand(january, 18000) })
  assert.deepEqual(said(chair, january, 11000), ["tight", "Yes, but the rest gets tight", "It works if the next 13 days stay near ₱192. Rent on 1 Feb is kept apart."])
  assert.deepEqual(said(chair, january, 3000), ["yes", "Yes, with room to spare", "Your usual days still fit after it. Rent on 1 Feb is kept apart."])
  assert.deepEqual(afford(11000, chair, january).sums.slice(1, 4), [["Rent, 1 Feb", "-₱4,500"], ["This", "-₱11,000"], ["Leaves, for 13 days", "₱192 a day"]]) // prettier-ignore
  // In the first week too, when nobody knows what a day needs.
  const first = book(daily("2026-12-17", today, 250), { planned: [bill("Rent", 6500, "2027-01-05")], ...inHand(today, 9000) })
  assert.deepEqual(said(first, today, 3000), ["tight", "Yes, but then comes Rent on 5 Jan", "This leaves ₱6,000 for it and the days until then, and it takes ₱6,500."])
  assert.deepEqual(said(first, today, 150), ["tight", "Yes, but it leaves ₱181 a day", "That's for 13 days. Rent on 5 Jan is kept apart. So far a day took about ₱250."])
})

test("without a payday it's two weeks on every day, so the 1st doesn't turn a yes into a no", () => {
  const spent = daily("2026-07-01", "2026-09-30", 650)
  const jobs = [pay("2026-07-09", 9000, "logo job"), pay("2026-08-20", 21000, "website"), pay("2026-09-12", 14000, "poster job")]
  const data = book([...spent, ...jobs], inHand("2026-09-30", 13500))
  for (const today of ["2026-09-30", "2026-10-01"]) {
    const f = factsOf(data, today)
    assert.deepEqual([f.ahead.payday, f.ahead.days], [null, 13])
    assert.match(answer(data, today, "lasts")!.headline, /^Yes/, today)
    assert.equal(kind(data, today, "cash-short"), undefined, today)
  }
})

test("on payday morning pay is due today, and it pays what's due today", () => {
  const data = book(
    [...daily("2026-07-01", "2026-11-29", 300), ...payOn([15, 30], 9000, "2026-11-29"), ...["2026-08-30", "2026-09-30", "2026-10-30"].map((d) => entry(d, 4500, "rent", { category: "bills" }))],
    inHand("2026-11-29", 700)
  )
  const [eve, morning, late] = ["2026-11-29", "2026-11-30", "2026-12-02"]
  assert.deepEqual([kind(data, eve, "cash-short"), kind(data, morning, "cash-short")], [undefined, undefined])
  assert.match(answer(data, morning, "lasts")!.detail, /^Pay is due today\./)
  assert.match(afford(5000, data, morning).detail, /^Pay is due today\./)
  assert.match(answer(data, eve, "lasts")!.detail, /^Pay usually comes tomorrow\./)
  // Two days on it hasn't come, and the rent waits for money that isn't there.
  assert.equal(kind(data, late, "cash-short")!.reason, "Bills and needs come to about ₱4,500 and pay was due on 30 Nov. Hold everything else.")
})

test("the smaller of what's in hand and the budget is the one to go by", () => {
  const data = (hand: number, budget: number) => book([...daily("2026-09-01", "2026-12-09", 300), ...payOn([15, 30], 9000, "2026-12-09")], { budget: budget * 100, ...inHand("2026-12-10", hand) })
  const today = "2026-12-10"
  const said = (d: Data) => [dayLine(d, today, today).amount, dayLine(d, today, today).detail, answer(d, today, "lasts")?.headline, answer(d, today, "lasts")?.detail]
  assert.deepEqual(said(data(20000, 11000)), ["₱370", "₱8,300 left in December", "Yes, until 15 Dec", "It could take ₱4,000 a day, and December's budget ₱370."])
  assert.deepEqual(said(data(1000, 40000)).slice(0, 2), ["₱200", "₱1,000 in hand until 15 Dec"])
  assert.equal(said(data(1000, 40000))[2], "Not even on needs alone")
})

test("what's left of today's needs isn't free, and a year isn't made of December's gifts", () => {
  const today = "2026-12-29"
  const eve = book([...daily("2026-09-01", "2026-12-28", 300), ...payOn([15, 30], 9000, today)], inHand(today, 350))
  assert.match(answer(eve, today, "save")!.headline, /^Not today/)
  const gifts = ["2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15", "2026-12-18", "2026-12-20", "2026-12-23"].map((d) => entry(d, 800, "gifts", { category: "shopping" }))
  assert.equal(kind(book([...daily("2026-09-01", today, 300), ...gifts]), today, "habit"), undefined)
  const shopee = gifts.map((g) => ({ ...g, id: `x${g.id}`, note: "shopee" }))
  assert.ok(kind(book([...daily("2026-09-01", today, 300), ...shopee]), today, "habit"))
})

test("the first of a weekly shop isn't a one-off, and rent paid early belongs to the next month", () => {
  const today = "2026-12-20"
  const shops = ["2026-12-03", "2026-12-10", "2026-12-17"].map((d) => entry(d, 2500, "groceries", { category: "groceries" }))
  const days = daily("2026-11-01", today, 150)
  assert.equal(answer(book([...days, ...shops]), today, "without"), undefined)
  assert.match(answer(book([...days, shops[0]]), today, "without")!.headline, /without Groceries$/)
  const rent = ["2026-08-02", "2026-09-02", "2026-10-02", "2026-10-30"].map((d) => entry(d, 6500, "rent", { category: "bills" }))
  const paid = book([...daily("2026-07-01", "2026-10-30", 300), ...rent], { budget: 1700000 })
  const card = kind(paid, "2026-10-30", "budget-over")!
  assert.deepEqual([card.headline, card.reason], ["It has November's rent in it", "You paid it early, on 30 Oct. That's ₱6,500 less to pay in November."])
})

test("a bill whose goal holds the money isn't warned about, and is logged from there", () => {
  const today = "2026-12-20"
  const goal: SavingGoal = { id: "g", name: "Tuition", amount: 1500000, again: "refill", at: 1 }
  const paid = ["2026-06-20", "2026-09-20"].flatMap((d) => [entry(shiftDay(d, -5), 15000, "", { category: "savings", goal: "g" }), entry(d, 15000, "tuition", { category: "bills", goal: "g" })])
  const says = (holds: number, name = "Tuition") => {
    const put = holds ? [entry("2026-12-05", holds, "", { category: "savings", goal: "g" })] : []
    const data = book([...daily("2026-05-01", today, 300), ...payOn([15, 30], 12000, today), ...paid, ...put], {
      goals: [{ ...goal, name }],
      planned: [bill("Tuition", 15000, "2026-06-20", { every: "quarter" })],
      budget: 1600000,
      ...inHand(today, 9000),
    })
    const due = kind(data, today, "bill-due")
    return [kind(data, today, "cash-short")?.headline, dayLine(data, today, today).detail, (due?.action!.do as { text: string } | undefined)?.text, due?.why.at(-1)]
  }
  assert.deepEqual(says(15000), [undefined, "₱10,000 left in December", "tuition 15000 from savings", ["Set aside for it already", "Yes, in its goal"]])
  assert.deepEqual(says(7000), [
    "₱9,000 has to last until 30 Dec",
    "₱170 past it. ₱9,000 in hand until 30 Dec, ₱8,000 of it for bills",
    "tuition 15000 from savings",
    ["Set aside for it already", "Yes, your daily amount leaves room"],
  ])
  assert.deepEqual(says(0).slice(0, 2), ["₱9,000 won't cover Tuition, ₱15,000", "₱9,000 in hand, and ₱15,000 of bills to come"])
  assert.equal(says(15000, "For school")[2], "tuition 15000 from for school")
})

test("the line that pays a shared bill says who owes the rest of it", () => {
  const rent = (people: Entry["people"]) => book(["2026-09-01", "2026-10-01", "2026-11-01"].map((d) => entry(d, 12000, "rent", { category: "bills", people })))
  const pays = (people: Entry["people"], day?: string) => {
    const data = rent(people)
    const text = payLine(billsOf(data, "2026-12-01")[0], data.entries, day)
    const read = readLine(text, { today: "2026-12-03", people: ["Ana", "Ben"].map((name) => ({ name, balance: 0 })) })
    assert.ok(read.kind === "entry" && read.draft.amount === 1200000 && read.draft.note === "rent", text)
    return [text, read.draft.people]
  }
  for (const [people, text] of [
    [[{ name: "Ben", amount: 600000 }], "rent 12000 split with ben"],
    [[{ name: "Ana", amount: 400000 }, { name: "Ben", amount: 400000 }], "rent 12000 split with ana, ben"],
    [[{ name: "Ana", amount: 300000 }, { name: "Ben", amount: 400000 }], "rent 12000 ana owes 3000 ben owes 4000"],
    [[{ name: "", amount: 600000 }], "rent 12000 split 2"],
  ] as const) assert.deepEqual(pays([...people]), [text, people]) // prettier-ignore
  assert.deepEqual(pays([{ name: "Ben", amount: 600000 }], "1 dec")[1], [{ name: "Ben", amount: 600000 }])
})

test("a bill that's split takes all of it from the cash, and your share from the budget", () => {
  const today = "2026-12-28"
  const half = [{ name: "Ben", amount: 600000 }]
  const months = ["08", "09", "10", "11", "12"]
  const entries = [
    ...daily("2026-08-01", today, 250),
    ...payOn([5], 22000, today, "2026-08-01"),
    ...months.map((m) => entry(`2026-${m}-01`, 12000, "rent", { category: "bills", people: half })),
    ...months.map((m) => pay(`2026-${m}-03`, 6000, "ben paid")).map((e) => ({ ...e, people: half })),
  ]
  const data = book(entries, inHand(today, 9000))
  assert.equal(kind(data, today, "cash-short")!.headline, "₱9,000 won't cover Rent, ₱12,000")
  assert.match(answer(data, today, "lasts")!.headline, /^Not/)
  const due = { ...data, entries: [...entries, ...daily("2026-12-29", "2026-12-31", 250)], ...inHand("2026-12-31", 30000) }
  assert.equal(kind(due, "2026-12-31", "bill-due")!.reason, "About ₱6,000 of ₱12,000 is yours, going by past payments. It isn't logged yet.")
  assert.deepEqual([factsOf(data, today).bills[0].amount, dueIn(factsOf(data, today).bills, "2027-01")[0].amount], [600000, 600000])
  // Whatever you added it as, the whole payment settles it.
  const thirds = ["Ana", "Ben"].map((name) => ({ name, amount: 500000 }))
  const planned = [bill("Rent", 15000, "2026-08-05")]
  const split = book([...daily("2026-08-01", "2026-12-16", 300), ...months.map((m) => entry(`2026-${m}-05`, 15000, "rent", { category: "bills", people: thirds }))], { planned, budget: 2000000 })
  assert.deepEqual([kind(split, "2026-12-16", "bill-due"), kind(split, "2026-12-16", "budget-heading")], [undefined, undefined])
})

test("a month that was given up after a few days doesn't make a usual one cheaper", () => {
  const data = book([...daily("2026-10-01", "2026-10-31", 500), ...daily("2026-11-01", "2026-11-03", 60), ...daily("2026-12-01", "2026-12-20", 500)], { budget: 500000 })
  assert.match(kind(data, "2026-12-20", "budget-over")!.reason, /^They usually come to about ₱15,500/)
  const asked = questions(factsOf(data, "2026-12-20")).map((q) => q.id)
  assert.ok(!asked.includes("changed") && !asked.includes("record"), String(asked))
})

test("a big bill ahead is spread over the paydays before it, less what's saved for it already", () => {
  const paid = ["2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30", "2026-12-15"].map((d) => pay(d, 15000))
  const planned = [{ id: "i", name: "Car insurance", amount: 1200000, category: "bills" as const, every: "year" as const, from: "2027-01-31", at: 1 }]
  const data = book([...daily("2026-10-01", "2026-12-20", 200), ...paid], { planned })
  const card = kind(data, "2026-12-20", "big-bill")!
  assert.deepEqual([card.headline, card.reason], ["Car insurance in 6 weeks: ₱12,000", "₱4,000 from each of the next 3 paydays covers it without a dent in that month."])
  // Money for it goes in a goal of its own, so it's never in another goal as well.
  const goal = { name: "Car insurance", amount: 1200000, by: "2027-01-31", again: "year" as const }
  assert.deepEqual(card.action, { label: "Make it a goal", do: { type: "goals", goal } })
  const own: SavingGoal = { id: "car", at: 1, ...goal }
  assert.equal(kind({ ...data, goals: [own] }, "2026-12-20", "big-bill"), undefined, "then the goal says it")
  const laptop: SavingGoal = { id: "goal", name: "Laptop", amount: 4500000, rest: true, at: 1 }
  const saved = entry("2026-12-02", 4000, "car insurance", { category: "savings" })
  assert.ok(!kind(book([...data.entries, saved], { planned, goals: [laptop] }), "2026-12-20", "big-bill")!.why.some(([label]) => label === "Set aside for it"), "the laptop holds that")
  // On payday it's the same offer, until there's the goal to put it in.
  const today = "2026-12-15"
  assert.deepEqual(kind(data, today, "payday")!.action, card.action)
  // The pay that just came is one of them, so what was said the day before is what each one takes.
  const asked = (date: string, ...more: Entry[]) => {
    const now = { ...data, goals: [own], entries: [...data.entries.filter((e) => e.date <= date), ...more] }
    return [kind({ ...now, goals: [] }, date, "big-bill")!.reason, (kind(now, date, "payday")?.action!.do as { text: string } | undefined)?.text]
  }
  assert.deepEqual(asked("2026-12-14"), ["₱3,000 from each of the next 4 paydays covers it without a dent in that month.", undefined])
  assert.deepEqual(asked(today), ["₱3,000 from this pay and each of the next 3 covers it without a dent in that month.", "save 3000 car insurance"])
  const once = (due: string) => kind({ ...data, planned: [{ ...planned[0], from: due }] }, "2026-12-20", "big-bill")!.reason
  assert.equal(once("2026-12-31"), "₱12,000 from the next payday covers it.", "one payday is a dent, whenever it is")
  // The bill's date sets the step, whatever the goal's own months ask, and what's in the goal comes off it.
  const later = "2026-12-30"
  const then = {
    ...data,
    entries: [...data.entries, ...daily("2026-12-21", later, 200), pay(later, 15000), entry("2026-12-21", 2000, "", { category: "savings", goal: "car" })],
    goals: [{ ...own, from: "2026-12-20" }],
  }
  const step = kind(then, later, "payday")!
  assert.deepEqual([step.headline, step.reason.slice(0, 14)], ["Payday: ₱3,350 for Car insurance", "₱10,000 to go."])
  // January asks for all of it, and that date isn't one to move. With a payday known, the card on payday says how much.
  const unpaid = (d: typeof then) => ({ ...d, entries: d.entries.filter((e) => !e.income) })
  const late = { ...then, goals: [{ ...own, from: "2026-11-01" }] }
  const behind = kind(unpaid(late), "2027-01-02", "goal")!
  assert.deepEqual([behind.reason, behind.action!.label], ["It was ₱4,000 when you began. The bill comes on 31 January.", "See the goal"])
  assert.doesNotMatch(String(kind(late, "2027-01-02", "goal")?.headline), /a month now/)
  const nextYear = unpaid({ ...then, goals: [{ ...own, from: "2026-08-01", by: "2027-12-10" }], planned: [{ ...planned[0], from: "2027-12-10" }] })
  assert.match(kind({ ...nextYear, entries: nextYear.entries.filter((e) => !e.goal) }, later, "goal")!.reason, /The bill comes on 10 December 2027\.$/)
  // One that comes four times a year and was paid from its goal starts the same goal again.
  const quarterly = { planned: [bill("Condo dues", 6000, "2026-12-01", { every: "quarter" })], goals: [{ id: "q", name: "Condo dues", amount: 600000, by: "2026-12-01", at: 1 }] }
  const paidIt = [entry("2026-10-16", 6000, "condo dues", { category: "savings", goal: "q" }), entry("2026-12-01", 6000, "condo dues", { category: "bills", goal: "q" })]
  const next = kind(book([...data.entries, ...paidIt], quarterly), "2026-12-20", "big-bill")!
  assert.deepEqual(next.action!.do, { type: "goals", id: "q", goal: { name: "Condo dues", amount: 600000, by: "2027-03-01" } })
  const some = kind(book([...data.entries, entry("2026-12-16", 6000, "car insurance", { category: "savings" })], { planned }), "2026-12-20", "big-bill")!
  assert.match(some.reason, /^₱2,000 from each of the next 3 paydays covers the rest of it/)
  assert.deepEqual((some.action!.do as { goal: GoalDraft }).goal.loose?.length, 1, "what was saved for it goes into the goal")
  assert.equal(kind(data, "2026-10-01", "big-bill"), undefined, "four months is soon enough")
})

/** The notebook as it is after the line a card writes is saved. */
function saved(data: Data, card: Card, today: string): Data {
  const read = readLine((card.action!.do as { text: string }).text, { today, savings: savingsOf(data, today) })
  return { ...data, entries: [...data.entries, { id: `s${++seq}`, date: today, createdAt: ++seq, ...(read.kind === "entry" ? read.draft : assert.fail(read.kind)) }] }
}

test("whoever does what every payday asks has the money on the date, and is never told it asks more", () => {
  /** From the first card about the bill to its date, doing all that's asked: what was promised, what each payday asked, what's there. */
  const follow = (days: number[], pesos: number, price: number, start: string, due: string) => {
    const all: Entry[] = [...daily("2026-06-01", due, 200)]
    for (let d = "2026-06-01"; d <= due; d = shiftDay(d, 1)) if (days.some((day) => dayInMonth(monthOf(d), day) === d)) all.push(pay(d, pesos))
    let data = book(all, { planned: [bill("Tuition", price, due, { every: "year" })], ...inHand(shiftDay(start, -1), 25000) })
    const asked: number[] = []
    let promised = ""
    for (let today = start; today <= due; today = shiftDay(today, 1)) {
      const now = { ...data, entries: data.entries.filter((e) => e.date <= today) }
      const all = cards(now, today)
      const card = (k: string) => all.find((c) => c.kind === k)
      const first = card("big-bill")
      if (first && !promised) {
        promised = first.reason
        data = { ...data, goals: [{ id: "t", at: 1, from: today, ...(first.action!.do as { goal: GoalDraft }).goal }] }
        continue
      }
      assert.doesNotMatch(String(card("goal")?.headline), /a month now/, today)
      const ask = card("payday")
      if (!ask) continue
      const next = saved(now, ask, today).entries.at(-1)!
      asked.push(next.amount / 100)
      data = { ...data, entries: [...data.entries, next] }
    }
    return [promised.replace(/ covers.*/, ""), asked, savingsOf(data, due).goals[0].saved / 100]
  }
  const cases: [string, Parameters<typeof follow>, ReturnType<typeof follow>][] = [
    ["five days after the last payday", [[15, 30], 12000, 12000, "2026-12-20", "2027-01-20"], ["₱6,000 from each of the next 2 paydays", [6000, 6000], 12000]],
    ["the day before the next one", [[15, 30], 12000, 12000, "2026-12-20", "2027-01-29"], ["₱6,000 from each of the next 2 paydays", [6000, 6000], 12000]],
    ["on a payday", [[5, 20], 15000, 18000, "2026-12-10", "2027-03-05"], ["₱3,000 from each of the next 6 paydays", [3000, 3000, 3000, 3000, 3000, 3000], 18000]],
    ["paid once a month, through a February", [[31], 25000, 12500, "2026-11-06", "2027-03-02"], ["₱3,150 from each of the next 4 paydays", [3150, 3150, 3100, 3100], 12500]],
    ["a price that doesn't come out even", [[15, 30], 12000, 7010, "2026-12-20", "2027-02-03"], ["₱2,350 from each of the next 3 paydays", [2350, 2350, 2310], 7010]],
  ]
  for (const [what, args, want] of cases) assert.deepEqual(follow(...args), want, what)
})

test("a goal's month is shared by the paydays left in it, and the last one before its date asks for the rest", () => {
  const goal: SavingGoal = { id: "trip", name: "Trip", amount: 600000, by: "2027-02-10", from: "2026-12-01", at: 1 }
  const asks = (today: string, days: number[], put: [date: string, pesos: number][] = [], more: Partial<SavingGoal> = {}) => {
    const savings = put.map(([d, p]) => entry(d, p, "", { category: "savings", goal: "trip" }))
    const pays = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"].flatMap((m) => days.map((d) => dayInMonth(m, d))).filter((d) => d <= today) // prettier-ignore
    return kind(book([...daily("2026-08-01", today, 200), ...pays.map((d) => pay(d, 15000)), ...savings], { goals: [{ ...goal, ...more }], ...inHand(today, 30000) }), today, "payday")!.headline
  }
  // ₱6,000 by 10 February is ₱3,000 in December and the same in January.
  assert.equal(asks("2026-12-05", [5, 20]), "Payday: ₱1,500 for Trip")
  assert.equal(asks("2026-12-20", [5, 20], [["2026-12-05", 1500]]), "Payday: ₱1,500 for Trip")
  assert.equal(asks("2026-12-20", [5, 20]), "Payday: ₱3,000 for Trip", "nothing went in on the 5th")
  // By 17 June is a month more than there are paydays on the 30th.
  assert.equal(asks("2027-01-30", [30], [["2026-12-30", 2000]], { by: "2027-02-17" }), "Payday: ₱4,000 for Trip")
})

test("a limit you set gets followed up", () => {
  const entries = [...daily("2026-10-01", "2026-12-20", 200), entry("2026-12-10", 2900, "shirts", { category: "shopping" })]
  const data = (extra: Entry[] = []) => setBudget(book([...entries, ...extra]), "2026-12", 2500000, { shopping: 300000 }, 1)
  assert.equal(kind(data(), "2026-12-20", "limit")!.headline, "₱100 left for shopping")
  const over = kind(data([entry("2026-12-19", 500, "socks", { category: "shopping" })]), "2026-12-20", "limit")!
  assert.deepEqual([over.group, over.headline], ["now", "Shopping is ₱400 past its limit"])
  assert.match(over.reason, /^12 days to go\. The budget itself still holds/)
  // ₱5,750 left and ₱6,000 of rent to come: nothing holds.
  const rent = ["08", "09", "10", "11"].map((m) => entry(`2026-${m}-28`, 6000, "rent", { category: "bills" }))
  const tight = setBudget(book([...daily("2026-08-01", "2026-12-16", 300), ...rent, entry("2026-12-15", 1950, "buffet")]), "2026-08", 1250000, { food: 450000 }, 1)
  assert.deepEqual([kind(tight, "2026-12-16", "limit")!.reason, kind(tight, "2026-12-16", "budget-heading")!.headline], ["16 days to go.", "Bills will use up what's left"])
  const january = { ...data(), entries: [...entries, ...daily("2026-12-21", "2027-01-03", 200)] }
  assert.equal(kind(january, "2027-01-03", "limits-kept")!.headline, "Shopping stayed inside")
  // Names that don't fit are counted, not cut in the middle of a word.
  const three = setBudget(january, "2026-12", 2500000, { shopping: 300000, food: 900000, health: 100000 }, 1)
  const ate = { ...three, entries: [...three.entries, entry("2026-12-03", 100, "vitamins", { category: "health" })] }
  assert.equal(kind(ate, "2027-01-03", "limits-kept")!.headline, "3 limits kept in December")
})

test("bills close together are said together, and only a late one is urgent", () => {
  const plan = (id: string, name: string, amount: number, from: string) => ({ id, name, amount: amount * 100, category: "bills" as const, every: "month" as const, from, at: 1 })
  const data = book(daily("2026-10-01", "2026-12-18", 200), { planned: [plan("a", "Globe", 999, "2026-12-19"), plan("b", "Spotify", 169, "2026-12-21")] })
  const card = kind(data, "2026-12-18", "bill-due")!
  assert.deepEqual([card.group, card.headline, card.reason], ["soon", "2 bills by 21 Dec, ₱1,168", "Globe tomorrow and Spotify on 21 Dec."])
  assert.equal(kind({ ...data, entries: [...data.entries, ...daily("2026-12-19", "2026-12-20", 200)] }, "2026-12-20", "bill-due")!.group, "now")
  // One that was never paid isn't usually paid by now.
  const late = (...paid: Entry[]) => kind(book([...daily("2026-10-01", "2026-12-20", 200), ...paid], { planned: [plan("a", "Globe", 999, "2026-11-19")] }), "2026-12-20", "bill-due")!.headline
  assert.deepEqual([late(), late(entry("2026-11-19", 999, "globe", { category: "bills" }))], ["Globe was due on 19 Dec", "Globe is usually paid by now"])
  // Whether the budget covers it can be said of this month's bills, and not of the next one's.
  const covers = (from: string, today: string) =>
    kind(book(daily("2026-10-01", today, 200), { budget: 1000000, planned: [plan("r", "Rent", 6000, from)] }), today, "bill-due")!.why.filter(([label]) => label.startsWith("Set aside"))
  assert.deepEqual(covers("2026-12-30", "2026-12-29"), [["Set aside for it", "No, the budget is ₱1,800 short of its bills"]])
  assert.deepEqual(covers("2027-01-01", "2026-12-30"), [])
  // Half the days are missing, so a missing payment is a question.
  const gappy = book([...daily("2026-10-01", "2026-12-20", 200).filter((_, i) => i % 2), entry("2026-11-19", 999, "globe", { category: "bills" })], {
    planned: [plan("a", "Globe", 999, "2026-11-19")],
  })
  const asked = kind(gappy, "2026-12-22", "bill-due")!
  assert.equal(asked.headline, "Was Globe paid?")
  const said = readLine((asked.action!.do as { text: string }).text, { today: "2026-12-22" })
  assert.ok(said.kind === "entry" && said.date === "2026-12-19" && said.draft.amount === 99900)
})

test("spending more than comes in, and money you owe, are said once as plain facts", () => {
  const months = ["2026-09", "2026-10", "2026-11"]
  const data = book([
    ...months.map((m) => pay(`${m}-15`, 10000)),
    ...daily("2026-09-01", "2026-12-10", 400),
    entry("2026-10-04", 5000, "mama lent me", { income: true, category: "income", people: [{ name: "Mama", amount: 500000 }] }),
  ])
  const gone = kind(data, "2026-12-10", "over-income")!
  assert.deepEqual([gone.headline, gone.action], ["₱6,400 more went out than came in", null])
  assert.match(gone.reason, /Tally sees little to cut, so what comes in is the part to look at\.$/, "it all went to lunch, and the question about it has no answer")
  const fun = { ...data, entries: [...data.entries, ...daily("2026-09-01", "2026-12-10", 50, "arcade", { category: "leisure" })] }
  assert.deepEqual([kind(fun, "2026-12-10", "over-income")!.action!.do, !!answer(fun, "2026-12-10", "trim")], [{ type: "ask", id: "trim" }, true])
  const owe = kind(data, "2026-12-10", "you-owe")!
  assert.equal(owe.headline, "You owe Mama ₱5,000")
  const line = readLine((owe.action!.do as { text: string }).text, { today: "2026-12-10", people: [{ name: "Mama", balance: -500000 }] })
  assert.ok(line.kind === "entry" && !line.draft.income && line.draft.people?.[0].name === "Mama")
})

test("a debt is open since the oldest part of it that's still owed", () => {
  const money = (name: string, date: string, pesos: number, income = false) =>
    entry(date, pesos, `${name} money`, { income, category: income ? "income" : "other", people: [{ name, amount: pesos * 100 }] })
  const says = (...list: Entry[]) => kind(book([...daily("2026-11-01", "2026-12-20", 100), ...list]), "2026-12-20", list[0].income ? "you-owe" : "owed")!.reason
  // What Ben gave back settled June and July.
  const rents = ["06", "07", "08", "09"].map((m) => money("Ben", `2026-${m}-01`, 6000))
  assert.match(says(...rents, money("Ben", "2026-09-10", 12000, true)), /^Open since 1 Aug\./)
  assert.match(says(...rents, money("Ben", "2026-09-10", 13000, true)), /^Open since 1 Aug\./, "a part of August is still open")
  assert.match(says(...rents), /^Open since 1 Jun\./)
  assert.match(says(money("Mama", "2026-06-01", 2000, true), money("Mama", "2026-07-01", 2000), money("Mama", "2026-10-01", 3000, true)), /^Open since 1 Oct\./)
})

test("money that just came in gets a share moved first, and never twice", () => {
  const data = book([...daily("2026-10-01", "2026-12-15", 200), pay("2026-10-15", 15000), pay("2026-11-15", 15000), pay("2026-12-15", 15000)])
  const card = kind(data, "2026-12-16", "payday")!
  const said = card.action!.do as { type: "write"; text: string }
  const line = readLine(said.text, { today: "2026-12-16" })
  assert.ok(line.kind === "entry" && line.draft.category === "savings" && line.draft.amount === 75000, said.text)
  const saved = { ...data, entries: [...data.entries, entry("2026-12-16", 750, "", { category: "savings" })] }
  assert.equal(kind(saved, "2026-12-16", "payday"), undefined)
})

test("what the next pay will be short of isn't free on this payday", () => {
  // Rent and power both fall after the 30th: that pay brings less than they and the days until the 15th take.
  const bills = { planned: [bill("Rent", 6500, "2026-12-31"), bill("Power", 2400, "2027-01-08")] }
  const life = (first: number, second: number) =>
    book([...daily("2026-09-20", "2026-12-15", 250), ...payOn([15], first, "2026-12-15", "2026-09-20"), ...payOn([30], second, "2026-12-15", "2026-09-20")], {
      ...bills,
      ...inHand("2026-12-15", 13000),
    })
  const even = factsOf(life(10000, 10000), "2026-12-15")
  // 8,900 of bills and 16 days of 250, out of 10,000.
  assert.ok(even.short >= 270000 && even.short <= 330000, `${even.short}`)
  const said = answer(life(10000, 10000), "2026-12-15", "save")!
  assert.ok(
    said.sums.some(([name, sum]) => /^Kept for after/.test(name) && sum === `₱${(even.short / 100).toLocaleString()}`),
    JSON.stringify(said.sums)
  )
  // The 30th that usually brings more carries them by itself.
  assert.equal(factsOf(life(8000, 14000), "2026-12-15").short, 0)
  assert.equal(factsOf({ ...life(10000, 10000), planned: [] }, "2026-12-15").short, 0)
  const tight = kind({ ...life(10000, 10000), ...inHand("2026-12-15", 8000) }, "2026-12-15", "payday")!
  assert.match(tight.headline, /^Keep ₱[\d,]+ of this pay for after 30 Dec$/)
})

test("lending apps are added up, and what's owed to them isn't left out", () => {
  const life = (extra: Partial<Data> = {}) =>
    book([...daily("2026-09-01", "2026-12-21", 210), ...payOn([15, 30], 9500, "2026-12-21", "2026-09-01")], {
      planned: [bill("GLoan", 1850, "2027-01-07"), bill("SPayLater", 1240, "2027-01-16")],
      ...extra,
    })
  const card = advise(factsOf(life(), "2026-12-21")).find((c) => c.kind === "loan-apps")!
  assert.deepEqual([card.headline, card.reason], ["₱3,090 a month goes to loan apps", "That's 16% of what comes in. Each one that ends frees its part, so a new one is worth holding off."])
  assert.equal(answer(life(), "2026-12-21", "owing")!.headline, "₱3,090 a month to 2 loan apps")
  // With an end set it's an installment like any other.
  const ends = life({ planned: [bill("GLoan", 1850, "2027-01-07", { times: 6 }), bill("SPayLater", 1240, "2027-01-16", { times: 3 })] })
  assert.equal(answer(ends, "2026-12-21", "owing")!.headline, "₱14,820 in all")
  assert.equal(kind(life({ planned: [bill("SSS loan", 1200, "2027-01-07"), bill("Rent", 5000, "2027-01-02")] }), "2026-12-21", "loan-apps"), undefined)
})

test("without a budget or a balance, the last pay says what can be afforded", () => {
  const student = (pesos: number) => {
    const entries = [
      ...daily("2026-10-05", "2026-12-08", 100),
      ...["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"].map((d) => pay(d, 1500, "allowance")),
    ]
    return afford(pesos, book(entries), "2026-12-08")
  }
  assert.equal(student(200).verdict, "yes")
  assert.equal(student(2000).headline, "Not from what's left of your pay")
  assert.equal(student(200).sums[0][0], "Left of your last pay")
})

test("blank days take their share in what can be afforded too, as they do on Today", () => {
  const life = daily("2026-10-01", "2026-12-14", 500)
  const data = book(life, { budget: 1700000 })
  const [name, cost] = afford(500, data, "2026-12-22").sums[1]
  assert.equal(name, "Blank days, likely")
  assert.match(cost, /^-₱3,\d00$/)
})

test("the first weeks have something true to say, and nothing they can't know", () => {
  const began = "2026-12-04"
  const life = (to: string, extra: Partial<Data> = {}) =>
    book([...daily(began, to, 300), ...daily(began, to, 60, "jeep", { category: "transport" }), entry("2026-12-05", 2400, "puregold", { category: "groceries" })], { budget: 2000000, ...extra })
  // What a week came to, once it's over, for three days.
  assert.equal(kind(life("2026-12-10"), "2026-12-10", "first-week"), undefined)
  const week = kind(life("2026-12-11"), "2026-12-11", "first-week")!
  assert.deepEqual([week.headline, week.reason], ["Your first week came to ₱4,920", "Groceries took the most, ₱2,400, then food."])
  assert.equal(kind(life("2026-12-14"), "2026-12-14", "first-week"), undefined)
  // Nobody has told Tally about a rent, so "under" would be a promise.
  const said = verdict(factsOf(life("2026-12-12"), "2026-12-12"))
  assert.match(said.headline, /^₱5,640 of ₱20,000 so far$/)
  assert.match(said.detail, /bills apart\. Rent or power Tally hasn't seen would come on top\.$/)
  assert.ok(!said.ahead, "the chart draws no end either")
  assert.equal(kind(life("2026-12-12"), "2026-12-12", "first-bills")?.action?.label, "Add a bill")
  const rent = { planned: [bill("Rent", 6500, "2026-12-28")] }
  assert.match(verdict(factsOf(life("2026-12-12", rent), "2026-12-12")).headline, /^Heading for/)
  assert.equal(kind(life("2026-12-12", rent), "2026-12-12", "first-bills"), undefined)
  // The first weekly shop isn't a one-off to think away.
  assert.equal(answer(life("2026-12-12"), "2026-12-12", "without"), undefined)
  // Without a budget the days so far say what one would come to.
  const start = kind(life("2026-12-16", { budget: 0 }), "2026-12-16", "no-budget")!
  assert.equal(start.reason, "Your days come to about ₱545, so a month is about ₱17,000. Bills come on top.")
  assert.deepEqual(start.action!.do, { type: "budget", amount: 1700000 })
})

test("without a budget, what's in hand says what's left for a day", () => {
  const data = book([entry("2026-12-10", 100)])
  assert.match(dayLine(data, "2026-12-10", "2026-12-10").main, /spent in December/)
  const known = dayLine({ ...data, ...inHand("2026-12-09", 5000) }, "2026-12-10", "2026-12-10")
  assert.equal(known.main, "left for today")
  assert.match(known.detail ?? "", /^₱5,000 in hand|₱4,900/)
})

test("with days missing there's never room to spare", () => {
  const all = daily("2026-10-01", "2026-12-15", 300)
  const gappy = all.filter((e, i) => e.date < "2026-11-10" || i % 3 !== 0)
  assert.match(afford(1500, book(all, { budget: 2500000 }), "2026-12-15").headline, /room to spare/)
  assert.equal(afford(1500, book(gappy, { budget: 2500000 }), "2026-12-15").headline, "Yes, going by what's left")
})

test("a day's average goes by the days there are", () => {
  const says = (from: string, today: string) => verdict(factsOf(book(daily(from, today, 209)), today)).detail
  assert.equal(says("2026-04-27", "2026-04-28"), "About ₱209 a day, bills apart.", "two days of April, not twenty-eight")
  assert.equal(says("2026-03-20", "2026-04-28"), "About ₱209 a day, bills apart.")
  const began = bookOf([entry("2026-04-27", 209)])
  assert.deepEqual([daysKept(began, "2026-04", "2026-06-10"), daysKept(began, "2026-05", "2026-06-10"), daysKept(began, "2026-06", "2026-06-10")], [4, 31, 10])
})

test("13th month pay: only for a salary, only in season, and quiet once it's logged", () => {
  const salary = ["2026-08", "2026-09", "2026-10", "2026-11"].flatMap((m) => [pay(`${m}-15`, 12000), pay(`${m}-28`, 12000)])
  const data = book([...daily("2026-08-01", "2026-12-26", 200), ...salary])
  assert.match(kind(data, "2026-12-10", "thirteenth")!.headline, /Decide/)
  const late = kind(data, "2026-12-26", "thirteenth")!
  assert.match(late.headline, /arrived/)
  assert.match(late.reason, /₱24,000 if you've worked there since January/, "a usual month, not a twelfth of the four that were logged")
  const all = Array.from({ length: 11 }, (_, i) => pay(`2026-${String(i + 1).padStart(2, "0")}-15`, i < 6 ? 12000 : 24000))
  const year = book([...daily("2026-01-02", "2026-12-26", 200), ...all])
  // Six months at 12,000 and six at 24,000, December and whatever else is still to come included.
  for (const day of ["2026-11-20", "2026-12-10", "2026-12-26"]) assert.match(kind(year, day, "thirteenth")!.reason, /about ₱18,000\.$/, day)
  assert.match(kind({ ...year, entries: [...year.entries, ...daily("2026-12-27", "2027-01-10", 200)] }, "2027-01-10", "thirteenth")!.headline, /arrived/, "still worth asking in January")
  assert.equal(kind(year, "2027-01-16", "thirteenth"), undefined)
  assert.equal(kind(data, "2026-10-30", "thirteenth"), undefined)
  // Begun on 28 November, half of November's pay is all it has of a month until December is over.
  const begun = (today: string) => kind(book([...daily("2026-11-28", today, 200), ...payOn([15, 30], 15000, today, "2026-11-28")]), today, "thirteenth")
  assert.equal(begun("2026-12-31"), undefined)
  assert.match(begun("2027-01-02")!.reason, /about ₱30,000 if you've worked there since January/)
  assert.equal(kind(book([...data.entries, pay("2026-12-20", 8000, "13th month")]), "2026-12-26", "thirteenth"), undefined)
  assert.equal(kind(book([...daily("2026-08-01", "2026-12-26", 200), pay("2026-11-15", 9000, "freelance")]), "2026-12-26", "thirteenth"), undefined)
})

test("someone who still owes you after two weeks", () => {
  const data = book([entry("2026-11-01", 2000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 200000 }] }), entry("2026-12-01", 100)])
  assert.match(kind(data, "2026-12-05", "owed")!.headline, /Ana still owes you ₱2,000/)
  assert.equal(kind(data, "2026-11-10", "owed"), undefined)
  // Seven lines are too many to list, and the rows still add up to what she owes.
  const more = Array.from({ length: 7 }, (_, i) => entry(shiftDay("2026-10-01", i), 100 * (i + 1), "lent ana", { category: "other", people: [{ name: "Ana", amount: 10000 * (i + 1) }] }))
  const { why, figure } = kind(book([...more, entry("2026-12-01", 100)]), "2026-12-05", "owed")!
  assert.deepEqual([why.length, why.at(-1), figure], [5, ["Before that", "+₱600"], 280000])
})

test("goals that hold more than there is list the ones that add up to it, and the way to put it right does", () => {
  const goals = ["Trip", "Car", "Phone"].map((name): SavingGoal => ({ id: name, name, amount: 2000000, at: 1, ...(name === "Phone" ? { done: "2026-10-01" } : {}) }))
  const put = (pesos: number, goal?: string, extra: Partial<Entry> = {}) => entry("2026-11-05", pesos, "", { category: "savings", ...(goal ? { goal } : {}), ...extra })
  const today = "2026-12-05"
  const says = (data: Data) => kind(data, today, "goals-short")
  const saved = [...daily("2026-11-01", today, 100), put(5000, "Trip"), put(5000, "Car")]
  const taken = put(4000, undefined, { income: true })
  const card = says(book([...saved, taken], { goals }))!
  assert.deepEqual([card.headline, card.reason], ["₱4,000 came out without saying from where", "Your goals add up to ₱4,000 more than there is. Pick the one it came from."])
  assert.deepEqual(
    card.why.map(([, value]) => value),
    ["₱5,000", "₱5,000"]
  )
  assert.deepEqual(card.action!.do, { type: "entry", id: taken.id })
  assert.equal(says(book([...saved, { ...taken, goal: "Car" }], { goals })), undefined, "picked, it fits again")
  /** What the goals hold, and what's for none, once the difference is moved. */
  const moved = (data: Data) => {
    const { do: way } = says(data)!.action!
    assert.equal(way.type, "loosen")
    const now = addEntries(data, way.type === "loosen" ? outOfGoal(way.id, way.amount, today, ["out", "back"], 2) : [])
    assert.equal(says(now), undefined)
    const { goals: held, free, total } = savingsOf(now, today)
    return [...held.filter((g) => !g.goal.done).map((g) => g.saved / 100), free / 100, total / 100]
  }
  // ₱1,000 of it was for no goal, so only the rest came out of one, and there's no line that says so.
  const part = book([...saved, put(1000, "Phone"), taken], { goals })
  assert.deepEqual([says(part)!.headline, says(part)!.action!.label], ["Your goals hold ₱3,000 too many", "Take it off Car"])
  assert.deepEqual(moved(part), [5000, 2000, 0, 7000])
  // Nor is it one goal's when none of them holds that much.
  assert.equal(says(book([...saved, put(5500, undefined, { income: true })], { goals }))!.action!.do.type, "loosen")
  // The same with a savings balance that's lower than the goals, whatever the goal is called.
  const checks = [{ id: "c", of: "savings" as const, date: today, at: 1e15, amount: 700000 }]
  for (const name of ["Car", "Savings", "Ipon", "Gown + shoes"]) {
    const less = book([...saved, taken], { goals: goals.map((g) => (g.id === "Car" ? { ...g, name } : g)), checks })
    assert.deepEqual([says(less)!.reason, says(less)!.action!.label], ["They add up to ₱10,000, and ₱7,000 is put aside. Take the difference out of the one that can wait.", `Take it off ${name}`])
    assert.deepEqual(moved(less), [5000, 2000, 0, 7000], name)
  }
  assert.equal(says(book([...daily("2026-11-01", today, 100), taken], { goals })), undefined, "with nothing in the goals there's nothing too many")
})

test("old lines that were loans can be put right in one tap", () => {
  const data = book([entry("2026-12-01", 3000, "ana borrowed", { category: "other" }), entry("2026-12-02", 500, "borrowed book fine", { category: "other" }), entry("2026-12-03", 100)])
  const card = kind(data, "2026-12-05", "lent-before")!
  assert.match(card.headline, /One old line/)
  assert.equal(card.action?.do.type, "loans")
  // Until then they aren't what a month costs either: a budget isn't worked out from money you get back.
  const month = book([...daily("2026-11-01", "2026-12-04", 200), entry("2026-11-10", 9000, "ana borrowed", { category: "other" })], { budget: 100000 })
  assert.deepEqual([factsOf(month, "2026-12-05").lastMonth, factsOf(markLoans(month, 99), "2026-12-05").lastMonth], [{ key: "2026-11", spent: 600000 }, { key: "2026-11", spent: 600000 }]) // prettier-ignore
  const fixed = markLoans(data, 99)
  assert.deepEqual(fixed.entries[0].people, [{ name: "Ana", amount: 300000 }])
  assert.equal(fixed.entries[1].people, undefined)
  assert.equal(kind(fixed, "2026-12-05", "lent-before"), undefined)
  assert.equal(markLoans(fixed, 100), fixed, "nothing left to do changes nothing")
})

test("lunch is never a habit to break, coffee can be", () => {
  const data = book([...daily("2026-11-01", "2026-12-20", 150, "lunch"), ...daily("2026-11-01", "2026-12-20", 160, "coffee")])
  assert.match(kind(data, "2026-12-20", "habit")!.headline, /^Coffee/)
  for (const meal of ["canteen", "office lunch", "tapsilog", "carinderia sa kanto"]) assert.equal(kind(book(daily("2026-11-01", "2026-12-20", 90, meal)), "2026-12-20", "habit"), undefined, meal)
})

test("what stays true for weeks takes turns, and never fills the screen for a month", () => {
  const data = book([...daily("2026-10-01", "2026-12-31", 150, "lunch"), ...daily("2026-10-01", "2026-12-31", 160, "coffee")], { budget: 1500000 })
  const shown = Array.from({ length: 30 }, (_, i) => shiftDay("2026-12-01", i)).map((day) => {
    const { top, more } = shortlist(cards({ ...data, entries: data.entries.filter((e) => e.date <= day) }, day), day)
    assert.ok(
      [...top, ...more].some((c) => c.kind === "habit"),
      "it stays under More"
    )
    return top.map((c) => c.kind)
  })
  const days = (k: string) => shown.filter((kinds) => kinds.includes(k)).length
  assert.ok(days("habit") >= 6 && days("habit") <= 12, `${days("habit")} of 30 days`)
})

test("a topic you switched off stays off, but not money running out", () => {
  const data = book(daily("2026-10-01", "2026-12-20", 300), {
    checks: [{ id: "c", of: "cash", date: "2026-12-20", at: 1e15, amount: 50000 }],
    muted: ["budget", "habits", "bills", "saving", "people"],
  })
  assert.deepEqual(
    cards(data, "2026-12-20").map((c) => c.kind),
    ["cash-short"]
  )
})

test("a gappy log says so, and forgotten days are never praised", () => {
  const data = book([...daily("2026-10-01", "2026-10-31", 200), entry("2026-12-01", 200), entry("2026-12-20", 200)], { budget: 900000 })
  assert.match(kind(data, "2026-12-20", "gaps")!.headline, /days have no entries/)
  assert.equal(kind(data, "2026-12-20", "calmer"), undefined)
  // Forgotten days can only add spending, so it never says a month is heading under.
  const half = book(
    daily("2026-10-01", "2026-12-20", 400).filter((_, i) => i % 5 < 3),
    { budget: 3000000 }
  )
  assert.match(verdict(factsOf(half, "2026-12-20")).headline, /logged so far$/)
})

test("Not useful hides a card, twice rests its kind, and never silences the safety ones", () => {
  const data = book([...daily("2026-11-01", "2026-12-20", 160, "coffee"), entry("2026-12-02", 9000, "shoes", { category: "shopping" })], { budget: 500000 })
  const habit = kind(data, "2026-12-20", "habit")!
  const no = (id: string, k: string, at = 0) => ({ id, kind: k, vote: -1 as const, at, features: {} })
  assert.equal(kind({ ...data, votes: [no(habit.id, "habit")] }, "2026-12-20", "habit"), undefined)
  assert.equal(kind({ ...data, votes: [no("a", "habit"), no("b", "habit")] }, "2026-12-20", "habit"), undefined)
  const over = kind(data, "2026-12-20", "budget-over")!
  assert.ok(kind({ ...data, votes: [no(over.id, "budget-over"), no("x", "budget-over")] }, "2026-12-20", "budget-over"))
})

test("can I afford it: the budget, the cash and the goal all get a say", () => {
  const entries = daily("2026-10-01", "2026-12-15", 300)
  const data = setBudget(book(entries), "2026-10", 1500000, undefined, 1)
  const f = factsOf(data, "2026-12-15")
  assert.equal(canAfford(100000, f).verdict, "yes")
  assert.equal(canAfford(3000000, f).verdict, "no")
  assert.equal(canAfford(100000, factsOf(book(entries), "2026-12-15")).verdict, "unknown")
  const broke = { ...data, checks: [{ id: "c", of: "cash" as const, date: "2026-12-15", at: 1e15, amount: 150000 }] }
  assert.deepEqual([canAfford(100000, factsOf(broke, "2026-12-15")).verdict, canAfford(100000, factsOf(broke, "2026-12-15")).headline], ["no", "Not from what's in hand"])
  // Lunch isn't something to save up for: the money is there, and the days after it get a little thinner.
  const near = setBudget(book(entries), "2026-10", 940000, undefined, 1)
  assert.deepEqual(
    [canAfford(15000, factsOf(near, "2026-12-15")).verdict, canAfford(15000, factsOf(near, "2026-12-15")).detail],
    ["tight", "It works if the next 16 days stay near ₱297."].map((x, i) => (i ? canAfford(15000, factsOf(near, "2026-12-15")).detail : x))
  )
  // The last day of a month, and a price past any budget: still an answer, never NaN.
  const spent = canAfford(15000, factsOf(setBudget(book(entries), "2026-10", 400000, undefined, 1), "2026-12-15"))
  assert.deepEqual([spent.headline, spent.detail], ["December's budget is used up already", "With this it would be ₱650 past it. A day still takes about ₱300 for needs."])
  for (const day of ["2026-12-31", "2026-12-01"]) assert.doesNotMatch(JSON.stringify(canAfford(99_999_999_900, factsOf(data, day))), /NaN|Infinity|null/)
})

test("can I afford it: a no when needs aren't covered, and no more yes than the notebook can back", () => {
  const paid = payOn([15, 30], 10000, "2026-12-31")
  const until = (today: string, pesos: number, ...more: Entry[]) => [...daily("2026-08-01", today, pesos), ...paid.filter((e) => e.date <= today), ...more]
  const fun = daily("2026-08-01", "2026-12-20", 100, "shopee", { category: "shopping" })
  const some = daily("2026-08-02", "2026-12-16", 300).filter((_, i) => i % 3 === 0)
  const dec = "2026-12-16"
  const shoes = entry("2026-12-10", 2500, "shoes", { category: "shopping" })
  const rents = ["2026-11-12", "2026-12-12"].map((d) => entry(d, 1000, "rent", { category: "bills" }))
  const cases: [what: string, data: Data, today: string, price: number, verdict: string, headline: string, detail: RegExp][] = [
    ["needs, with a tight budget", book(until("2026-12-20", 200, ...fun), { budget: 700000, ...inHand("2026-12-20", 1700) }), "2026-12-20", 100, "no", "Not from what's in hand", /around 30 Dec\. It fits better after that/],
    ["and without one", book(until("2026-12-20", 200, ...fun), inHand("2026-12-20", 1700)), "2026-12-20", 100, "no", "Not from what's in hand", /around 30 Dec/],
    ["pay comes tomorrow", book(until("2026-12-29", 300), inHand("2026-12-29", 600)), "2026-12-29", 350, "tight", "Yes, but the rest gets tight", /^It leaves ₱250 until pay comes tomorrow\.$/],
    ["one day in three logged", book([...some, ...paid.filter((e) => e.date <= dec)], inHand(dec, 3500)), dec, 1500, "tight", "Yes, going by what's left", /about ₱154 a day for 13 days/],
    ["the first day with a balance", book([entry("2026-12-01", 450)], inHand("2026-12-01", 4550)), "2026-12-01", 150, "tight", "Yes, but it leaves ₱338 a day", /^That's for 13 days\. So far a day took about ₱450\.$/],
    ["and more than there is", book([entry("2026-12-01", 450)], inHand("2026-12-01", 4550)), "2026-12-01", 5000, "no", "Not from what's in hand", /needed for the days ahead/],
    ["the first day", book([pay("2026-12-01", 5000, "allowance")], { budget: 1000000 }), "2026-12-01", 9900, "no", "Not in December", /fit January's budget better/],
    ["and something small then", book([pay("2026-12-01", 5000, "allowance")], { budget: 1000000 }), "2026-12-01", 150, "tight", "Yes, going by what's left", /about ₱328 a day for 30 days/],
    ["a lunch on the first day", book([entry("2026-12-10", 150)], inHand("2026-12-10", 4550)), "2026-12-10", 150, "tight", "Yes, going by what's left", /about ₱338 a day for 13 days/],
    ["half of what's there", book([entry("2026-12-10", 150)], inHand("2026-12-10", 4550)), "2026-12-10", 3000, "tight", "Yes, but it leaves ₱119 a day", /So far a day took about ₱150\.$/],
    ["nearly all of it", book([entry("2026-12-10", 150)], inHand("2026-12-10", 4550)), "2026-12-10", 4300, "no", "Not from what's in hand", /needed for the days ahead/],
    ["a lunch with next to nothing in hand", book([entry("2026-12-10", 150)], inHand("2026-12-10", 200)), "2026-12-10", 150, "tight", "Yes, but it leaves ₱4 a day", /^That's for 13 days/],
    ["the last day of a first week", book(daily("2026-12-28", "2026-12-31", 200), { budget: 200000 }), "2026-12-31", 1150, "tight", "Yes, going by what's left", /about ₱50 for the rest of today/],
    ["December runs higher", book(until(dec, 300), { budget: 1000000 }), dec, 700, "tight", "Yes, but the rest gets tight", /near ₱300/],
    ["more than any month has", book(until(dec, 300), { budget: 1200000 }), dec, 12500, "no", "Not in December", /more than a month's budget can take/],
    ["next month's has room", book(until(dec, 100, shoes), { budget: 500000 }), dec, 1600, "no", "Not in December", /fit January's budget better/],
    ["unless a likely rent takes it", book(until(dec, 100, shoes, ...rents), { budget: 600000 }), dec, 2000, "no", "Not in December", /^January's usual days leave no room for it either/],
    ["which leaves this much", book(until(dec, 100, shoes, ...rents), { budget: 600000 }), dec, 1800, "no", "Not in December", /fit January's budget better/],
    ["or a goal that's kept back", book(until(dec, 100, shoes), { budget: 500000, goals: [{ id: "g", name: "Trip", amount: 300000, each: 50000, first: true, from: "2027-01-01", at: 1 }] }), dec, 1600, "no", "Not in December", /^January's usual days/],
    ["lunch, with next to nothing left", book(daily("2026-10-01", "2026-12-20", 300), { budget: 610000 }), "2026-12-20", 150, "no", "Not in December", /^₱100 is left for the 12 days to go\.$/],
    ["and with a bill to come", book(daily("2026-10-01", "2026-12-20", 300), { budget: 700000, planned: [bill("Water", 900, "2026-12-28")] }), "2026-12-20", 150, "no", "Not in December", /^₱100 is left for the 12 days to go, bills apart\.$/],
    ["the last day of the month", book(until("2026-12-31", 300), { budget: 1000000 }), "2026-12-31", 600, "tight", "Yes, but the rest gets tight", /^It leaves ₱100 for the rest of today\.$/],
    ["and more than that", book(until("2026-12-31", 300), { budget: 1000000 }), "2026-12-31", 800, "no", "Not in December", /^₱700 is left for today\.$/],
    // The pay of the 30th is ₱10,000. Rent and 16 days of needs leave ₱1,200 of it, and there's ₱100 to spare before.
    ["what the next pay can take", book(until("2026-12-20", 300), { planned: [bill("Rent", 4000, "2027-01-05")], ...inHand("2026-12-20", 2800) }), "2026-12-20", 1200, "no", "Not from what's in hand", /around 30 Dec\. It fits better after that/],
    ["and what it can't", book(until("2026-12-20", 300), { planned: [bill("Rent", 4000, "2027-01-05")], ...inHand("2026-12-20", 2800) }), "2026-12-20", 7000, "no", "Not from what's in hand", /^It's more than one pay leaves after bills and needs/],
    // Rent and pay both come on the 30th: ₱750 is left by then, and that pay leaves ₱3,000 of it up to the 29th after.
    ["a bill of the payday after it isn't this pay's", book([...daily("2026-07-01", "2026-11-14", 150), ...payOn([30], 12000, "2026-11-14")], { planned: [bill("Rent", 4500, "2026-11-30")], ...inHand("2026-11-14", 3000) }), "2026-11-14", 3700, "no", "Not from what's in hand", /around 30 Nov\. It fits better after that/],
    ["and a bit more than that", book([...daily("2026-07-01", "2026-11-14", 150), ...payOn([30], 12000, "2026-11-14")], { planned: [bill("Rent", 4500, "2026-11-30")], ...inHand("2026-11-14", 3000) }), "2026-11-14", 3800, "no", "Not from what's in hand", /^It's more than one pay leaves/],
    // Needs take more than the pay does. A day's spending can wait for it, and a week's doesn't fit after it either.
    ["with nothing left of any pay", book(until("2026-12-26", 600), { planned: [bill("Rent", 3000, "2027-01-01")], ...inHand("2026-12-26", 2000) }), "2026-12-26", 4000, "no", "Not from what's in hand", /^It's more than one pay leaves/],
    ["and a day's spending", book(until("2026-12-26", 600), { planned: [bill("Rent", 3000, "2027-01-01")], ...inHand("2026-12-26", 2000) }), "2026-12-26", 600, "no", "Not from what's in hand", /It fits better after that/],
    ["nothing left but the bills", book(until(dec, 300), { budget: 1000000, planned: [bill("Rent", 6000, "2026-12-28")] }), dec, 100, "no", "Bills take what's left of December's budget", /₱900 past it, bills to come included/],
  ] // prettier-ignore
  for (const [what, data, today, price, verdict, headline, detail] of cases) {
    const said = afford(price, data, today)
    assert.deepEqual([said.verdict, said.headline], [verdict, headline], `${what}: ${said.detail}`)
    assert.match(said.detail, detail, what)
  }
  assert.deepEqual(
    afford(700, cases.find(([what]) => what === "December runs higher")![1], dec).sums.filter(([label]) => label.includes("day")),
    [
      ["Leaves, for 15 days", "₱300 a day"],
      ["A usual December day", "₱345"],
    ]
  )
  // Early in a month one buy moves the forecast, so a yes would be taken back as soon as it's logged.
  const early = book([...daily("2026-10-01", "2027-01-02", 200)], { budget: 700000 })
  assert.deepEqual([afford(400, early, "2027-01-02").verdict, afford(40, early, "2027-01-02").verdict], ["tight", "yes"])
  assert.ok(kind({ ...early, entries: [...early.entries, entry("2027-01-02", 400, "cap", { category: "shopping" })] }, "2027-01-02", "budget-heading"))
  // Something dearer only counts once, and still isn't answered better than the cap.
  assert.equal(afford(510, early, "2027-01-02").verdict, "tight")
})

test("nobody is told money is safe from days that weren't logged, or before a day of needs is known", () => {
  const paid = payOn([15, 30], 10000, "2026-12-16")
  const some = daily("2026-08-02", "2026-12-16", 300).filter((_, i) => i % 3 === 0)
  const says = (pesos: number) => {
    const data = book([...some, ...paid], inHand("2026-12-16", pesos))
    return [answer(data, "2026-12-16", "lasts")?.headline, answer(data, "2026-12-16", "save")?.headline, !!kind(data, "2026-12-16", "cash-short")]
  }
  assert.deepEqual(says(3500), [undefined, undefined, false])
  assert.deepEqual(says(500), ["Not even on needs alone", "Not today, it's needed until pay", true], "too little for even the logged needs is worth a warning")
  const third = book([entry("2026-12-14", 120), pay("2026-12-15", 9000), entry("2026-12-16", 90)], inHand("2026-12-16", 5000))
  assert.deepEqual([kind(third, "2026-12-16", "payday"), answer(third, "2026-12-16", "save")], [undefined, undefined])
  // A cushion isn't asked for either, once this month has gaps.
  const cushion = (kept: number) => {
    const days = daily("2026-08-02", "2026-12-29", 900).filter((e, i) => i % 10 < (e.date < "2026-12-01" ? 6 : kept))
    return kind(book([...days, ...payOn([15, 30], 20000, "2026-12-29")], inHand("2026-12-29", 5000)), "2026-12-29", "cushion")
  }
  assert.deepEqual([!!cushion(6), !!cushion(3)], [true, false])
})

test("with nothing in hand the day before pay, it isn't a yes", () => {
  const today = "2026-12-29"
  const says = (pesos: number, id: string) => answer(book([...daily("2026-07-01", today, 300), ...payOn([15, 30], 12000, today)], inHand(today, pesos)), today, id)!
  assert.deepEqual([says(0, "lasts").headline, says(0, "lasts").detail], ["₱0 is left until 30 Dec", "Pay usually comes tomorrow. A day of needs takes about ₱300."])
  assert.deepEqual([says(0, "save").detail, says(50, "save").detail], ["Nothing is left until 30 Dec.", "₱50 is all there is until 30 Dec."])
  assert.equal(says(50, "lasts").headline, "Yes, with ₱50 for today")
})

test("where the last pay went, also when all of it did", () => {
  const today = "2026-12-28"
  const says = (...more: Entry[]) => {
    const { headline, detail } = answer(book([...daily("2026-07-01", today, 300), ...payOn([15, 30], 12000, today), ...more]), today, "last-pay")!
    return [headline, detail]
  }
  assert.deepEqual(says(), ["₱4,200 of ₱12,000 so far", "₱1,200 went in the first 4 days. Most was food."])
  assert.equal(says(entry("2026-12-20", 8100, "phone", { category: "shopping" }))[0], "All ₱12,000 of it, and ₱300 more")
  assert.equal(says(entry("2026-12-20", 7800, "phone", { category: "shopping" }))[0], "All ₱12,000 of it")
})

test("what's left of the last pay is less what was saved from it, or lent", () => {
  const today = "2026-12-18"
  const entries = [...daily("2026-07-01", today, 300), ...payOn([15, 30], 15000, today)]
  const free = (...more: Entry[]) => answer(book([...entries, ...more]), today, "save")!.headline
  assert.equal(free(), "About ₱5,250 is safe to put aside")
  assert.equal(free(entry("2026-12-15", 9000, "", { category: "savings" })), "About ₱750 is safe to put aside")
  assert.equal(free(entry("2026-12-15", 9000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 900000 }] })), "About ₱750 is safe to put aside")
})

test("bills are blamed only when they're more than there is", () => {
  const today = "2026-12-16"
  const days = [...daily("2026-08-01", today, 300), ...payOn([15, 30], 10000, today)]
  const left = kind(book([...days, entry("2026-12-10", 2080, "toys", { category: "other" })], { budget: 700000 }), today, "budget-heading")!
  assert.deepEqual([left.headline, /bill/i.test(JSON.stringify(left))], ["₱120 left for 16 days", false])
  assert.match(answer(book(days, inHand(today, 60)), today, "lasts")!.detail, /It isn't enough for the days until then\.$/)
  const rent = { planned: [bill("Rent", 8000, "2026-12-20")] }
  assert.match(answer(book(days, { ...rent, ...inHand(today, 5000) }), today, "lasts")!.detail, /The bills alone need more than that\.$/)
  // ₱10,000 came in, ₱600 of it is spent, and Mama is owed, so the bills come first.
  const owing = entry("2026-12-01", 2000, "mama lent me", { income: true, category: "income", people: [{ name: "Mama", amount: 200000 }] })
  const payday = (pesos: number) => kind(book([...days, owing], { planned: [bill("Rent", pesos, "2026-12-20")] }), today, "payday")!.reason
  assert.equal(payday(9380), "₱9,380 of bills come before 30 Dec. After those, what's left of this pay is ₱20 until then.")
  assert.equal(payday(9500), "₱9,500 of bills come before 30 Dec, more than what's left of this pay.")
  const spread = (extra: Partial<Data>) => ((c) => [c.headline, c.reason])(kind(book([...days, owing], extra), today, "payday")!)
  assert.deepEqual(spread({}), ["₱9,400 until 30 Dec", "Spread out, that's about ₱670 a day."])
  assert.deepEqual(spread(inHand(today, 7000)), ["₱7,000 until 30 Dec", "Spread out, that's about ₱500 a day."])
})

test("savings from before Tally count for how long you could go without pay", () => {
  const goals: SavingGoal[] = [{ id: "goal", name: "Rainy day", amount: 6000000, rest: true, start: 5000000, at: 1 }]
  const data = book([...daily("2026-08-01", "2026-12-12", 300), ...payOn([15, 30], 10000, "2026-12-12")], { goals, ...inHand("2026-12-12", 3000) })
  assert.equal(answer(data, "2026-12-12", "runway")!.headline, "About 5.5 months")
  // Once that goal is finished its money is a cushion again, and it's still all there.
  assert.equal(kind({ ...data, goals: [{ ...goals[0], done: "2026-12-12" }] }, "2026-12-12", "cushion"), undefined, "₱50,000 covers three months")
})

test("what you still owe ends when its last payment falls", () => {
  const phone = (paid: string[]) => paid.map((d) => entry(d, 2000, "phone", { category: "shopping" }))
  const says = (today: string, planned: PlannedBill[], paid: Entry[] = []) => answer(book([...daily("2026-10-01", today, 300), ...paid], { planned }), today, "owing")!.detail
  const four = bill("Phone", 2000, "2026-11-05", { times: 4, category: "shopping" })
  assert.equal(says("2026-12-16", [four], phone(["2026-11-05", "2026-12-05"])), "Phone ends last, around February 2027.")
  assert.equal(says("2026-12-16", [bill("GLoan", 1500, "2026-10-20", { times: 6 })]), "GLoan ends last, around March 2027.", "one that's late doesn't end later")
  const weekly = bill("Paluwagan", 500, "2026-12-02", { times: 20, every: "week" })
  assert.equal(says("2026-12-16", [four, weekly], phone(["2026-11-05", "2026-12-05"])), "Paluwagan ends last, around April 2027.", "by the date, not by how many are left")
})

test("an installment is nothing to spend less on", () => {
  const today = "2026-12-16"
  const phone = [entry("2026-11-05", 2000, "phone", { category: "shopping" }), entry("2026-12-05", 2000, "phone", { category: "shopping" })]
  const days = daily("2026-08-01", today, 300)
  const planned = [bill("Phone", 2000, "2026-11-05", { times: 4, category: "shopping" })]
  const says = (data: Data) => [answer(data, today, "trim")?.headline, kind(data, today, "above-usual")?.headline]
  assert.equal(says(book([...days, ...phone]))[1], "Shopping is ₱2,000 above your usual")
  assert.deepEqual(says(book([...days, ...phone], { planned })), [undefined, undefined])
  const shoes = says(book([...days, ...phone, entry("2026-12-10", 700, "shoes", { category: "shopping" })], { planned }))[1]
  assert.equal(shoes, "Shopping is ₱700 above your usual", "what else was bought still counts")
  // Nor is it what a month comes down to, over budget or below it.
  const budget = (data: Data, pesos: number) => ({ ...data, budget: pesos * 100 })
  const heading = kind(budget(book([...days, ...phone], { planned }), 10000), today, "budget-heading")!
  assert.match(heading.reason, /^They come to about ₱300 a day, and ₱210 is left for each\./)
  const both = budget(book([...days, ...phone, entry("2026-12-10", 700, "shoes", { category: "shopping" })], { planned }), 7000)
  assert.equal(kind(both, today, "budget-over")!.reason, "That's ₱700 above your usual by this day of the month, mostly Shoes.")
  const young = budget(book([...daily("2026-12-01", today, 100), phone[1]], { planned: [bill("Phone", 2000, "2026-12-05", { times: 4, category: "shopping" })] }), 3500)
  assert.equal(kind(young, today, "budget-over")!.headline, "Start with food", "nor in the first month")
  // One that's over was still owed then: it's no surprise, and the month after it isn't a cheaper one.
  const paid = [...["07", "08", "09", "10", "11"].map((m) => entry(`2026-${m}-05`, 2000, "phone", { category: "shopping" })), ...daily("2026-07-01", "2027-01-20", 300)]
  const over = (extra: Partial<Data>, date: string) => {
    const now = book(paid.filter((e) => e.date <= date), extra) // prettier-ignore
    return [!!kind(now, date, "calmer"), !!answer(now, date, "surprises"), factsOf(now, date).odd.length]
  }
  const five = { planned: [bill("Phone", 2000, "2026-07-05", { times: 5, category: "shopping" })] }
  assert.deepEqual([over(five, "2027-01-20"), over(five, "2026-12-20")], [[false, false, 0], [false, false, 0]]) // prettier-ignore
  assert.equal(over({}, "2026-12-20")[0], true, "without the plan it's a month that got cheaper")
  // What else is bought from the same shop isn't a payment, so it counts the same in every month.
  const same = [...["06", "07", "08", "09", "10", "11", "12"].map((m) => entry(`2026-${m}-08`, 1500, "lazada", { category: "shopping" })), ...daily("2026-06-01", today, 200)]
  const three = ["08", "09", "10"].map((m) => entry(`2026-${m}-10`, 600, "lazada", { category: "shopping" }))
  const shop = book([...same, ...three], { planned: [bill("Lazada", 600, "2026-08-10", { times: 3, category: "shopping" })] })
  assert.deepEqual([kind(shop, today, "above-usual"), kind(shop, today, "calmer")], [undefined, undefined])
  assert.deepEqual(factsOf(shop, today).forecast.rate, factsOf(book(same), today).forecast.rate, "and in the forecast as if there never was an installment")
  // One that waits to be logged isn't a month that got cheaper.
  const waiting = [...["08", "09", "10", "11"].map((m) => entry(`2026-${m}-05`, 2000, "phone", { category: "shopping" })), ...days]
  const six = { planned: [bill("Phone", 2000, "2026-08-05", { times: 6, category: "shopping" })] }
  assert.deepEqual([kind(book(waiting, six), today, "calmer"), kind(book(waiting), today, "calmer")?.headline], [undefined, "Shopping is ₱2,000 below your usual"])
})

test("what took a category up is what rose, not what's big every month", () => {
  const today = "2026-12-20"
  const months = ["09", "10", "11", "12"]
  const days = daily("2026-09-01", today, 300)
  const loan = months.map((m) => entry(`2026-${m}-10`, 18000, "mortgage", { category: "bills" }))
  const yearly = entry("2026-12-14", 13500, "car insurance", { category: "bills" })
  const planned = [bill("Mortgage", 18000, "2026-09-10"), bill("Car insurance", 13500, "2026-12-14", { every: "year" })]
  assert.match(kind(book([...days, ...loan, yearly], { planned, budget: 3000000 }), today, "budget-over")!.reason, /₱13,500 above your usual by this day of the month, mostly Car insurance\.$/)
  const treats = [
    ...days,
    ...months.flatMap((m) => ["05", "11", "18"].map((d) => entry(`2026-${m}-${d}`, 400, "coffee beans", { category: "shopping" }))),
    entry("2026-12-12", 900, "shoes", { category: "shopping" }),
    entry("2026-12-19", 250, "socks", { category: "shopping" }),
  ]
  assert.equal(kind(book(treats), today, "above-usual")!.reason, "Mostly Shoes and Socks, next to the same days of your last months.")
})

test("something unusual nearly every month is a cost, with a goal of its own when another takes the rest", () => {
  const today = "2026-12-03"
  const shoes = ["08-14", "09-18", "10-23", "11-27"].map((d) => entry(`2026-${d}`, 2500, "shoes", { category: "shopping" }))
  const says = (goals: SavingGoal[], ...more: Entry[]) => kind(book([...daily("2026-07-01", today, 250), ...shoes, ...more], { goals }), today, "surprises")
  assert.equal(says([])!.reason, "Lately Shoes. Something like it comes up nearly every month.")
  const write = { type: "write", text: "save 2500 surprises" }
  assert.deepEqual(says([])!.action!.do, write)
  const laptop: SavingGoal = { id: "goal", name: "Laptop", amount: 900000, rest: true, at: 1 }
  assert.deepEqual(says([laptop])!.action, { label: "Make it a goal", do: { type: "goals", goal: { name: "Surprises", amount: 0, each: 250000 } } })
  const own: SavingGoal = { id: "s", name: "Surprises", amount: 0, each: 250000, at: 1 }
  assert.deepEqual(says([laptop, own])!.action!.do, write, "it's there now, so the line goes into it")
  assert.equal(says([laptop, own], entry("2026-12-02", 2500, "surprises", { category: "savings", goal: "s" })), undefined, "once a month")
})

test("a cushion that would take years isn't asked for", () => {
  const says = (income: number) => kind(book([...daily("2026-08-01", "2026-12-20", 300), ...payOn([15, 30], income, "2026-12-20")]), "2026-12-20", "cushion")
  assert.deepEqual([says(4650), says(4900)?.action!.label], [undefined, "Save ₱90"]) // prettier-ignore
})

test("a goal that's reached offers to buy it, unless it's a fund or bought already", () => {
  const today = "2026-12-13"
  const goal = (id: string, name: string, extra: Partial<SavingGoal>): SavingGoal => ({ id, name, amount: 2000000, at: 1, ...extra })
  const full = (id: string) => ["08", "09", "10", "11"].map((m) => entry(`2026-${m}-15`, 5000, "", { category: "savings", goal: id }))
  const says = (goals: SavingGoal[], ...more: Entry[]) => kind(book([...daily("2026-08-01", today, 200), ...full("f"), ...more], { goals }), today, "goal")?.headline
  const passed = goal("trip", "Baguio trip", { by: "2026-12-01", from: "2026-08-01" })
  assert.equal(says([goal("f", "Laptop", {})]), "Laptop is all there")
  assert.equal(says([goal("f", "Emergency fund", { again: "refill" })]), undefined)
  assert.equal(says([goal("f", "Laptop", {}), passed]), "Baguio trip: ₱20,000 to go", "a date that passed isn't hidden behind it")
  const bought = entry("2026-12-12", 20000, "laptop", { category: "shopping", goal: "f" })
  assert.equal(says([goal("f", "Laptop", {})], bought), undefined)
  // A bag bought from it isn't the laptop, and neither is a hospital bill that savings paid.
  const card = (...more: Entry[]) => kind(book([...daily("2026-08-01", today, 200), ...full("f"), ...more], { goals: [goal("f", "Laptop", { rest: true })] }), today, "goal")!
  const bag = card(entry("2026-12-08", 500, "laptop bag", { category: "shopping", goal: "f" }))
  assert.deepEqual([bag.headline, bag.action!.do, bag.why], ["Laptop is all there", { type: "write", text: "laptop 19500 from savings" }, [["Put aside", "₱19,500 of ₱20,000"], ["Used so far", "₱500"]]]) // prettier-ignore
  const hospital = (pesos: number) => card(entry("2026-12-08", pesos, "hospital", { category: "health", goal: "" }), entry("2026-12-09", 5000, "", { category: "savings" }))
  assert.deepEqual([hospital(5000).headline, hospital(12000).headline], ["Laptop is all there", "Laptop: ₱7,000 to go"])
  // Nothing more is asked for it either.
  const paid = book([...daily("2026-08-01", today, 200), ...payOn([12, 27], 15000, today, "2026-08-01"), ...full("f"), bought], { goals: [goal("f", "Laptop", { rest: true })] })
  assert.doesNotMatch(JSON.stringify([kind(paid, today, "payday"), answer(paid, today, "goal")]), /Laptop/)
})

test("last month's forecast is held to what it said then", () => {
  const days = [...daily("2026-11-01", "2026-12-10", 300), ...daily("2026-11-01", "2026-12-10", 90, "jeep", { category: "transport" }).filter((_, i) => i % 2 === 0)]
  // A first month with no bills known showed one figure and no range.
  assert.deepEqual(
    [answer(book(days), "2026-12-10", "record")!.headline, answer(book(days), "2026-12-10", "record")!.detail],
    ["Last month it was ₱90 out", "On 15 November Tally would have said about ₱10,440. It came to ₱10,350."]
  )
  assert.equal(answer(book(daily("2026-11-01", "2026-12-10", 300)), "2026-12-10", "record")!.headline, "Last month it was right")
  const known = { planned: [bill("Netflix", 549, "2026-11-20")] }
  assert.match(answer(book([...days, entry("2026-11-20", 549, "netflix", { category: "bills" })], known), "2026-12-10", "record")!.headline, /^Last month it held$/)
  // It held or missed by the range that's shown, which is rounded.
  const seen = new Set<string>()
  for (let pesos = 150; pesos <= 700; pesos += 3) {
    const { headline, detail } = answer(
      book([...daily("2026-08-01", "2026-11-15", 300).map((e, i) => ({ ...e, amount: e.amount + ((i * 37) % 11) * 1500 })), ...daily("2026-11-16", "2026-12-10", pesos)]),
      "2026-12-10",
      "record"
    )!
    const [low, high, came] = [...detail.matchAll(/₱([\d,]+)/g)].map(([, n]) => Number(n.replaceAll(",", "")))
    assert.equal(headline, low <= came && came <= high ? "Last month it held" : "Last month it missed", detail)
    seen.add(headline)
  }
  assert.equal(seen.size, 2)
})

test("a new price is true after the first payment at it, and after the second", () => {
  const paid = [1500, 1500, 1500, 1500, 1700, 1700].map((pesos, i) => entry(`2026-${pad(i + 7)}-08`, pesos, "converge", { category: "bills" }))
  const data = book([...daily("2026-07-01", "2026-12-12", 300), ...paid])
  for (const day of ["2026-11-12", "2026-12-12"]) assert.equal(kind({ ...data, entries: data.entries.filter((e) => e.date <= day) }, day, "price-rise")!.headline, "Converge costs ₱200 more now", day)
})

/** Someone with a bit of everything: bills of every kind, an installment, goals, a loan each way, pay twice a month. */
function busy(): Data {
  const planned = [
    { id: "r", name: "Rent", amount: 650000, category: "bills" as const, every: "month" as const, from: "2026-08-05", at: 1 },
    { id: "g", name: "Gloan", amount: 120000, category: "bills" as const, every: "month" as const, from: "2026-08-12", times: 5, at: 1 },
    { id: "i", name: "Car insurance", amount: 1200000, category: "bills" as const, every: "year" as const, from: "2027-01-20", at: 1 },
    { id: "n", name: "Netflix", amount: 54900, category: "bills" as const, every: "month" as const, from: "2026-08-21", at: 1 },
  ]
  const entries = [
    ...daily("2026-08-01", "2026-12-31", 260),
    ...daily("2026-08-01", "2026-12-31", 45, "jeep", { category: "transport" }),
    ...["08", "09", "10", "11", "12"].flatMap((m, i) => [
      pay(`2026-${m}-15`, 16000),
      pay(`2026-${m}-30`, 16000),
      entry(`2026-${m}-05`, 6500, "rent", { category: "bills" }),
      entry(`2026-${m}-12`, 1200, "gloan", { category: "bills" }),
      entry(`2026-${m}-07`, i > 2 ? 1899 : 1699, "pldt", { category: "bills" }),
      entry(`2026-${m}-16`, 1500, "laptop", { category: "savings", goal: "goal" }),
      entry(`2026-${m}-18`, 2600 + i * 100, ["shoes", "dentist", "birthday gift", "raincoat", "bag"][i], { category: "shopping" }),
      ...daily(`2026-${m}-06`, `2026-${m}-${m === "12" ? "24" : "14"}`, 180, "milk tea"),
    ]),
    entry("2026-09-02", 3000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 300000 }] }),
    entry("2026-10-03", 5000, "ben lent me", { income: true, category: "income", people: [{ name: "Ben", amount: 500000 }] }),
  ]
  const goals = [
    { id: "goal", name: "Laptop", amount: 4500000, by: "2027-06-01", rest: true, at: 1 },
    { id: "g2", name: "Rainy day", amount: 100000, at: 1 },
  ]
  return setBudget(book(entries, { planned, goals }), "2026-08", 2400000, { food: 1000000, shopping: 260000 }, 1)
}

/** Made-up people with very different notebooks. */
function* lives(): Generator<[string, Data, string]> {
  const sample = sampleNotebook("2026-12-31")
  const until = (d: Data, today: string): Data => ({ ...d, entries: d.entries.filter((e) => e.date <= today) })
  for (let d = "2026-10-05"; d <= "2026-12-31"; d = shiftDay(d, 1)) {
    yield ["sample", until(sample, d), d]
    yield ["a bit of everything", until(busy(), d), d]
    yield ["and a balance", { ...until(busy(), d), checks: [{ id: "c", of: "cash", date: "2026-10-01", at: 0, amount: 900000 }] }, d]
    yield ["no budget", { ...until(sample, d), budget: 0, goal: undefined }, d]
    yield ["tiny budget", { ...until(sample, d), budget: 500000 }, d]
    yield ["carries, with limits", { ...setBudget(until(sample, d), "2026-11", 3000000, { food: 600000, shopping: 200000 }, 1), carry: { auto: true } }, d]
    yield ["knows its cash", { ...until(sample, d), checks: [{ id: "c", of: "cash", date: "2026-10-05", at: 0, amount: 1500000 }] }, d]
    yield ["logs one day in three", { ...until(sample, d), entries: until(sample, d).entries.filter((e) => Number(e.date.slice(8)) % 3 === 0) }, d]
  }
  for (const day of [1, 2, 7, 15, 28, 30, 31]) {
    const today = `2026-12-${pad(day)}`
    yield ["one entry", book([entry(today, 100)]), today]
    yield ["one huge entry", book([entry(today, 999_999_999, "a very long note about something that went on and on, with emoji 🎉 and more words than anyone needs")], { budget: 100 }), today]
    yield ["only income", book([pay(today, 50000)], { budget: 1000000 }), today]
    yield ["only refunds", book([entry(today, 500, "refund", { income: true, category: "shopping" })], { budget: 1000000 }), today]
    yield ["entries ahead of today", book([entry("2027-03-01", 500), entry(today, 100)], { budget: 1000000 }), today]
  }
}

test("every card, on every day of every life, is short, whole and true to its limits", () => {
  let seen = 0
  const kinds = new Set<string>()
  for (const [who, data, today] of lives()) {
    const f = factsOf(data, today)
    const all = advise(f)
    const at = `${who} on ${today}`
    const asked = questions(f)
    const text = JSON.stringify([all, verdict(f), canAfford(250000, f), asked])
    for (const { ask, reply } of asked) assert.ok(reply.headline.length <= 64 && reply.detail.length <= 150 && reply.sums.length <= 9, `${at}, ${ask} ${reply.headline} | ${reply.detail}`)
    assert.doesNotMatch(text, /NaN|Infinity|undefined|₱-|-₱0\b/, at)
    assert.equal(new Set(all.map((c) => c.id)).size, all.length, `${at}: ids repeat`)
    const { top } = shortlist(all, today)
    assert.ok(top.length <= 3 && top.filter((c) => c.group === "now").length <= 2 && top.filter((c) => c.saves).length <= 1, at)
    for (const c of all) {
      seen++
      kinds.add(c.kind)
      const where = `${at}, ${c.kind}: ${c.headline} | ${c.reason}`
      assert.ok(c.headline.length <= LIMITS.headline, `headline too long: ${where}`)
      assert.ok(c.reason.length <= LIMITS.reason, `reason too long (${c.reason.length}): ${where}`)
      assert.ok(!c.action || c.action.label.length <= LIMITS.label, `label too long: ${c.action?.label}`)
      assert.ok((c.headline.match(/₱/g) ?? []).length <= 2 && (c.reason.match(/₱/g) ?? []).length <= 2, `too many figures: ${where}`)
      assert.doesNotMatch(c.headline + c.reason, /!|\bfailed\b|\bbad\b|\bwasted?\b|too much|invest/i, where)
      // A button that writes a line writes one Tally can read.
      if (c.action?.do.type === "write" && c.action.do.text !== "balance ") assert.equal(readLine(c.action.do.text, { today }).kind, "entry", c.action.do.text)
    }
  }
  assert.ok(seen > 1000 && kinds.size >= 16, `${seen} cards of ${kinds.size} kinds: ${[...kinds]}`)
})

test("a forecast is said as one, and turns red only when even its low end is over", () => {
  const said = (budget: number) => verdict(factsOf(book(daily("2026-10-01", "2026-12-15", 300), { budget: budget * 100 }), "2026-12-15"))
  assert.match(said(12000).headline, /^Heading for ₱[\d,]+ under$/)
  assert.match(said(12000).detail, /^Anywhere from ₱[\d,]+ to ₱[\d,]+\. The budget is ₱12,000\.$/)
  assert.equal(said(12000).tone, "good")
  assert.equal(said(5000).tone, "over")
})

test("an installment that ended says what it frees", () => {
  const bought = ["2026-10-05", "2026-11-05", "2026-12-05"].map((d) => entry(d, 1500, "phone", { category: "shopping" }))
  const planned = [{ id: "p", name: "Phone", amount: 150000, category: "shopping" as const, every: "month" as const, from: "2026-10-05", times: 3, at: 1 }]
  const data = book([...daily("2026-10-01", "2026-12-20", 200), ...bought], { planned })
  assert.match(kind(data, "2026-12-20", "paid-off")!.reason, /₱1,500 every month/)
  assert.equal(kind(data, "2026-11-20", "paid-off"), undefined)
})

test("money counted before days that were forgotten is promised to nobody", () => {
  // Pay twice a month, ₱300 a day, and ₱20,000 counted on the 1st. Written down until the 10th or the 18th.
  const pays = ["2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30", "2026-12-15"].map((d) => entry(d, 15000, "salary", { income: true, category: "income" }))
  const until = (last: string, checks: Data["checks"]) =>
    book([...Array.from({ length: 80 }, (_, i) => entry(shiftDay("2026-10-05", i), 300)).filter((e) => e.date <= last), ...pays.filter((e) => e.date <= last)], { budget: 2000000, checks })
  const count = (date: string, at: number) => ({ id: date, of: "cash" as const, date, at, amount: 2000000 })
  const today = "2026-12-18"
  const kept = until("2026-12-17", [count("2026-12-01", 1)])
  const away = until("2026-12-12", [count("2026-12-01", 1)])
  assert.match(answer(kept, today, "lasts")!.headline, /^Yes/)
  assert.match(answer(kept, today, "save")!.headline, /is safe to put aside$/)
  assert.equal(afford(1000, kept, today).verdict, "yes")
  assert.equal(answer(away, today, "lasts")!.headline, "Too much is blank to tell")
  assert.equal(answer(away, today, "lasts")!.detail, "5 days in a row have nothing written since 1 December. Type balance and what you have, then ask again.")
  assert.equal(answer(away, today, "save")!.headline, "Too much is blank to tell")
  assert.deepEqual([afford(1000, away, today).verdict, afford(1000, away, today).headline], ["tight", "Yes, going by what's written"])
  assert.equal(cards(away, today).filter((c) => c.kind === "aside" || c.kind === "payday").length, 0, "and nothing is asked for")
  // Money that isn't there still isn't, whatever was forgotten.
  assert.equal(afford(30000, away, today).verdict, "no")
  // Counting it again settles it.
  const back = until("2026-12-12", [count("2026-12-01", 1), count(today, 9e12)])
  assert.match(answer(back, today, "save")!.headline, /is safe to put aside$/)
})
