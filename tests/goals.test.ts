// Several savings goals: what each one holds, how fast it grows, when it gets there, and what paying from it does.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { bookOf, monthBook } from "../src/lib/book.ts"
import { budgetPlan, leftFrom, setBudget } from "../src/lib/budget.ts"
import { cashNow, savingsNow } from "../src/lib/cash.ts"
import { shiftDay, shiftMonth } from "../src/lib/dates.ts"
import { goalNamed, paceOf, reachOf, savingsOf } from "../src/lib/goals.ts"
import { withGoal, withoutGoal } from "../src/lib/ledger.ts"
import { readData } from "../src/lib/merge.ts"
import type { Data, Entry, SavingGoal } from "../src/lib/model.ts"

const TODAY = "2026-12-10"
let n = 0
const save = (date: string, pesos: number, goal?: string, out = false): Entry => ({
  id: `s${++n}`,
  date,
  amount: pesos * 100,
  income: out,
  note: "",
  category: "savings",
  createdAt: n,
  ...(goal === undefined ? {} : { goal }),
})
const LAPTOP: SavingGoal = { id: "goal", name: "Laptop", amount: 4500000, rest: true, at: 1 }
const TRIP: SavingGoal = { id: "trip", name: "Baguio trip", amount: 1000000, by: "2027-03-01", at: 2 }
const book = (entries: Entry[], goals: SavingGoal[], extra: Partial<Data> = {}): Data => ({ entries, budget: 0, goals, ...extra })
const held = (data: Data) => Object.fromEntries(savingsOf(data, TODAY).goals.map((g) => [g.goal.id, g.saved]))

test("each goal holds what was put in under its name, and one takes the rest", () => {
  const data = book([save("2026-10-05", 2000), save("2026-11-05", 1500, "trip"), save("2026-11-20", 500, "trip", true), save("2026-12-05", 1000, "goal")], [LAPTOP, TRIP])
  assert.deepEqual(held(data), { goal: 300000, trip: 100000 })
  assert.equal(savingsOf(data, TODAY).free, 0)
  const none = book(data.entries, [{ ...LAPTOP, rest: undefined }, TRIP])
  assert.deepEqual(held(none), { goal: 100000, trip: 100000 })
  assert.equal(savingsOf(none, TODAY).free, 200000, "what names no goal belongs to none")
})

test("the parts always add up to the whole, also after a real balance and money moved between goals", () => {
  // Moving money is two savings lines, out of one and into the other.
  const moved = [save("2026-12-02", 500, "goal", true), save("2026-12-02", 500, "trip")]
  const data = book([save("2026-10-05", 2000), save("2026-11-05", 1500, "trip"), ...moved], [LAPTOP, TRIP], { checks: [{ id: "c", of: "savings", date: "2026-12-01", at: 99, amount: 800000 }] })
  const s = savingsOf(data, TODAY)
  assert.deepEqual([s.total, s.known, s.free], [800000, true, 0])
  assert.deepEqual(held(data), { goal: 600000, trip: 200000 })
  const without = withoutGoal(data, "trip", 5)
  assert.deepEqual(held(without), { goal: 800000 }, "a removed goal gives its money back")
  assert.equal(savingsOf(withoutGoal(without, "goal", 6), TODAY).free, 800000)
})

test("the pace counts whole months, so three deposits aren't a month's worth too many", () => {
  const flows = (entries: Entry[]) => bookOf(entries).savings
  assert.equal(paceOf(flows([save("2026-10-05", 2000), save("2026-11-05", 2000), save("2026-12-05", 2000)]), TODAY), 200000)
  assert.equal(paceOf(flows([save("2026-11-20", 2000)]), TODAY), null, "not a month yet")
  assert.equal(paceOf(flows([save("2026-10-05", 2000), save("2026-12-01", 3000, undefined, true)]), TODAY), 0, "never below zero")
  assert.equal(paceOf([], TODAY), null)
})

test("when it gets there is a range for a steady saver, and nothing for a lumpy one", () => {
  const steady = bookOf(["07", "08", "09", "10", "11", "12"].map((m) => save(`2026-${m}-05`, 2000))).savings
  assert.deepEqual(reachOf(steady, 1000000, TODAY), { from: "2027-04", to: "2027-07" })
  const lumpy = bookOf([save("2026-08-05", 9000), save("2026-10-20", 100), save("2026-12-01", 50)]).savings
  assert.equal(reachOf(lumpy, 3000000, TODAY)?.to ?? null, null, "the far end would mean nothing")
  assert.equal(reachOf(steady.slice(-1), 1000000, TODAY), null)
})

const plan = (goal: Partial<SavingGoal>, entries: Entry[], today = TODAY) => savingsOf(book(entries, [{ ...TRIP, ...goal }]), today).goals[0]

test("a date says what each month takes, this one included, and holds still while you pay into it", () => {
  // 30,000 by the end of June is 5,000 a month from January.
  const goal = { amount: 3000000, by: "2027-06-30", from: "2027-01-01" }
  assert.equal(plan(goal, [], "2027-01-05").need, 500000)
  const paid = plan(goal, [save("2027-01-10", 2000, "trip")], "2027-01-20")
  assert.deepEqual([paid.need, paid.put], [500000, 200000])
  // February missed: the rest spreads over what's left of the year to June.
  const missed = plan(goal, [save("2027-01-10", 5000, "trip")], "2027-03-02")
  assert.deepEqual([missed.need, missed.grown], [625000, 500000])
  assert.equal(plan(goal, [save("2027-01-10", 5000, "trip"), save("2027-02-10", 5000, "trip")], "2027-03-02").grown, null, "on track says nothing")
  assert.equal(plan(goal, [], "2027-07-05").need, 0, "a date that has passed asks for nothing")
  assert.equal(plan({ ...goal, from: "2027-01-20" }, [], "2027-01-25").need, 0, "a plan made late in a month starts with the next")
})

test("without a date it's an amount a month, up to the target, or nothing at all", () => {
  assert.equal(plan({ by: undefined, each: 100000 }, []).need, 100000)
  assert.equal(plan({ by: undefined, each: 100000 }, [save("2026-11-05", 9500, "trip")]).need, 50000)
  assert.equal(plan({ by: undefined }, []).need, 0)
  const open = plan({ by: undefined, amount: 0, each: 50000 }, [save("2026-11-05", 9500, "trip")])
  assert.deepEqual([open.need, open.done, open.left], [50000, false, 0], "a goal without a target is never finished by itself")
})

test("paying what it asks every month always lands on the target by the date", () => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 500; round++) {
    const from = `2026-${String(1 + next(12)).padStart(2, "0")}-${String(1 + next(15)).padStart(2, "0")}`
    const goal = { amount: (1 + next(5000)) * 1000, from, by: shiftDay(from, 20 + next(700)) }
    const entries: Entry[] = []
    for (let day = from; day <= goal.by; day = `${shiftMonth(day.slice(0, 7), 1)}-01`) {
      const { need, put } = plan(goal, [...entries], day)
      if (need > put) entries.push({ ...save(day, 0, "trip"), amount: need - put })
    }
    assert.equal(plan(goal, [...entries], goal.by).saved, goal.amount, JSON.stringify(goal))
  }
})

test("a goal that comes back every year moves on once it was paid from", () => {
  const goal = { name: "Tuition", amount: 2000000, by: "2026-06-10", again: "year" as const }
  const pays: Entry = { id: "t", date: "2026-06-08", amount: 2000000, income: false, note: "tuition", category: "other", createdAt: 900, goal: "trip" }
  assert.equal(plan(goal, [], "2026-06-20").by, "2026-06-10", "still waiting for it")
  assert.equal(plan(goal, [save("2026-01-05", 20000, "trip"), pays], "2026-06-20").by, "2027-06-10")
  const after = plan(goal, [save("2026-01-05", 20000, "trip"), pays], "2026-12-10")
  assert.deepEqual([after.saved, after.used, after.need > 0], [0, 2000000, true])
})

test("a goal that comes first is kept back from the budget, and typing the saving changes nothing", () => {
  const first = { ...TRIP, amount: 1200000, by: "2027-03-31", from: "2026-12-01", first: true }
  const lunch = { ...save("2026-12-05", 0), amount: 600000, category: "food" as const, note: "lunch" }
  const at = (entries: Entry[]) => budgetPlan(setBudget(book([lunch, ...entries], [first]), "2026-12", 2000000, undefined, 1), "2026-12", TODAY)!
  assert.deepEqual([at([]).kept, at([]).left], [300000, 1100000])
  const saved = at([save("2026-12-09", 3000, "trip")])
  assert.deepEqual([saved.kept, saved.left, saved.perDay], [300000, 1100000, at([]).perDay])
  assert.equal(at([save("2026-12-09", 5000, "trip")]).left, 900000, "putting in more leaves less")
  // What went to it isn't left over either when the month closes.
  const january = setBudget(book([lunch, save("2026-12-09", 3000, "trip")], [first]), "2026-12", 2000000, undefined, 1)
  assert.equal(leftFrom(january, "2027-01"), 1100000)
})

test("a goal is found by the words of a note", () => {
  const goals = [LAPTOP, TRIP, { ...TRIP, id: "car", name: "Car" }, { ...TRIP, id: "old", name: "Old phone", done: "2026-01-01" }]
  const cases: [string, string | null][] = [
    ["laptop", "goal"],
    ["for the laptop", "goal"],
    ["new laptop", "goal"],
    ["baguio", "trip"],
    ["baguio trip", "trip"],
    ["card payment", null],
    ["phone", null],
    ["", null],
    ["emergency", null],
  ]
  for (const [note, id] of cases) assert.equal(goalNamed(note, goals), id, note)
})

test("paying from savings takes it off the goal, and off neither the month nor the cash", () => {
  const bought: Entry = { id: "b", date: "2026-12-08", amount: 4000000, income: false, note: "laptop", category: "shopping", createdAt: 500, goal: "goal" }
  const data = setBudget(book([save("2026-10-05", 45000), { ...bought, id: "l", note: "lunch", amount: 20000, category: "food", goal: undefined }, bought], [LAPTOP]), "2026-12", 1000000, undefined, 1)
  assert.equal(savingsNow(data, TODAY).amount, 500000)
  assert.deepEqual(held(data), { goal: 500000 })
  assert.equal(cashNow(data, TODAY).amount, -4520000)
  const month = monthBook(bookOf(data.entries), "2026-12")
  assert.deepEqual([month.spent, month.paid, month.saved], [20000, 4000000, 0])
  assert.equal(budgetPlan(data, "2026-12", TODAY)!.left, 980000)
})

test("what a goal doesn't cover is this month's spending, the biggest part first", () => {
  const phone: Entry = {
    id: "p",
    date: "2026-12-08",
    amount: 1200000,
    income: false,
    note: "phone and case",
    category: "shopping",
    createdAt: 700,
    goal: "goal",
    covered: 1000000,
    parts: [{ category: "other", amount: 100000 }],
  }
  const data = book([save("2026-10-05", 10000), phone], [LAPTOP])
  const month = monthBook(bookOf(data.entries), "2026-12")
  assert.deepEqual([month.spent, month.paid, savingsNow(data, TODAY).amount, cashNow(data, TODAY).amount], [200000, 1000000, 0, -1200000])
  assert.deepEqual(
    [...month.byCategory],
    [
      ["shopping", 100000],
      ["other", 100000],
    ]
  )
  assert.deepEqual(phone.parts, [{ category: "other", amount: 100000 }], "the entry itself is untouched")
})

test("the goal from before there were several keeps everything that was saved", () => {
  const old = readData({ entries: [save("2026-10-05", 2000)], budget: 0, goal: { name: "Laptop", amount: 4500000 }, stamps: { goal: 7 } })!.data
  assert.deepEqual(old.goals, [{ id: "goal", name: "Laptop", amount: 4500000, rest: true, at: 7 }])
  assert.deepEqual(held(old), { goal: 200000 })
  // An older version still finds its one goal, and loses it when it's reached.
  assert.deepEqual(withGoal(old, TRIP).goal, { name: "Laptop", amount: 4500000 })
  assert.equal(withGoal(old, { ...old.goals![0], done: TODAY, at: 9 }).goal, undefined)
})

test("only one goal takes the rest", () => {
  const data = withGoal(book([], [LAPTOP]), { ...TRIP, rest: true, at: 5 })
  assert.deepEqual(
    data.goals!.map((g) => [g.id, !!g.rest]),
    [
      ["goal", false],
      ["trip", true],
    ]
  )
})
