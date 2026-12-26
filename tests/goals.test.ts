// Several savings goals: what each one holds, how fast it grows, when it gets there, and what paying from it does.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { bookOf, monthBook } from "../src/lib/book.ts"
import { budgetPlan } from "../src/lib/budget.ts"
import { setBudget, leftFrom } from "../src/lib/set-budget.ts"
import { cashNow, savingsNow } from "../src/lib/cash.ts"
import { shiftDay, shiftMonth } from "../src/lib/dates.ts"
import { detailOf, previewOf } from "../src/lib/describe.ts"
import { isUsed, replanned } from "../src/lib/goal-plans.ts"
import { goalNamed, goalNews, overdrew, paceOf, reachOf, refundOf, savingsOf } from "../src/lib/goals.ts"
import { withGoal } from "../src/lib/ledger.ts"
import { intoGoal, withoutGoal } from "../src/lib/changes.ts"
import { merge, readData } from "../src/lib/merge.ts"
import type { Data, Entry, SavingGoal } from "../src/lib/model.ts"
import type { Pots } from "../src/lib/line/goal-line.ts"
import { readLine, readLines, readMany } from "../src/lib/parse.ts"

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

test("a plan made after the 15th starts with the next month, unless its date can't wait for that", () => {
  const cases: [from: string, by: string, today: string, need: number][] = [
    ["2026-12-20", "2027-01-31", "2026-12-28", 0],
    ["2026-12-20", "2027-01-31", "2027-01-10", 1200000],
    ["2026-12-20", "2027-02-20", "2027-01-10", 600000],
    ["2026-12-20", "2026-12-31", "2026-12-20", 1200000],
    ["2026-12-20", "2027-01-05", "2026-12-20", 1200000],
  ]
  for (const [from, by, today, need] of cases) assert.equal(plan({ amount: 1200000, from, by }, [], today).need, need, `${from} to ${by}, on ${today}`)
  // January asks what it was always going to ask, so nothing has grown.
  assert.equal(plan({ amount: 1200000, from: "2026-12-20", by: "2027-01-31" }, [], "2027-01-10").grown, null)
})

test("paying what it asks every month always lands on the target by the date", () => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 500; round++) {
    const from = `2026-${String(1 + next(12)).padStart(2, "0")}-${String(1 + next(28)).padStart(2, "0")}`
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
  // Something else that savings paid about then doesn't move the date.
  const other = { ...pays, note: "hospital", goal: "" }
  assert.equal(plan({ ...goal, rest: true }, [save("2026-01-05", 20000, "trip"), other], "2026-06-20").by, "2026-06-10")
})

test("a goal that comes back begins its months again the month after it's paid", () => {
  const goal = { name: "Registration", amount: 1200000, by: "2026-11-10", again: "year" as const, from: "2026-08-20" }
  const put = [...["2026-09-04", "2026-10-02", "2026-10-30"].map((d) => save(d, 3300, "trip")), save("2026-11-06", 2100, "trip")]
  const paid: Entry = { ...save("2026-11-10", 12000, "trip"), category: "bills", note: "registration" }
  const on = (today: string, ...more: Entry[]) => (({ by, need, put: into, grown }) => ({ by, need, put: into, grown }))(plan(goal, [...put, paid, ...more], today))
  // November's part went into the one that's paid. Then it's ₱12,000 over the 11 months to October.
  assert.deepEqual(on("2026-11-20"), { by: "2027-11-10", need: 0, put: 210000, grown: null })
  assert.deepEqual(on("2026-12-05"), { by: "2027-11-10", need: 110000, put: 0, grown: null }, "nothing has grown for whoever did all that was asked")
  assert.deepEqual(on("2026-12-05", save("2026-11-25", 1000, "trip")), { by: "2027-11-10", need: 100000, put: 0, grown: null }, "what went in since comes off it")
  assert.deepEqual(on("2027-03-05"), { by: "2027-11-10", need: 150000, put: 0, grown: 110000 }, "three months that were missed do show")
  // The 29th of February is the 28th in most years.
  const leap = plan({ ...goal, by: "2028-02-29", from: undefined }, [save("2028-01-05", 12000, "trip"), { ...paid, date: "2028-02-25" }], "2028-06-01")
  assert.equal(leap.by, "2029-02-28")
  // Kept out of the budget, paying it leaves the budget as it was, and the next month keeps the first part of the new year.
  const kept = (today: string) => {
    const entries = [...Array.from({ length: 12 }, (_, i) => save(`${shiftMonth("2025-12", i)}-02`, 1000, "trip")), { ...paid, date: "2026-11-09" }]
    const data = book(entries.filter((e) => e.date <= today), [{ ...TRIP, ...goal, from: "2025-11-20", first: true }]) // prettier-ignore
    return budgetPlan(setBudget(data, "2025-12", 800000, undefined, 1), today.slice(0, 7), today)!.kept
  }
  assert.deepEqual(["2026-11-08", "2026-11-09", "2026-11-10", "2026-12-01"].map(kept), [100000, 100000, 100000, 110000])
})

test("taking out more than there ever was counts what was there before Tally", () => {
  const out = save("2026-12-09", 2000, undefined, true)
  const bought: Entry = { ...save("2026-12-09", 2000, ""), category: "health", note: "hospital" }
  const says = (goal: Partial<SavingGoal>, entry: Entry) => overdrew(book([save("2026-10-05", 500), entry], [{ ...LAPTOP, ...goal }]), entry)
  assert.deepEqual([says({}, out), says({ start: 1000000 }, out)], [true, false])
  assert.deepEqual([says({}, bought), says({ start: 1000000 }, bought), says({}, { ...bought, goal: undefined })], [true, false, false])
})

test("a goal that was used asks for nothing more, and one that fills up again does", () => {
  const goal = { name: "Trip", amount: 1200000, by: "2027-06-30", from: "2026-08-01", first: true }
  const pays = (date: string, pesos: number): Entry => ({ ...save(date, pesos, "trip"), category: "leisure", note: "bus and hotel" })
  const put = save("2026-09-10", 12000, "trip")
  const hospital = (date: string, pesos: number): Entry => ({ ...pays(date, pesos), goal: "", note: "hospital", category: "health" })
  const rest = { ...goal, by: undefined, rest: true }
  const cases: [string, Partial<SavingGoal>, Entry[], string, { left: number; need: number; done: boolean }][] = [
    ["used up", goal, [put, pays("2026-12-08", 12000)], TODAY, { left: 0, need: 0, done: true }],
    ["and the month after", goal, [put, pays("2026-12-28", 12000)], "2027-01-06", { left: 0, need: 0, done: true }],
    ["the same by the month", { ...goal, by: undefined, each: 200000 }, [put, pays("2026-12-28", 12000)], "2027-01-06", { left: 0, need: 0, done: true }],
    ["a part of it", goal, [save("2026-09-10", 8000, "trip"), pays("2026-12-08", 5000)], TODAY, { left: 400000, need: 58000, done: false }],
    ["and the month after that", goal, [save("2026-09-10", 8000, "trip"), pays("2026-12-28", 5000)], "2027-01-06", { left: 400000, need: 67000, done: false }],
    ["filled up again", { ...goal, by: undefined, each: 200000, again: "refill" }, [put, pays("2026-12-28", 12000)], "2027-01-06", { left: 1200000, need: 200000, done: false }],
    // Once most of it was bought, a new plan is for the next one.
    ["set anew after it was used", { ...goal, from: "2027-01-02" }, [put, pays("2026-12-28", 12000)], "2027-01-06", { left: 1200000, need: 200000, done: false }],
    ["another date with a part of it bought", { ...goal, from: "2027-01-02" }, [save("2026-09-10", 8000, "trip"), pays("2026-12-08", 5000)], "2027-01-06", { left: 400000, need: 67000, done: false }],
    [
      "another date with most of it bought",
      { ...goal, from: "2027-01-02", since: "2026-08-01" },
      [save("2026-09-10", 9000, "trip"), pays("2026-12-08", 8000)],
      "2027-01-06",
      { left: 300000, need: 50000, done: false },
    ],
    // What savings paid for in general only takes from the goal that has the rest.
    ["a hospital bill", rest, [put, hospital("2026-12-08", 7000)], TODAY, { left: 700000, need: 0, done: false }],
    ["with everything still there", rest, [save("2026-09-10", 15000), hospital("2026-12-08", 3000)], TODAY, { left: 0, need: 0, done: true }],
    ["what another goal bought, once that's gone", rest, [save("2026-09-10", 27000), { ...pays("2026-12-01", 25000), goal: "gone" }], TODAY, { left: 1000000, need: 0, done: false }],
    ["this month's bill, by a date", { ...rest, by: "2027-06-30" }, [save("2026-09-10", 5000), hospital("2026-12-08", 5000)], TODAY, { left: 1200000, need: 100000, done: false }],
  ]
  for (const [what, x, entries, today, want] of cases) {
    const { left, need, done } = plan({ by: undefined, ...x }, entries, today)
    assert.deepEqual({ left, need, done }, want, what)
  }
  const used = setBudget(book([put, pays("2026-12-28", 12000)], [{ ...TRIP, ...goal }]), "2026-12", 1500000, undefined, 1)
  assert.equal(budgetPlan(used, "2027-01", "2027-01-06")!.available, 1500000, "nothing is kept back for it")
})

test("a goal is used once most of it was bought, and says so then", () => {
  const goal = { by: undefined, amount: 1500000 }
  const pays = (pesos: number, note = "tickets", from = "trip"): Entry => ({ ...save("2026-12-08", pesos, from), category: "leisure", note })
  const after = (entries: Entry[]) => {
    const data = book(entries, [{ ...TRIP, ...goal, rest: true }])
    const [state] = savingsOf(data, TODAY).goals
    return [isUsed(state), goalNews(data, entries.at(-1)!, TODAY)?.news]
  }
  const some = [save("2026-09-10", 5000, "trip"), pays(5000)]
  const cases: [string, Entry[], [boolean, string | undefined]][] = [
    ["the thing itself", [save("2026-09-10", 15000), pays(15000)], [true, "bought"]],
    ["for a bit less", [save("2026-09-10", 15000), pays(14000)], [true, "bought"]],
    ["a small part, and it's full again", [...some, save("2026-12-09", 12000, "trip")], [false, "full"]],
    ["it was full already", [...some, save("2026-12-08", 12000, "trip"), save("2026-12-09", 100, "trip")], [false, undefined]],
    ["not there yet", [...some, save("2026-12-09", 9000, "trip")], [false, undefined]],
    ["something else", [save("2026-09-10", 30000), pays(15000, "hospital", "")], [false, undefined]],
  ]
  for (const [what, entries, want] of cases) assert.deepEqual(after(entries), want, what)
})

test("changing a goal begins its months again, and keeps what was bought for it", () => {
  const pays = (pesos: number): Entry => ({ ...save("2026-11-08", pesos, "trip"), category: "leisure", note: "tickets" })
  const old = { amount: 1200000, by: "2026-12-01", from: "2026-08-01" }
  const changed = (bought: number, put: number, next: Partial<SavingGoal>, goal: Partial<SavingGoal> = old) => {
    const was = plan(goal, [save("2026-09-10", put, "trip"), pays(bought)])
    return replanned(was, { amount: 1200000, by: "2027-02-28", each: undefined, ...next }, "2026-07-01", TODAY)
  }
  const kept = { from: TODAY, since: "2026-07-01" }
  const cases: [string, ReturnType<typeof changed>, ReturnType<typeof changed>][] = [
    ["another date", changed(5000, 8000, {}), kept],
    ["another amount", changed(5000, 8000, { amount: 1500000 }), kept],
    ["another date with most of it bought", changed(8000, 9000, {}), kept],
    ["the same again after it was used", changed(12000, 12000, {}), { from: TODAY, since: TODAY }],
    ["and when it cost a bit less", changed(11500, 11500, {}), { from: TODAY, since: TODAY }],
    ["something bigger after that", changed(8000, 9000, { amount: 3000000 }), { from: TODAY, since: TODAY }],
    ["only its name", changed(5000, 8000, { by: "2026-12-01" }), { from: "2026-08-01" }],
    ["a second new date", changed(5000, 8000, {}, { ...old, from: "2026-12-05", since: "2026-08-01" }), { from: TODAY, since: "2026-08-01" }],
  ]
  for (const [what, got, want] of cases) assert.deepEqual(got, want, what)
  assert.deepEqual(replanned(undefined, { amount: 1 }, "2026-07-01", TODAY), { from: TODAY }, "a new one")
  // The day is read back from a backup, and a damaged one isn't taken for a goal.
  const read = (since: unknown) => readData({ entries: [], budget: 0, goals: [{ ...TRIP, since }] })!.data.goals?.[0].since
  assert.deepEqual([read("2026-08-01"), read("soon")], ["2026-08-01", undefined])
})

test("savings that were for something before it had a goal go into it, and back out", () => {
  const loose = save("2026-12-02", 4000)
  const data = book([loose, save("2026-12-03", 1000, "goal")], [{ ...LAPTOP, rest: undefined }])
  const made = withGoal(intoGoal(data, [loose.id], "trip", 9), { ...TRIP, amount: 1200000 })
  assert.deepEqual([held(made), savingsOf(made, TODAY).free, savingsOf(made, TODAY).total], [{ trip: 400000, goal: 100000 }, 0, 500000])
  assert.deepEqual(held(merge(data, made)), { trip: 400000, goal: 100000 }, "another copy hears of it")
  assert.equal(intoGoal(data, [], "trip", 9), data)
})

test("money from before Tally stays real when its goal is finished or removed", () => {
  const laptop = { ...LAPTOP, amount: 2500000, rest: undefined, start: 2000000 }
  const bought: Entry = { ...save("2026-12-01", 25000, "goal"), category: "shopping" }
  const data = book([save("2026-09-05", 5000, "goal"), save("2026-10-05", 5000, "trip"), bought], [laptop, TRIP])
  const unspent = { ...data, entries: data.entries.slice(0, 2) }
  const adds = (d: Data) => [savingsOf(d, TODAY).total, savingsOf(d, TODAY).free]
  assert.deepEqual(adds(data), [500000, 0])
  assert.deepEqual(adds(withGoal(data, { ...laptop, done: TODAY, at: 5 })), [500000, 0], "finished")
  assert.deepEqual(adds(withoutGoal(data, "goal", 5)), [500000, 0], "removed")
  assert.deepEqual(adds(withoutGoal(unspent, "goal", 5)), [3000000, 2500000], "removed and never bought: it's free again")
  // With nowhere to go, what savings come to is written down, so what comes later still counts on top of it.
  const on = Date.parse(`${TODAY}T09:00:00+08:00`)
  const kept = withoutGoal(data, "goal", on)
  assert.deepEqual([kept.goals!.map((g) => g.id), kept.checks!.map((c) => [c.of, c.date, c.amount]), savingsOf(kept, TODAY).known], [["trip"], [["savings", TODAY, 500000]], true])
  assert.deepEqual(adds({ ...kept, entries: [...kept.entries, { ...save(TODAY, 1000), createdAt: on + 5 }] }), [600000, 100000])
  assert.deepEqual(adds(merge(data, kept)), [500000, 0], "another copy hears of it")
  // A savings balance you typed has all of it in it, so then the goal can really go.
  const typed = { ...data, checks: [{ id: "c", of: "savings" as const, date: "2026-12-02", at: 1e15, amount: 300000 }] }
  assert.deepEqual([withoutGoal(typed, "goal", 5).goals!.map((g) => g.id), adds(withoutGoal(typed, "goal", 5))[0]], [["trip"], 300000])
  // The goal that takes the rest gets it, also on another phone that hears of it later.
  const both = withGoal(unspent, { ...TRIP, rest: true, at: 6 })
  const removed = withoutGoal(both, "goal", 7)
  assert.deepEqual([removed.goals!.map((g) => [g.id, g.start]), held(removed)], [[["trip", 2000000]], { trip: 3000000 }])
  assert.deepEqual(held(merge(both, removed)), { trip: 3000000 })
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
  assert.equal(withGoal(book([], []), TRIP).goal, undefined, "a goal with an id of its own isn't that one")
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

const POTS: Pots = {
  total: 6000000,
  goals: [
    { goal: { id: "lap", name: "Laptop", amount: 4500000 }, saved: 4000000 },
    { goal: { id: "jp", name: "Japan trip", amount: 9000000 }, saved: 1500000 },
    { goal: { id: "ef", name: "Emergency fund", amount: 0 }, saved: 0 },
    { goal: { id: "old", name: "Phone", amount: 100, done: "2026-01-01" }, saved: 0 },
  ],
}
/** A line about savings in a few words: what it is, how much, for what, and from which goal. */
function says(line: string, savings: Pots | undefined = POTS): string {
  const context = { today: TODAY, savings, people: [{ name: "Ana", balance: 0 }] }
  return (readMany(line, context) ?? [readLine(line, context)])
    .map((r) => {
      if (r.kind !== "entry") return r.kind
      const { category, income, amount, note, goal, covered, people } = r.draft
      return [
        category === "savings" ? (income ? "out" : "in") : category,
        amount / 100,
        `(${note})`,
        goal === "" ? "savings" : goal,
        covered && covered / 100,
        people && `with ${people.map((p) => `${p.name || "others"} ${p.amount / 100}`).join(", ")}`,
      ]
        .filter((x) => x !== undefined)
        .join(" ")
    })
    .join(" + ")
}

test("a line names its goal, going in and coming out", () => {
  for (const [line, want] of Object.entries({
    "save 500 laptop": "in 500 (laptop) lap",
    "ipon 500 para sa japan": "in 500 (japan) jp",
    "Save 500 emergency": "in 500 (emergency) ef",
    "save 500": "in 500 ()",
    "save 500 phone": "in 500 (phone)",
    "save 500 laptop, 300 japan": "in 500 (laptop) lap + in 300 (japan) jp",
    "save laptop 500 and japan 300 yesterday": "in 500 (laptop) lap + in 300 (japan) jp",
    "save 500 laptop, 300 shoes": "in 500 (laptop, 300 shoes) lap",
    "withdraw 500 laptop": "out 500 (laptop) lap",
    "withdraw 500 from japan trip": "out 500 (japan trip) jp",
    "500 from laptop": "out 500 (laptop) lap",
    "took 500 from laptop fund": "out 500 (laptop) lap",
    "took 500 from laptop": "out 500 (laptop) lap",
    "kuha 500 sa ipon": "out 500 ()",
    "hulog sa alkansya 100 laptop": "in 100 (laptop) lap",
    "nagtabi ako 300 para sa emergency": "in 300 (emergency) ef",
    "save 500 laptop from alkansya": "in 500 (laptop) lap",
    "sahod 15000, save 2000 laptop": "income 15000 (sahod) + in 2000 (laptop) lap",
  }))
    assert.equal(says(line), want, line)
})

test("something bought with savings is spending that savings paid for", () => {
  for (const [line, want] of Object.entries({
    "laptop 39000 from savings": "shopping 39000 (laptop) lap",
    "Laptop 45000 from savings": "shopping 45000 (Laptop) lap 40000",
    "ticket 8000 from japan trip": "leisure 8000 (ticket) jp",
    "hotel 20000 from japan trip fund": "leisure 20000 (hotel) jp 15000",
    "used savings for medicine 700": "health 700 (medicine) savings",
    "gamit ipon tuition 90000": "bills 90000 (tuition) savings 60000",
    "medicine 700 from emergency fund": "health 700 (medicine) ef",
    "medicine 700 galing sa alkansya": "health 700 (medicine) savings",
    "hotel dec 3 to 5 2500 from japan trip": "leisure 2500 (hotel dec 3 to dec 5) jp",
    "hotel dec 20 to 22 2500 from japan trip": "leisure 2500 (hotel dec 20 to dec 22) jp",
    "shoes 1200, 500 from laptop": "shopping 1200 (shoes) lap 500",
    // Moving money isn't buying, and neither is lending it.
    "transfer 500 from savings": "out 500 ()",
    "took 500 from savings for laptop": "out 500 (laptop) lap",
    "lunch 150, 500 from laptop": "food 150 (lunch) + out 500 (laptop) lap",
    "borrowed 500 from savings": "out 500 (borrowed)",
    // What isn't savings stays what it was.
    "used laptop 15000": "shopping 15000 (used laptop)",
    "grab from laptop repair 200": "transport 200 (grab from laptop repair)",
    "grab from office 200": "transport 200 (grab from office)",
  }))
    assert.equal(says(line), want, line)
  assert.equal(says("laptop 39000 from savings", { total: 0, goals: [] }), "shopping 39000 (laptop) savings", "nothing logged there: your word counts")
})

/** What each line says with these goals open, each holding this many pesos. */
const pots = (held: Record<string, number>): Pots => ({
  total: Object.values(held).reduce((n, x) => n + x * 100, 0),
  goals: Object.entries(held).map(([name, saved]) => ({ goal: { id: name, name, amount: 9000000 }, saved: saved * 100 })),
})
const table = (name: string, held: Record<string, number>, lines: Record<string, string>) =>
  test(name, () => {
    for (const [line, want] of Object.entries(lines)) assert.equal(says(line, pots(held)), want, line)
  })

table(
  "whatever a goal is called, putting money in it and taking it out is about that goal",
  {
    "First 100k": 1000,
    "May 15 wedding": 1000,
    "Japan 2028": 1000,
    "50k challenge": 1000,
    "Emergency cash": 1000,
    GCash: 1000,
    "Move out": 9000,
    Paluwagan: 1000,
    "Condo deposit": 9000,
    "Niño party": 1000,
    Savings: 100,
  },
  {
    "save 500 first 100k": "in 500 (first 100k) First 100k",
    "save 500 may 15 wedding": "in 500 (may 15 wedding) May 15 wedding",
    "save 500 japan 2028": "in 500 (japan 2028) Japan 2028",
    "save 500 50k challenge": "in 500 (50k challenge) 50k challenge",
    "save 500 first 100k, 300 japan 2028": "in 500 (first 100k) First 100k + in 300 (japan 2028) Japan 2028",
    "withdraw 500 emergency cash": "out 500 (emergency cash) Emergency cash",
    "withdraw 500 gcash": "out 500 (gcash) GCash",
    "withdraw 500 paluwagan": "out 500 (paluwagan) Paluwagan",
    "paluwagan 500": "in 500 (paluwagan) Paluwagan",
    "move out 8000 from savings": "other 8000 (move out) Move out",
    "condo deposit 8000 from savings": "bills 8000 (condo deposit) Condo deposit",
    "save 500 nino party": "in 500 (nino party) Niño party",
    "cake 500 from nino party": "food 500 (cake) Niño party",
    "save 500 savings": "in 500 (savings) Savings",
    // "From savings" is all of them, whatever one of them is called.
    "medicine 700 from savings": "health 700 (medicine) savings",
    // Not about savings, so a name is only a word.
    "gcash load 100": "bills 100 (gcash load)",
    "wedding gift 1500": "shopping 1500 (wedding gift)",
  }
)

table(
  "moving savings between goals is one entry out and one in, and never spending",
  { Laptop: 40000, "Japan trip": 500 },
  {
    "transfer 500 from savings to japan trip": "out 500 () + in 500 (japan trip) Japan trip",
    "save 500 from savings to japan trip": "out 500 () + in 500 (japan trip) Japan trip",
    "transfer 500 from laptop to japan trip": "out 500 (laptop) Laptop + in 500 (japan trip) Japan trip",
    "transfer 500 from laptop to japan": "out 500 (laptop) Laptop + in 500 (japan trip) Japan trip",
    "transfer 500 to japan": "in 500 (japan) Japan trip",
    "transfer 500 from bdo to gcash": "hint",
    "move 500 to japan trip from laptop yesterday": "out 500 (laptop) Laptop + in 500 (japan trip) Japan trip",
    "transfer 500 to japan trip": "in 500 (japan trip) Japan trip",
    "put 500 in laptop": "in 500 (laptop) Laptop",
    "lipat 500 sa laptop": "in 500 (laptop) Laptop",
    "500 from savings to gcash": "out 500 (gcash)",
    "transfer 500 to ana": "other 500 (transfer to ana)",
  }
)

table(
  "words that say money came in, came back or was borrowed win over a goal's name",
  { Mama: 5000, Rent: 5000, Gas: 5000 },
  {
    "received 500 from mama": "income 500 (received from mama)",
    "allowance 3000 from mama": "income 3000 (allowance from mama)",
    "borrowed 700 from mama": "income 700 (borrowed from mama) with Mama 700",
    "gift from mama 500": "income 500 (gift from mama)",
    "500 from mama": "income 500 (from mama)",
    "income from rent 5000": "income 5000 (income from rent)",
    "refund from gas 50": "transport 50 (refund from gas)",
    "rent 5000": "bills 5000 (rent)",
    "gas 500": "transport 500 (gas)",
    "save 500 mama": "in 500 (mama) Mama",
    "gift 500 from mama savings": "shopping 500 (gift) Mama",
  }
)

table(
  "savings can pay for a split bill, a receipt or a loan",
  { Laptop: 40000, "Japan trip": 500 },
  {
    "dinner 1200 split 3 from laptop": "food 1200 (dinner) Laptop with others 800",
    "puregold 2000 from savings: food 1500, health 500": "food 2000 (puregold) savings",
    "lent ben 500 from my savings": "other 500 (lent ben) savings with Ben 500",
    "pautang kay ana 300 galing sa ipon": "other 300 (pautang kay ana) savings with Ana 300",
    "bayad utang kay ben 500 from ipon": "other 500 (bayad utang kay ben) savings with Ben 500",
    "laptop 39000 out of savings": "shopping 39000 (laptop) Laptop",
    "laptop 39000 paid with savings": "shopping 39000 (laptop) Laptop",
    "used 39000 of savings for laptop": "shopping 39000 (laptop) Laptop",
    "interest from savings 50": "in 50 (interest)",
    "interest 50 from savings account": "in 50 (interest)",
    "laptop 45000, 30000 from savings": "shopping 45000 (laptop) Laptop 30000",
    // Two things on one line don't use the same money twice.
    "laptop 30000 from savings, laptop case 20000 from savings": "shopping 30000 (laptop) Laptop + shopping 20000 (laptop case) Laptop 10000",
  }
)

test("an empty goal doesn't pay for what the other savings can", () => {
  assert.equal(says("laptop 45000 from savings", pots({ Laptop: 0, "Japan trip": 60000 })), "shopping 45000 (laptop) savings")
  assert.equal(says("ticket 8000 from japan trip", pots({ Laptop: 9000, "Japan trip": 0 })), "leisure 8000 (ticket) Japan trip", "unless the line says so")
})

test("the goal called exactly that wins, in whatever order they come", () => {
  for (const names of [
    ["Laptop bag", "Laptop"],
    ["Laptop", "Laptop bag"],
  ]) {
    const held = pots(Object.fromEntries(names.map((name) => [name, 1000])))
    assert.deepEqual(
      [says("save 500 laptop", held), says("save 500 laptop bag", held), says("save 500 bag", held)],
      ["in 500 (laptop) Laptop", "in 500 (laptop bag) Laptop bag", "in 500 (bag) Laptop bag"]
    )
  }
})

test("something savings will pay for later is written down when it happens", () => {
  const read = readLine("ticket 5000 from japan trip dec 20", { today: TODAY, savings: POTS })
  assert.deepEqual(read, { kind: "hint", text: "20 December hasn't come yet. Write it down when it does" })
})

test("a goal pays for the thing it's named after, and money moves between goals in any order of words", () => {
  const savings = pots({ Tablet: 20000, "Japan trip": 10000 })
  const goal = (name: string) => savings.goals.find((g) => g.goal.name === name)!.goal.id
  const [tablet, japan] = [goal("Tablet"), goal("Japan trip")]
  const read = (line: string) =>
    (readMany(line, { today: TODAY, savings }) ?? [readLine(line, { today: TODAY, savings })]).map((r) =>
      r.kind === "entry" ? [r.draft.category === "savings" ? (r.draft.income ? "out" : "in") : "bought", r.draft.amount / 100, r.draft.goal, r.draft.covered && r.draft.covered / 100] : r
    )
  for (const line of ["tablet 45000 from tablet savings", "tablet 45000 from tablet fund", "tablet 45000, 20000 from tablet fund"])
    assert.deepEqual(read(line), [["bought", 45000, tablet, 20000]], line)
  for (const line of ["flight 8000 from japan trip, hotel 9000 from japan trip", "flight 8000 from japan trip hotel 9000 from japan trip", "flight 8000 hotel 9000 from japan trip"])
    assert.deepEqual(read(line), [["bought", 8000, japan, undefined], ["bought", 9000, japan, 2000]], line) // prettier-ignore
  for (const line of ["transfer 500 tablet to japan", "transfer 500 to japan from tablet", "transfer 500 from tablet to japan", "move 500 tablet to japan trip"])
    assert.deepEqual(read(line), [["out", 500, tablet, undefined], ["in", 500, japan, undefined]], line) // prettier-ignore
  assert.deepEqual(read("kuha 500 sa tablet"), [["out", 500, tablet, undefined]])
  assert.deepEqual(read("sahod 18000, save 2000 tablet, 1000 japan"), [[...read("sahod 18000")[0] as unknown[]], ["in", 2000, tablet, undefined], ["in", 1000, japan, undefined]]) // prettier-ignore
})

test("changing another goal doesn't make the first one newer than it is", () => {
  const data = withGoal(book([], [LAPTOP, TRIP], { goal: { name: "Laptop", amount: 4500000 } }), { ...TRIP, amount: 1200000, at: 50 })
  assert.equal(data.stamps?.goal, undefined)
  assert.equal(withGoal(data, { ...LAPTOP, amount: 5000000, at: 60 }).stamps?.goal, 60)
})

test("pasted lines each use what the ones before them left", () => {
  const paste = (text: string) => readLines(text, { today: TODAY, savings: pots({ Laptop: 40000 }) }).readings.map((r) => r.draft.covered)
  assert.deepEqual(paste("laptop 30000 from savings\nlaptop bag 20000 from savings"), [undefined, 1000000])
  assert.deepEqual(paste("save 5000 laptop\nlaptop 45000 from savings"), [undefined, undefined])
})

test("the button on every goal writes a line that comes back to it", () => {
  const names = [
    "Laptop",
    "First 100k",
    "May 15 wedding",
    "GCash",
    "Emergency cash",
    "Mama",
    "Rent",
    "Savings",
    "Ipon",
    "Balance",
    "Refund",
    "Ana & Ben",
    "C++ course (2027)",
    "🏝️ Boracay",
    "Bahay ni Lola",
    "Dinner split 3",
  ]
  for (const name of names) {
    const held = pots({ [name]: 9000, Other: 9000 })
    const at = (line: string) => says(line, held)
    assert.ok(at(`save 500 ${name.toLowerCase()}`).startsWith("in 500 ") && at(`save 500 ${name.toLowerCase()}`).endsWith(` ${name}`), `${name}: ${at(`save 500 ${name.toLowerCase()}`)}`)
    assert.ok(at(`withdraw 500 ${name.toLowerCase()}`).startsWith("out 500 ") && at(`withdraw 500 ${name.toLowerCase()}`).endsWith(` ${name}`), `${name}: ${at(`withdraw 500 ${name.toLowerCase()}`)}`)
    if (!/savings|ipon/i.test(name))
      assert.ok(
        at(`${name.toLowerCase()} 5000 from savings`).endsWith(` ${name}`) && !/^(?:in|out) /.test(at(`${name.toLowerCase()} 5000 from savings`)),
        `${name}: ${at(`${name.toLowerCase()} 5000 from savings`)}`
      )
  }
})

test("money back for something savings paid for is matched to it", () => {
  const laptop: Entry = { id: "l", date: "2026-12-01", amount: 3900000, income: false, note: "asus laptop", category: "shopping", createdAt: 1, goal: "goal" }
  const refund = (pesos: number, note: string): Entry => ({ id: "r", date: "2026-12-08", amount: pesos * 100, income: true, note, category: "shopping", createdAt: 9 })
  const of = (r: Entry) => refundOf({ entries: [{ ...laptop, id: "older", date: "2026-11-01" }, laptop, r] }, r)?.id
  assert.deepEqual([of(refund(39000, "refund laptop")), of(refund(500, "refund from asus"))], ["l", "l"])
  assert.deepEqual([of(refund(40000, "refund laptop")), of(refund(500, "refund lazada")), of(refund(500, "refund"))], [undefined, undefined, undefined])
  assert.equal(refundOf({ entries: [{ ...laptop, goal: undefined }] }, refund(500, "refund laptop")), undefined, "this month paid for that one")
})

test("a goal named like someone you know leaves their name to them", () => {
  const savings: Pots = { total: 100000, goals: [{ goal: { id: "a", name: "Ana", amount: 100000 }, saved: 100000 }] }
  const read = readLine("500 from ana", { today: TODAY, savings, people: [{ name: "Ana", balance: 50000 }] })
  assert.ok(read.kind === "entry" && read.draft.people?.[0].name === "Ana")
})

test("what a saving does is said before it's saved, and what paid stays with the entry", () => {
  const preview = (line: string) => {
    const read = readLine(line, { today: TODAY, savings: POTS })
    return read.kind === "entry" ? previewOf(read.draft, TODAY, undefined, POTS) : read.kind
  }
  assert.equal(preview("save 500 laptop"), "Laptop then has ₱40,500 of ₱45,000")
  assert.equal(preview("withdraw 500 laptop"), "Laptop then has ₱39,500")
  assert.equal(preview("withdraw 45000 laptop"), "That's ₱5,000 more than Laptop holds")
  assert.equal(preview("laptop 39000 from savings"), "Paid from Laptop, not from your budget")
  assert.equal(preview("laptop 45000 from savings"), "₱40,000 of it from Laptop")
  assert.equal(preview("medicine 700 from savings"), "Paid from savings, not from your budget")
  const goals = POTS.goals.map((g) => g.goal)
  assert.equal(detailOf({ ...save("2026-12-01", 500, "jp"), note: "bonus" }, undefined, goals), "For Japan trip")
  assert.equal(detailOf({ ...save("2026-12-01", 500, "lap"), note: "laptop" }, undefined, goals), null, "its note says it")
  assert.equal(detailOf({ ...save("2026-12-01", 500, "gone"), note: "x" }, undefined, goals), null)
})
