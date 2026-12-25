// The advisor. Each rule is checked on a notebook made for it, then every card on hundreds of days of made-up lives.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { canAfford } from "../src/lib/advice/afford.ts"
import { questions } from "../src/lib/advice/ask.ts"
import { factsOf, paydays } from "../src/lib/advice/facts.ts"
import { advise, LIMITS, runsOut, shortlist, verdict, type Card } from "../src/lib/advice/rules.ts"
import { setBudget } from "../src/lib/budget.ts"
import { pad, shiftDay } from "../src/lib/dates.ts"
import { readLine } from "../src/lib/parse.ts"
import { markLoans } from "../src/lib/tidy.ts"
import type { Data, Entry } from "../src/lib/model.ts"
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
  const data = book([...daily("2026-10-01", "2026-12-15", 500), ...daily("2026-12-01", "2026-12-15", 100, "movie", { category: "leisure" })], { budget: 1550000 })
  const card = kind(data, "2026-12-15", "budget-heading")!
  assert.match(card.headline, /₱\d+ a day from tomorrow keeps you inside/)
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
  assert.equal(kind(told, "2026-12-10", "cash-short")!.headline, "₱2,000 has to last until 1 Jan", "nobody knows when pay comes")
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
  const line = readLine((card.action!.do as { text: string }).text, { today: "2026-12-20" })
  assert.ok(line.kind === "entry" && line.draft.category === "savings" && line.draft.note === "car insurance")
  const some = kind(book([...data.entries, entry("2026-12-16", 6000, "car insurance", { category: "savings" })], { planned }), "2026-12-20", "big-bill")!
  assert.match(some.reason, /^₱2,000 from each of the next 3 paydays covers the rest of it/)
  assert.equal(kind(data, "2026-10-01", "big-bill"), undefined, "four months is soon enough")
})

test("a limit you set gets followed up", () => {
  const entries = [...daily("2026-10-01", "2026-12-20", 200), entry("2026-12-10", 2900, "shirts", { category: "shopping" })]
  const data = (extra: Entry[] = []) => setBudget(book([...entries, ...extra]), "2026-12", 2500000, { shopping: 300000 }, 1)
  assert.equal(kind(data(), "2026-12-20", "limit")!.headline, "₱100 left for shopping")
  const over = kind(data([entry("2026-12-19", 500, "socks", { category: "shopping" })]), "2026-12-20", "limit")!
  assert.deepEqual([over.group, over.headline], ["now", "Shopping is ₱400 past its limit"])
  const january = { ...data(), entries: [...entries, ...daily("2026-12-21", "2027-01-03", 200)] }
  assert.equal(kind(january, "2027-01-03", "limits-kept")!.headline, "Shopping stayed inside")
})

test("bills close together are said together, and only a late one is urgent", () => {
  const plan = (id: string, name: string, amount: number, from: string) => ({ id, name, amount: amount * 100, category: "bills" as const, every: "month" as const, from, at: 1 })
  const data = book(daily("2026-10-01", "2026-12-18", 200), { planned: [plan("a", "Globe", 999, "2026-12-19"), plan("b", "Spotify", 169, "2026-12-21")] })
  const card = kind(data, "2026-12-18", "bill-due")!
  assert.deepEqual([card.group, card.headline, card.reason], ["soon", "2 bills by 21 Dec, ₱1,168", "Globe tomorrow and Spotify on 21 Dec."])
  assert.equal(kind({ ...data, entries: [...data.entries, ...daily("2026-12-19", "2026-12-20", 200)] }, "2026-12-20", "bill-due")!.group, "now")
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
  assert.equal(kind(data, "2026-12-10", "over-income")!.headline, "₱6,400 more went out than came in")
  const owe = kind(data, "2026-12-10", "you-owe")!
  assert.equal(owe.headline, "You owe Mama ₱5,000")
  const line = readLine((owe.action!.do as { text: string }).text, { today: "2026-12-10", people: [{ name: "Mama", balance: -500000 }] })
  assert.ok(line.kind === "entry" && !line.draft.income && line.draft.people?.[0].name === "Mama")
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
  assert.equal(kind(book([...data.entries, pay("2026-12-20", 8000, "13th month")]), "2026-12-26", "thirteenth"), undefined)
  assert.equal(kind(book([...daily("2026-08-01", "2026-12-26", 200), pay("2026-11-15", 9000, "freelance")]), "2026-12-26", "thirteenth"), undefined)
})

test("someone who still owes you after two weeks", () => {
  const data = book([entry("2026-11-01", 2000, "ana borrowed", { category: "other", people: [{ name: "Ana", amount: 200000 }] }), entry("2026-12-01", 100)])
  assert.match(kind(data, "2026-12-05", "owed")!.headline, /Ana still owes you ₱2,000/)
  assert.equal(kind(data, "2026-11-10", "owed"), undefined)
})

test("old lines that were loans can be put right in one tap", () => {
  const data = book([entry("2026-12-01", 3000, "ana borrowed", { category: "other" }), entry("2026-12-02", 500, "borrowed book fine", { category: "other" }), entry("2026-12-03", 100)])
  const card = kind(data, "2026-12-05", "lent-before")!
  assert.match(card.headline, /One old line/)
  assert.equal(card.action?.do.type, "loans")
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
  assert.deepEqual([spent.headline, spent.detail], ["December's budget is used up already", "With this it would be ₱650 past it."])
  for (const day of ["2026-12-31", "2026-12-01"]) assert.doesNotMatch(JSON.stringify(canAfford(99_999_999_900, factsOf(data, day))), /NaN|Infinity|null/)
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
      if (c.action?.do.type === "write") assert.equal(readLine(c.action.do.text, { today }).kind, "entry", c.action.do.text)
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
