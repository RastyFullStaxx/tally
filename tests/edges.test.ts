// Where each rule starts and where it stops: one small test for each edge, so moving one is a choice and never an accident.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { questions } from "../src/lib/advice/ask.ts"
import { factsOf } from "../src/lib/advice/facts.ts"
import { advise } from "../src/lib/advice/rules.ts"
import { billsOf } from "../src/lib/bills.ts"
import { budgetPlan } from "../src/lib/budget.ts"
import { cashNow } from "../src/lib/cash.ts"
import { shiftDay } from "../src/lib/dates.ts"
import { dayLine } from "../src/lib/day.ts"
import { goalNews, restOf } from "../src/lib/goals.ts"
import { itemKeys } from "../src/lib/items.ts"
import { settle } from "../src/lib/ledger.ts"
import { paidOfMine, type Data, type Entry, type PlannedBill, type SavingGoal } from "../src/lib/model.ts"
import { describeOdd, oddAmount } from "../src/lib/odd.ts"
import { readLine, readMany } from "../src/lib/parse.ts"
import { monthIn } from "../src/lib/search.ts"
import { oldLoans } from "../src/lib/tidy.ts"
import { usualLines } from "../src/lib/usuals.ts"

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
const daily = (from: string, to: string, pesos: number, note = "lunch", extra: Partial<Entry> = {}) => {
  const list: Entry[] = []
  for (let d = from; d <= to; d = shiftDay(d, 1)) list.push(entry(d, pesos, note, extra))
  return list
}
const book = (entries: Entry[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, ...extra })
const kind = (data: Data, today: string, k: string) => advise(factsOf(data, today)).find((c) => c.kind === k)
const answer = (data: Data, today: string, id: string) => questions(factsOf(data, today)).find((q) => q.id === id)?.reply
const plan = (name: string, pesos: number, from: string, extra: Partial<PlannedBill> = {}): PlannedBill => ({
  id: name,
  name,
  amount: pesos * 100,
  category: "bills",
  every: "month",
  from,
  at: 1,
  ...extra,
})
const BILLS = { category: "bills" } as const
const monthly = (note: string, day: string, prices: number[], last = 12) => prices.map((p, i) => entry(`2026-${String(last - prices.length + 1 + i).padStart(2, "0")}-${day}`, p, note, BILLS))

test("a bill in a category of your own is a bill in the even pace, like one in Bills", () => {
  const pace = (own: Partial<Entry>) =>
    budgetPlan(
      book([entry("2026-12-02", 5000, "condo dues", { category: "bills", ...own })], { budget: 1000000, categories: [{ id: "own:c", name: "Condo", like: "bills", at: 1 }] }),
      "2026-12",
      "2026-12-10"
    )!.pace
  assert.equal(pace({ own: "own:c" }), pace({}))
})

test("what was written at the very moment of a balance is in it already", () => {
  const data = book([entry("2026-12-10", 100, "taho", { createdAt: 5 })], { checks: [{ id: "c", of: "cash", date: "2026-12-10", at: 5, amount: 100000 }] })
  assert.equal(cashNow(data, "2026-12-10").amount, 100000)
})

test("savings cover other people's share of a bill first, and only the rest was yours", () => {
  assert.equal(paidOfMine(entry("2026-12-10", 1200, "dinner", { people: [{ name: "Ana", amount: 80000 }], goal: "", covered: 100000 })), 20000)
})

test("a zero too many or too few is asked about, and an ordinary price isn't", () => {
  const coffees = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((d) => entry(d, 120, "coffee"))
  const said = (pesos: number) => {
    const e = entry("2026-12-10", pesos, "coffee")
    const odd = oddAmount([...coffees, e], e)
    return odd && describeOdd(odd, e.amount)
  }
  assert.equal(said(1200), "₱1,200 for coffee is 10× the usual ₱120. An extra zero?")
  assert.equal(said(12), "₱12 for coffee is far below the usual ₱120. A zero missing?")
  assert.equal(said(180), null)
})

test("the chips are what's logged three times or more, at the middle price, and never a bill", () => {
  const coffees = [100, 110, 120, 130, 500].map((p, i) => entry(`2026-12-0${i + 1}`, p, "coffee"))
  const twice = ["2026-12-03", "2026-12-04"].map((d) => entry(d, 20, "taho"))
  assert.deepEqual(usualLines([...coffees, ...twice, ...monthly("rent", "05", [6500, 6500, 6500]), ...["01", "08", "15"].map((d) => entry(`2026-12-${d}`, 500, "load", BILLS))], "2026-12-20"), [
    { note: "coffee", amount: 12000, times: 5 },
  ])
})

test("a subscription is asked about twice a year, in the four days before it renews", () => {
  const asked: string[] = []
  for (let today = "2026-04-01"; today <= "2026-12-31"; today = shiftDay(today, 1)) {
    const paid = Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}-12`).filter((d) => d <= today)
    if (kind(book([...daily("2026-01-02", today, 200), ...paid.map((d) => entry(d, 549, "netflix", BILLS))]), today, "renews")) asked.push(today)
  }
  assert.deepEqual(asked, ["2026-05-08", "2026-05-09", "2026-05-10", "2026-05-11", "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11"])
})

test("money kept back for a goal is mentioned when it leaves less than a day of needs", () => {
  const goal: SavingGoal = { id: "g", name: "Trip", amount: 0, each: 900000, first: true, from: "2026-10-01", at: 1 }
  const card = kind(book(daily("2026-10-01", "2026-12-09", 300), { budget: 1500000, goals: [goal] }), "2026-12-10", "kept-tight")
  assert.equal(card?.headline, "₱9,000 kept back is a lot this month")
  assert.equal(kind(book(daily("2026-10-01", "2026-12-09", 300), { budget: 3000000, goals: [goal] }), "2026-12-10", "kept-tight"), undefined)
})

test("a first budget is offered a little under a usual month", () => {
  const lived = [...daily("2026-09-01", "2026-12-10", 200), ...daily("2026-09-01", "2026-12-10", 100, "arcade", { category: "leisure" })]
  assert.equal(kind(book(lived), "2026-12-10", "no-budget")?.action?.label, "Start with ₱8,000") // a usual month is ₱9,000
})

test("two things on one line don't use the same savings", () => {
  const read = readMany("phone 30000 from savings, shoes 20000 from savings", { today: "2026-12-10", savings: { total: 4000000, goals: [] } })
  assert.deepEqual(read?.map((r) => [r.draft.amount, r.draft.covered]), [[3000000, undefined], [2000000, 1000000]]) // prettier-ignore
})

test("only a whole month is a month: 10 to 31 December isn't", () => {
  const date = (from: string, to: string) => ({ kind: "date", from, to, label: "" }) as const
  assert.deepEqual([monthIn(date("2026-12-01", "2026-12-31")), monthIn(date("2026-12-10", "2026-12-31")), monthIn(date("2026-12-01", "2026-12-30"))], ["2026-12", null, null])
})

test("paying two months at once isn't a new price", () => {
  const change = (prices: number[]) => billsOf(book(monthly("converge", "10", prices)), "2026-12-12")[0].change
  assert.equal(change([1500, 1500, 1500, 3000]), null)
  assert.deepEqual(change([1500, 1500, 1500, 1700]), { from: 150000, to: 170000 })
})

test("a past day is lighter than usual, or a few times one", () => {
  const data = book([...daily("2026-11-01", "2026-12-07", 200), entry("2026-12-08", 100), entry("2026-12-09", 400)])
  assert.deepEqual(
    ["2026-12-07", "2026-12-08", "2026-12-09"].map((d) => dayLine(data, d, "2026-12-10").detail),
    ["About a usual day", "Lighter than a usual day", "About 2 times a usual day"]
  )
})

test("two phones that each picked where unnamed savings go: the newer choice is it", () => {
  const goal = (id: string, at: number): SavingGoal => ({ id, name: id, amount: 0, rest: true, at })
  assert.equal(restOf([goal("a", 1), goal("b", 2)])?.id, "b")
})

test("a mouse for the laptop doesn't finish the laptop goal, and the laptop does", () => {
  const goal: SavingGoal = { id: "lap", name: "Laptop", amount: 4500000, at: 1 }
  const news = (pesos: number) => {
    const e = entry("2026-12-10", pesos, "laptop", { category: "shopping", goal: "lap" })
    return goalNews(book([entry("2026-11-01", 45000, "", { category: "savings", goal: "lap" }), e], { goals: [goal] }), e, "2026-12-10")?.news
  }
  assert.deepEqual([news(5000), news(40000)], [undefined, "bought"])
})

test("an entry whose category is gone goes home as an edit, so every copy ends up the same", () => {
  const [e] = settle(book([entry("2026-12-01", 100, "kibble", { own: "own:gone", createdAt: 3 })]), 50).entries
  assert.deepEqual([e.own, e.updatedAt], [undefined, 50])
})

test("a new price is news for a month, not for a season", () => {
  const data = book([...daily("2026-06-01", "2026-12-20", 200), ...[1500, 1500, 1500, 1700].map((p, i) => entry(["2026-01-10", "2026-04-10", "2026-07-10", "2026-10-10"][i], p, "insurance", BILLS))])
  assert.ok(kind(data, "2026-10-20", "price-rise"))
  assert.equal(kind(data, "2026-12-20", "price-rise"), undefined)
})

const movies = (perMonth: [string, number][]) =>
  perMonth.flatMap(([m, n]) => Array.from({ length: n }, (_, i) => entry(`2026-${m}-${String(i + 1).padStart(2, "0")}`, 500, i % 2 ? "movie" : "arcade", { category: "leisure" })))
test("a little above or below the usual says nothing", () => {
  const at = (n: number, k: string) =>
    !!kind(
      book([
        ...daily("2026-09-01", "2026-12-20", 300),
        ...movies([
          ["09", 10],
          ["10", 10],
          ["11", 10],
          ["12", n],
        ]),
      ]),
      "2026-12-20",
      k
    )
  assert.deepEqual([at(11, "above-usual"), at(14, "above-usual"), at(9, "calmer"), at(6, "calmer")], [false, true, false, true])
})

test("five times in four weeks isn't a habit, six are", () => {
  const at = (n: number) =>
    !!kind(book([...daily("2026-11-01", "2026-12-20", 200), ...Array.from({ length: n }, (_, i) => entry(`2026-12-${String(2 * i + 1).padStart(2, "0")}`, 200, "coffee"))]), "2026-12-20", "habit")
  assert.deepEqual([at(5), at(6)], [false, true])
})

test("a big day is mentioned once in a week", () => {
  const big = (d: string) => entry(d, 1500, "concert", { category: "leisure" })
  const says = (...days: string[]) => !!kind(book([...daily("2026-11-01", "2026-12-20", 300), ...days.map(big)]), "2026-12-20", "big-day")
  assert.deepEqual([says("2026-12-19"), says("2026-12-16", "2026-12-19")], [true, false])
})

test("what you owe comes up after two weeks", () => {
  const owe = (d: string) =>
    !!kind(
      book([...daily("2026-11-01", "2026-12-20", 200), entry(d, 500, "borrowed from ben", { income: true, category: "income", people: [{ name: "Ben", amount: 50000 }] })]),
      "2026-12-20",
      "you-owe"
    )
  assert.deepEqual([owe("2026-12-15"), owe("2026-12-06")], [false, true])
})

test("a bill is said to be due three days before, not earlier", () => {
  const due = (today: string) => !!kind(book(daily("2026-11-01", today, 200), { planned: [plan("Rent", 6500, "2026-12-20")] }), today, "bill-due")
  assert.deepEqual([due("2026-12-16"), due("2026-12-17")], [false, true])
})

test("a limit is mentioned when little of it is left", () => {
  const near = (pesos: number) =>
    !!kind(
      book([entry("2026-12-02", pesos, "movie", { category: "leisure" })], { budget: 2000000, budgets: { "2026-12": { amount: 2000000, at: 1, limits: { leisure: 100000 } } } }),
      "2026-12-10",
      "limit"
    )
  assert.deepEqual([near(500), near(900)], [false, true])
})

test("something kept for one day isn't paid off, an installment is", () => {
  const over = (times: number) =>
    !!kind(
      book([...daily("2026-11-01", "2026-12-10", 200), entry("2026-12-05", 1500, "dentist", BILLS), entry("2026-11-05", 1500, "dentist", BILLS)], {
        planned: [plan("Dentist", 1500, times === 1 ? "2026-12-05" : "2026-11-05", { times })],
      }),
      "2026-12-10",
      "paid-off"
    )
  assert.deepEqual([over(1), over(2)], [false, true])
})

test("a weekly bill is spoken for four times and a third a month", () => {
  assert.match(
    answer(book(daily("2026-12-01", "2026-12-10", 200), { budget: 1000000, planned: [plan("Helper", 600, "2026-12-12", { every: "week" })] }), "2026-12-10", "fixed")!.headline,
    /^₱2,600 a month, 26% /
  )
})

test("what changed from last month says more when it's more", () => {
  const now = (pesos: number) => answer(book([...daily("2026-10-01", "2026-11-30", 200), ...daily("2026-12-01", "2026-12-15", pesos)]), "2026-12-15", "changed")!.headline
  assert.deepEqual([now(300), now(100)], ["₱1,500 more than November by now", "₱1,500 less than November by now"])
})

test("only an old line in Other is offered as a loan: one you filed yourself says what it was", () => {
  const line = (category: Entry["category"]) => oldLoans([entry("2026-12-01", 500, "ana borrowed", { category })]).length
  assert.deepEqual([line("other"), line("food")], [1, 0])
})

test("a longer note is about what you've logged by itself, in the same category, and else about all of its words", () => {
  const food = (note: string) => ({ note, category: "food" as const })
  assert.deepEqual(itemKeys([food("taho"), food("taho sa kanto"), food("wooden spoon rice"), { note: "food", category: "food" }, { note: "dog food", category: "groceries" }]), [
    "taho",
    "taho",
    "wooden spoon rice",
    "food",
    "dog food",
  ])
})

test("a stay is up to ten days, and longer than that the days are only what it's for", () => {
  const day = (line: string) => {
    const read = readLine(line, { today: "2026-12-20" })
    return read.kind === "entry" ? read.date : read.kind
  }
  assert.deepEqual([day("hotel dec 1 to dec 10 9000"), day("hotel dec 1 to dec 15 9000")], ["2026-12-01", null])
})
