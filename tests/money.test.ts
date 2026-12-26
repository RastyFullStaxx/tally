// The rules that have to hold for any notebook and any typed line, tried on thousands of random ones. A failure is shrunk
// to the smallest example that shows it. The seed is fixed so a deploy never fails by chance: `FUZZ=1 npm test` tries new
// ones, and more of them.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import * as fc from "fast-check"
import { restoreBackup, toBackup } from "../src/lib/backup.ts"
import { between, bookOf, monthBook, total } from "../src/lib/book.ts"
import { comingBills, dueBetween, likelyBills } from "../src/lib/bills.ts"
import { budgetPlan, carryInto, everyday, MOST_BACK } from "../src/lib/budget.ts"
import { cashNow } from "../src/lib/cash.ts"
import { dayInMonth, daysBetween, daysIn, fromDayNumber, dayNumber, monthOf, shiftDay, shiftMonth, weekday } from "../src/lib/dates.ts"
import { dayLine } from "../src/lib/day.ts"
import { ENOUGH_DAYS } from "../src/lib/forecast.ts"
import { capitalize, roundDown } from "../src/lib/format.ts"
import { savingsOf } from "../src/lib/goals.ts"
import { addEntries, newEntry } from "../src/lib/ledger.ts"
import { outOfGoal } from "../src/lib/changes.ts"
import { canAfford } from "../src/lib/advice/afford.ts"
import { questions } from "../src/lib/advice/ask.ts"
import { inHand, restOfToday } from "../src/lib/advice/saving.ts"
import type { Action, Line } from "../src/lib/advice/card.ts"
import { advise, LIMITS, shortlist, verdict } from "../src/lib/advice/rules.ts"
import { factsOf } from "../src/lib/advice/facts.ts"
import { EXPENSES, isExpenseId, fromSavings, isIncome, isSaving, mine, othersShare, readEntry, type Data, type Entry, type ExpenseId, type SavingGoal } from "../src/lib/model.ts"
import { MAX_AMOUNT } from "../src/lib/line/amounts.ts"
import { readLine, readLines, readMany } from "../src/lib/parse.ts"
import { peopleOf } from "../src/lib/people.ts"

fc.configureGlobal(process.env.FUZZ ? { numRuns: 20_000 } : { numRuns: 1500, seed: 20261225 })

const TODAY = "2026-12-25"
const START = dayNumber("2026-09-20")
const amounts = fc.oneof(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 100, max: 5_000_000 }), fc.constant(MAX_AMOUNT))
const notes = fc.oneof(fc.constantFrom("grab home", "rent", "netflix", "salary", "constructor", "__proto__", "", "☕", "=1+1", 'say "hi", ok'), fc.string({ maxLength: 12 }))
const names = fc.constantFrom("Ana", "ana", "Ben", "", "constructor", "Ñino")
const category = fc.constantFrom(...EXPENSES)
/** A category as an entry stores it, now and then one of your own. */
const PETS = "own:pets"
const filed = fc.record({ category, own: fc.constantFrom(undefined, undefined, PETS, "own:gone") }).map(({ category, own }) => (own ? { category, own } : { category }))

/** Any entry the app could hold: plain, split, shared, lent, borrowed, paid back, refunded, earned or saved. */
const entries = fc
  .array(
    fc.record({
      day: fc.integer({ min: 0, max: 96 }),
      amount: amounts,
      note: notes,
      filed,
      kind: fc.constantFrom("plain", "plain", "shared", "parts", "both", "lent", "borrowed", "income", "owed", "refund", "save", "unsave", "paid"),
      names: fc.array(names, { minLength: 1, maxLength: 3 }),
      parts: fc.array(filed, { minLength: 1, maxLength: 3 }),
      share: fc.double({ min: 0, max: 0.99, noNaN: true }),
    }),
    { maxLength: 40 }
  )
  .map((list) =>
    list.map((x, i): Entry => {
      const e: Entry = { id: `e${i}`, date: fromDayNumber(START + x.day), amount: x.amount, income: false, note: x.note, ...x.filed, createdAt: i + 1 }
      const people = (most: number) => {
        const each = Math.floor((most * x.share) / x.names.length)
        return each > 0 ? { people: x.names.map((name) => ({ name, amount: each })) } : {}
      }
      if (x.kind === "shared" || x.kind === "both") Object.assign(e, people(x.amount))
      if (x.kind === "parts" || x.kind === "both") {
        const each = Math.floor((mine(e) * x.share) / x.parts.length)
        if (each > 0) e.parts = x.parts.map((where) => ({ ...where, amount: each }))
      }
      if (x.kind === "lent") e.people = [{ name: x.names[0], amount: x.amount }]
      if (x.kind === "borrowed") Object.assign(e, { income: true, category: "income", people: [{ name: x.names[0], amount: x.amount }] })
      if (x.kind === "income" || x.kind === "owed") Object.assign(e, { income: true, category: "income" }, x.kind === "owed" ? people(x.amount) : {})
      if (x.kind === "refund") e.income = true
      if (x.kind === "save" || x.kind === "unsave") Object.assign(e, { category: "savings", income: x.kind === "unsave" })
      if (x.kind === "paid") Object.assign(e, { goal: "" }, i % 2 ? { covered: Math.max(1, Math.floor(e.amount * x.share)) } : {})
      if (e.covered === e.amount) delete e.covered
      if (!isExpenseId(e.category)) delete e.own
      return e
    })
  )

/** Tries a rule on random values. It has to be awaited, or a failure would land after its test had passed. */
const holds = async <T>(arbitrary: fc.Arbitrary<T>, rule: (x: T) => void, more: fc.Parameters<[T]> = {}) => fc.assert(fc.property(arbitrary, rule), more)
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

test("every month adds up the same three ways: by entry, by category and by day", async () => {
  await holds(entries, (list) => {
    const book = bookOf(list)
    for (const key of new Set(list.map((e) => monthOf(e.date)))) {
      const m = monthBook(book, key)
      const here = list.filter((e) => monthOf(e.date) === key)
      const spent = sum(here.map((e) => (isSaving(e) || isIncome(e) ? 0 : e.income ? -e.amount : Math.min(mine(e), e.amount - fromSavings(e)))))
      assert.equal(m.spent, spent)
      assert.equal(total(m.spends), spent)
      assert.equal(sum([...m.byCategory.values()]), spent)
      assert.equal(sum(m.daily), spent)
      assert.equal(m.daily.length, daysIn(key))
      assert.equal(m.income, sum(here.filter(isIncome).map(mine)))
    }
  })
})

test("no money is made or lost: earned, less spent, saved and owed, is what's in hand", async () => {
  await holds(entries, (list) => {
    const past = list.filter((e) => e.date <= TODAY)
    const months = [...bookOf(past).months.values()]
    const owed = sum(peopleOf(past).map((p) => p.balance))
    assert.equal(sum(months.map((m) => m.income - m.spent - m.saved)) - owed, cashNow({ entries: past }, TODAY).amount)
  })
})

test("carry-over stays within its bounds, and limits never promise more than there is", async () => {
  const budget = fc.record({ list: entries, amount: fc.integer({ min: 1, max: 5_000_000 }), food: fc.integer({ min: 1, max: 5_000_000 }), auto: fc.boolean() })
  await holds(budget, ({ list, amount, food, auto }) => {
    const data: Data = { entries: list, budget: amount, budgets: { "2026-09": { amount, at: 1, limits: { food: Math.min(food, amount) } } }, carry: { auto } }
    const carried = carryInto(data, "2026-12")
    assert.ok(carried <= amount && carried >= -Math.round(amount * MOST_BACK), String(carried))
    const plan = budgetPlan(data, "2026-12", TODAY)!
    assert.equal(plan.left, plan.available - plan.spent)
    assert.equal(sum(plan.limits.map((l) => l.spent)), plan.spent)
    assert.ok(plan.limits.every((l) => l.limit >= 0 && l.left === l.limit - l.spent))
    if (plan.available >= Math.min(food, amount)) assert.equal(sum(plan.limits.map((l) => l.limit)), plan.available)
  })
})

test("a backup brings everything back, and restoring it again changes nothing", async () => {
  await holds(entries, (list) => {
    if (!list.length) return
    const file = JSON.parse(toBackup({ entries: list, budget: 0 })!)
    const once = restoreBackup({ entries: [], budget: 0 }, file)
    assert.equal(once.skipped, 0)
    assert.deepEqual(
      once.data.entries.map((e) => [e.id, e.amount, mine(e)]),
      list.map((e) => [e.id, e.amount, mine(e)])
    )
    const twice = restoreBackup(once.data, file)
    assert.deepEqual([twice.added, twice.updated, twice.data.entries.length], [0, 0, list.length])
  })
})

test("advice never breaks its own limits, whatever is in the notebook", async () => {
  await holds(fc.record({ list: entries, budget: fc.constantFrom(0, 1, 300_000, 3_000_000) }), ({ list, budget }) => {
    const data: Data = { entries: list, budget }
    const facts = factsOf(data, TODAY)
    const cards = advise(facts)
    assert.ok(shortlist(cards).top.length <= 3)
    for (const c of cards) {
      assert.ok(c.headline.length <= LIMITS.headline, c.headline)
      assert.ok(c.reason.length <= LIMITS.reason, c.reason)
    }
    assert.doesNotMatch(JSON.stringify([cards, verdict(facts), dayLine(data, TODAY, TODAY)]), /NaN|undefined|Infinity/)
  })
})

/** A made-up life, simple enough to be likely and mixed enough to be awkward: days, pay, bills, goals, a budget, a balance. */
const lives = fc
  .record({
    today: fc.integer({ min: dayNumber("2026-09-01"), max: dayNumber("2027-01-31") }).map(fromDayNumber),
    past: fc.oneof(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 41, max: 170 })),
    food: fc.integer({ min: 40, max: 600 }),
    fun: fc.integer({ min: 0, max: 900 }),
    market: fc.constantFrom(0, 0, 300, 900, 2500), // a grocery run every week
    logged: fc.constantFrom(1, 1, 1, 0.9, 0.7, 0.45, 0.3),
    noise: fc.integer({ min: 1, max: 2 ** 30 }),
    pay: fc.record({ days: fc.constantFrom([], [30], [31], [5], [15, 30], [10, 25], [7, 14, 21, 28]), amount: fc.integer({ min: 1000, max: 40_000 }) }),
    extra: fc.array(
      fc.record({
        ago: fc.integer({ min: 0, max: 60 }),
        amount: fc.integer({ min: 20, max: 50_000 }),
        kind: fc.constantFrom("13th month", "gift", "reward", "refund", "lent ana", "laptop", "hospital"),
      }),
      {
        maxLength: 4,
      }
    ),
    bills: fc.uniqueArray(
      fc.record({
        name: fc.constantFrom("rent", "meralco", "converge", "netflix", "insurance", "phone plan", "gloan"),
        day: fc.integer({ min: 1, max: 31 }),
        amount: fc.integer({ min: 100, max: 15_000 }),
        paid: fc.integer({ min: 0, max: 6 }), // how many times, up to now
        plan: fc.constantFrom(null, null, "month", "month", "quarter", "year"),
        times: fc.constantFrom(undefined, undefined, undefined, 4),
        how: fc.constantFrom("plain", "plain", "plain", "split", "savings", "goal", "goal"),
        put: fc.constantFrom(0, 0.5, 1, 1.7), // how much of it is in its own goal, on top of what was paid from there
        first: fc.boolean(),
      }),
      { maxLength: 4, selector: (b) => b.name }
    ),
    budget: fc.oneof(fc.constant(0), fc.integer({ min: 1500, max: 60_000 })),
    limit: fc.constantFrom(0, 0, 0.1, 0.3),
    hand: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 40_000 }), fc.integer({ min: 0, max: 4000 })),
    goals: fc.constantFrom("none", "none", "rest", "first", "two"),
    taken: fc.constantFrom(0, 0, 0.4, 3), // taken out of savings without saying from which goal, or a balance that much lower
    counted: fc.boolean(),
  })
  .map(({ today, past, food, fun, market, logged, noise, pay, extra, bills, budget, limit, hand, goals, taken, counted }) => {
    let seed = noise
    const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const list: Entry[] = []
    const add = (date: string, pesos: number, note: string, x: Partial<Entry> = {}) =>
      list.push({ id: `l${list.length}`, date, amount: Math.round(pesos * 100), income: false, note, category: "other", createdAt: list.length + 1, ...x })
    const first = shiftDay(today, -past)
    const paidOn = (b: (typeof bills)[number]) => Array.from({ length: b.paid + 1 }, (_, k) => dayInMonth(shiftMonth(monthOf(today), -k), b.day)).filter((d) => d <= today && d >= first)
    for (let d = first; d <= today; d = shiftDay(d, 1)) {
      if (pay.days.some((day) => dayInMonth(monthOf(d), day) === d)) add(d, pay.amount, "salary", { income: true, category: "income" })
      for (const b of bills) {
        if (!paidOn(b).includes(d)) continue
        const half = { people: [{ name: "Ben", amount: Math.floor(b.amount / 2) * 100 }] }
        add(d, b.amount, b.name, {
          category: "bills",
          ...(b.how === "split" ? half : {}),
          ...(b.how === "savings" && d > shiftDay(today, -31) ? { goal: "" } : b.how === "goal" ? { goal: b.name } : {}),
        })
      }
      if (chance() > logged) continue
      add(d, food * (0.5 + chance()), "lunch", { category: "food" })
      if (chance() < 0.3 && fun) add(d, fun, "shopee", { category: "shopping" })
      if (market && weekday(d) === 6) add(d, market, "palengke", { category: "groceries" })
    }
    for (const { ago, amount, kind } of extra) {
      const income = { income: true, category: "income" as const }
      const how: Record<typeof kind, Partial<Entry>> = {
        "13th month": income,
        gift: income,
        reward: income,
        refund: { income: true, category: "shopping" },
        "lent ana": { people: [{ name: "Ana", amount: amount * 100 }] },
        laptop: { category: "shopping" },
        hospital: { category: "health" },
      }
      add(ago > past ? today : shiftDay(today, -ago), amount, kind, how[kind])
    }
    const goal = (id: string, name: string, x: Partial<SavingGoal>): SavingGoal => ({ id, name, amount: 2_000_000, at: 1, ...x })
    const laptop = goal("lap", "Laptop", goals === "first" ? { by: shiftDay(today, 100), from: first, first: true } : { rest: true, start: 300_000 })
    const ofBills = bills.filter((b) => b.how === "goal")
    for (const b of ofBills) add(first, b.amount * (list.filter((e) => e.goal === b.name).length + b.put) || 1, "", { category: "savings", goal: b.name })
    const own = ofBills.map((b, i) =>
      goal(b.name, b.name, { amount: b.amount * 100, by: shiftDay(today, 10 + i * 30), from: first, ...(b.first ? { first: true } : {}), ...(b.plan === "year" ? { again: "year" } : {}) })
    )
    if (goals !== "none") add(first, food * 5, "", { category: "savings", goal: "lap" })
    const inGoals = sum(list.filter(isSaving).map((e) => e.amount))
    if (taken && !counted) add(today, food * taken, "", { category: "savings", income: true })
    const row = { amount: budget * 100, at: 1, ...(limit ? { limits: { food: Math.round(budget * limit) * 100 } } : {}) }
    const data: Data = {
      entries: list,
      budget: budget * 100,
      ...(budget ? { budgets: { "2026-01": row } } : {}),
      planned: bills.flatMap((b, i) =>
        b.plan
          ? [
              {
                id: `p${i}`,
                name: b.name,
                amount: b.amount * 100,
                category: "bills" as const,
                every: b.plan,
                from: paidOn(b).at(-1) ?? shiftDay(today, b.day),
                ...(b.times ? { times: b.times } : {}),
                at: 1,
              },
            ]
          : []
      ),
      checks: [
        ...(hand === null ? [] : [{ id: "c", of: "cash" as const, date: today, at: 1e6, amount: hand * 100 }]),
        ...(taken && counted ? [{ id: "s", of: "savings" as const, date: today, at: 1e6, amount: Math.max(0, inGoals - food * taken * 100) }] : []),
      ],
      goals: [...(goals === "none" ? [] : [laptop]), ...(goals === "two" ? [goal("trip", "Trip", { by: shiftDay(today, 40), from: first })] : []), ...own],
    }
    return { data, today }
  })

/** The first amount in a text, in centavos. */
const figure = (text = "") => {
  const [, sign, pesos] = /(-?)₱([\d,.]*\d)/.exec(text) ?? []
  return pesos ? (sign ? -100 : 100) * Number(pesos.replaceAll(",", "")) : 0
}
const WARNS = ["cash-short", "cash-pace", "budget-over", "budget-heading"]

test("whatever the notebook, what's said about money lasting adds up and never contradicts itself", async () => {
  const seen = new Set<string>()
  const rule = ({ data, today, price, category }: { data: Data; today: string; price: number; category: ExpenseId }) => {
    const f = factsOf(data, today)
    const { plan, ahead, cash } = f
    const cards = advise(f)
    const card = (kind: string) => cards.find((c) => c.kind === kind)
    const asked = new Map(questions(f).map((q) => [q.id, q.reply]))
    const lasts = asked.get("lasts")
    const save = asked.get("save")
    const day = dayLine(data, today, today)
    const [short, pace, heading, payday, limit] = ["cash-short", "cash-pace", "budget-heading", "payday", "limit"].map(card)
    for (const c of cards) seen.add(c.kind)

    // One figure for the bills to come, and no day is promised more than there is once they're paid.
    if (plan) {
      assert.equal(plan.due, f.forecast.due)
      const works = / ([^ ]+) a day from tomorrow still works/.exec(day.detail)
      const each = [figure(works?.[1]), /a day from tomorrow/.test(heading?.headline ?? "") ? figure(heading!.headline) : 0]
      for (const n of each) if (n) assert.ok(n * f.daysAfter + plan.due <= plan.left, `${n} for ${f.daysAfter} days`)
      if (each[0] && each[1]) assert.equal(each[0], each[1])
      if (plan.left >= 0) assert.ok(figure(day.amount!) * plan.daysLeft + (figure(day.amount!) ? plan.due : 0) <= plan.left, "today")
    }
    // No amount to hold to is less than needs take, on Today or in Insights, and nobody is told to start with a category then.
    const holds = [day.detail, heading?.headline ?? ""].filter((text) => /still works|a day from tomorrow keeps you/.test(text))
    for (const text of holds) assert.ok(f.basics !== null && figure(text.split("past it. ").at(-1)) + 5000 >= f.basics, text)
    if (/^Needs alone/.test(heading?.headline ?? "")) {
      assert.doesNotMatch(heading!.reason, /Start with/)
      assert.doesNotMatch(day.detail, /still works/)
      seen.add("needs alone")
    }
    if (cash.known)
      for (const text of [pace?.headline, lasts?.headline, /([^ ]+) a day gets you/.exec(lasts?.detail ?? "")?.[1]])
        if (figure(text)) assert.ok(figure(text) * (ahead.days + (/from tomorrow/.test(text!) ? 0 : 1)) + ahead.dueTotal <= cash.amount, text)
    // Today never gives more than there is in hand, shared by the days it has to last, and doesn't call that enough when it isn't.
    if (cash.known && cash.amount > -5000 && plan) {
      const spent = everyday(between(f.book.spends, today, today))
      if (figure(day.amount!)) assert.ok((figure(day.amount!) + spent) * (ahead.days + 1) + ahead.dueTotal <= cash.amount + spent + 100, `${day.amount} of ${cash.amount}`)
      if (short) assert.doesNotMatch(day.detail, /still works/)
    }
    // Nor does a yes come with less a day than needs take. Amounts are rounded down, to ₱50 at most.
    if (cash.known && ahead.days) for (const text of [pace?.headline, lasts?.headline]) if (/^(Yes, )?₱/.test(text ?? "") && / a day /.test(text!)) assert.ok(figure(text) + 5000 > f.basics!, text)
    const spread = figure(/about ([^ ]+) a day/.exec(payday?.reason ?? "")?.[1])
    if (payday && short) assert.ok(payday.saves === undefined, "two cards on the same money")
    if (spread) assert.ok(spread * (ahead.days + 1) + ahead.dueTotal <= figure(payday!.why.find(([l]) => l === "In hand" || l === "Left of it")![1]) + 50, payday!.reason)

    // What a goal holds pays its bill once: a bill never costs more than its price, and the parts are all of it.
    const coming = dueBetween(comingBills(data, today), today, ahead.end)
    for (const { bill, amount, hand, held } of coming) assert.ok(hand + held === (bill.whole ?? bill.amount) && amount >= 0 && amount <= Math.min(hand, bill.amount), JSON.stringify(bill))
    assert.deepEqual([sum(coming.map((d) => d.hand)), sum(coming.map((d) => d.held))], [ahead.dueTotal, ahead.held])
    for (const g of f.pots.goals) {
      const held = sum(coming.filter((d) => d.bill.pot?.goal.id === g.goal.id).map((d) => d.held))
      assert.ok(held <= Math.max(0, g.saved), `${g.goal.name} pays ${held} and holds ${g.saved}`)
      // What a goal still needs is what isn't there and wasn't bought.
      const named = data.entries.filter((e) => e.goal === g.goal.id && !isSaving(e) && e.date >= g.since)
      assert.equal(g.left, Math.max(0, g.goal.amount - g.saved - (g.goal.again ? 0 : sum(named.map(fromSavings)))), g.goal.name)
    }
    if (ahead.held) seen.add("a goal that pays a bill")
    // Nobody is asked to put aside more than half of what's free.
    for (const c of [payday, card("cushion")]) {
      const asked = c?.action?.do.type === "write" ? Number(/^save (\d+)/.exec(c.action.do.text)?.[1] ?? 0) * 100 : 0
      if (asked && cash.known) assert.ok(asked <= (cash.amount - ahead.need) / 2 + 50 || c!.why.some(([l]) => l.endsWith("this one too")), c!.headline)
    }

    // Without a payday nothing is said to be needed until one, and the bills right after the days looked at aren't forgotten.
    const every = JSON.stringify([cards, [...asked]])
    if (!ahead.payday) assert.doesNotMatch(every, /until pay\b|to payday|Pay usually comes/)
    const after = total(ahead.after)
    if (after && cash.known) {
      if (save)
        assert.equal(
          /safe to put aside/.test(save.headline),
          roundDown((cash.amount - ahead.dueTotal - Math.max(f.basics!, f.forecast.rate) * ahead.days - restOfToday(f) - after) / 2) >= 5000,
          save.headline
        )
      if (lasts?.headline.startsWith("Yes, ")) assert.ok(cash.amount - ahead.need >= after, lasts.headline)
      seen.add("a bill right after an unknown payday")
    }

    // A yes isn't taken back once it's logged.
    const answer = canAfford(price, f)
    if (answer.verdict === "yes") {
      if (cash.known) assert.ok(cash.amount - ahead.need - price >= after, "a bill right after it isn't covered")
      const bought = newEntry({ amount: price, income: false, note: "brand new thing", category }, today, "new", 1)
      const warned = advise(factsOf(addEntries(data, [bought]), today)).filter((c) => WARNS.includes(c.kind) && !card(c.kind))
      assert.deepEqual(warned.map((c) => c.headline), [], "a warning right after a yes") // prettier-ignore
    }
    // What each day after it can take leaves room for the bills right after those days, or the answer is about them.
    const near = figure(/stays? near (₱[\d,]+)/.exec(answer.detail)?.[1])
    if (near && f.basics) assert.ok(near + 100 >= f.basics, answer.detail)
    if (cash.known && answer.verdict !== "no" && !/^Yes, but then come/.test(answer.headline)) assert.ok(cash.amount - ahead.need - price >= after, answer.headline)
    if (near && answer.sums[0][0] === "In hand") assert.ok((near - 50) * ahead.days + ahead.dueTotal + after + price <= cash.amount, answer.detail)
    // Something dearer never gets a better answer, and never loses what was said about a cheaper one.
    const rank = ({ verdict, headline }: ReturnType<typeof canAfford>) => (/^Yes, but then/.test(headline) ? 1.5 : { yes: 3, tight: 2, no: 1, unknown: 0 }[verdict])
    const dearer = canAfford(price * 2, f)
    assert.ok(rank(dearer) <= rank(answer), `${price}: ${answer.headline}, and twice that: ${dearer.headline}`)
    // "It fits better after pay" is only said of what the next pay can take, unless it's as small as a day's spending.
    const [next, then] = f.pay?.coming ?? []
    if (then && /after that\.$|more than one pay/.test(answer.detail)) {
      const due = sum(dueBetween(comingBills(data, today), today, shiftDay(then, -1)).flatMap((d) => (d.date >= next ? [d.hand] : [])))
      const leaves = (cash.known ? cash.amount : inHand(f)!) + (f.pay!.usual ?? f.pay!.last.amount) - ahead.need - due - (f.basics ?? 0) * daysBetween(next, then)
      if (/after that/.test(answer.detail)) assert.ok(price <= Math.max(leaves, 20000, f.forecast.rate || f.basics || 0), answer.detail)
      else assert.ok(price > leaves, answer.detail)
      seen.add(/after that/.test(answer.detail) ? "fits after pay" : "more than one pay")
    }

    // Doing what the card about goals says, for as long as it's there, closes the gap, and no goal goes below zero for it.
    const goalsShort = card("goals-short")
    if (goalsShort) {
      let now = data
      let left = goalsShort.figure!
      for (let step = 0, next: typeof goalsShort | undefined = goalsShort; next; step++) {
        const way: Action = next.action!.do
        const pots = savingsOf(now, today).goals
        if (way.type === "loosen") now = addEntries(now, outOfGoal(way.id, way.amount, today, [`out${step}`, `back${step}`], 2e6 + step))
        else if (way.type === "entry") {
          const line = now.entries.find((e) => e.id === way.id)!
          const from = pots.find((g) => !g.goal.done && g.saved >= line.amount)!.goal.id
          now = { ...now, entries: now.entries.map((e) => (e === line ? { ...e, goal: from } : e)) }
        } else assert.fail(way.type)
        for (const g of savingsOf(now, today).goals) assert.ok(g.saved >= Math.min(0, pots.find((p) => p.goal.id === g.goal.id)!.saved), `${next.headline}: ${g.goal.name} holds ${g.saved}`)
        const gap = -savingsOf(now, today).free
        assert.ok(gap < left && step < 9, `${next.headline} and still ${gap}`)
        left = gap
        seen.add(`goals-short, ${way.type}`)
        next = advise(factsOf(now, today)).find((c) => c.kind === "goals-short")
      }
      assert.ok(left <= 10000 || savingsOf(now, today).total + left <= 0, `the gap ends at ${left}, and the goals still hold something`)
    }
    for (const c of cards) if (c.action?.do.type === "ask") assert.ok(asked.has(c.action.do.id), `${c.action.label} has no answer`)

    // One word on whether it lasts.
    const free = canAfford(0, f)
    const said = JSON.stringify([...cards, save])
    const good = lasts?.headline.startsWith("Yes") || /are covered|safe to put aside/.test(said)
    if (short || lasts?.headline.startsWith("Not")) assert.ok(!good && !pace && (!cash.known || free.verdict === "no"), "it lasts, and it doesn't")
    if (lasts?.headline.startsWith("Yes")) assert.notEqual(free.headline, "Not from what's in hand")
    const over = card("budget-over") || heading || /over/.test(verdict(f).headline)
    if (over) assert.ok(!/itself still holds/.test(said) && free.verdict !== "yes", "the budget holds, and it doesn't")
    if (/use up what's left/.test(heading?.headline ?? "")) assert.ok(!/still works/.test(day.detail) && !/daily amount leaves room/.test(said))
    // Days nobody logged are never good news.
    if (f.complete.share < ENOUGH_DAYS) assert.ok(!good && answer.verdict !== "yes" && !card("cushion"))

    // A bill that isn't sure is called likely wherever it's named.
    const unsure = ahead.due.filter((d) => !d.bill.sure).map((d) => capitalize(d.bill.name))
    for (const name of ["coming", "fixed"])
      for (const [label] of asked.get(name)?.sums ?? []) if (likelyBills(data, today).some((b) => label.endsWith(capitalize(b.name)))) assert.fail(`${label} isn't sure`)
    for (const text of [short, payday].flatMap((c) => (c ? [c.headline, c.reason, ...c.why.map((w) => w.join(" "))] : []))) if (unsure.some((name) => text.includes(name))) assert.match(text, /likely/)

    // The rows under a figure add up to it, give or take the rounding to whole pesos.
    const adds = (what: string, rows: Line[] | undefined, start: string | null, taken: RegExp, end: number | string) => {
      if (!rows) return
      const of = (label: RegExp) => sum(rows.filter(([l]) => label.test(l)).map(([, v]) => figure(v)))
      const left = start ? figure(rows.find(([l]) => l.startsWith(start))![1]) - of(taken) : of(taken)
      const want = typeof end === "number" ? end : figure(rows.find(([l]) => l === end)![1])
      assert.ok(Math.abs(left - want) <= 60 * (rows.length + 1), `${what}: ${left} is not ${want} in ${JSON.stringify(rows)}`)
    }
    adds("cash", short?.why, "In hand", /^(Bills|Likely|Needs)/, -(short?.figure ?? 0))
    adds("save", save?.sums, save && cash.known ? "In hand" : "Left of the last pay", /^(?!In hand|Left of|Paid from|Free)/, "Free")
    adds("heading", heading?.id.startsWith("budget-heading") ? heading.why : undefined, null, /^(Spent|Bills|Likely bills|Everyday|December)/, "Likely total")
    const gone = card("budget-over")
    adds("over", gone?.id.startsWith("budget-over") ? gone.why : undefined, "Budget", /^(Kept|Spent)/, -(gone?.figure ?? 0))
    adds("limit", limit?.id.startsWith("limit-over") ? limit.why : undefined, "Limit", /^Spent/, -(limit?.figure ?? 0))
    const due = card("bill-due")
    adds("bills", due?.id.startsWith("bills-due") ? due.why : undefined, null, /^(?!Set aside)/, due?.figure ?? 0)
    adds("goals", card("goals-short")?.why, null, /./, f.pots.total - f.pots.free)
    for (const id of ["coming", "fixed", "owing"]) adds(id, asked.get(id)?.sums, null, /./, figure(asked.get(id)?.headline))
    const last = asked.get("last-pay")
    adds("last pay", last?.sums, null, /^(?!Came in|Put aside)/, figure(last?.headline) + figure(/and ([^ ]+) more$/.exec(last?.headline ?? "")?.[1]))
    const leaves = answer.sums.find(([l]) => l.startsWith("Leaves"))
    if (leaves) {
      const [start, ...rest] = answer.sums
      const taken = sum(rest.filter(([, v]) => v.startsWith("-")).map(([, v]) => figure(v)))
      const over = Number(/for (\d+) day/.exec(leaves[0])?.[1] ?? 1) // or for today
      assert.ok(Math.abs(figure(start[1]) + taken - figure(leaves[1]) * over) <= 60 * (over + 4), JSON.stringify(answer.sums))
    }
    for (const c of cards) assert.ok(c.headline.length <= LIMITS.headline && c.reason.length <= LIMITS.reason && (c.action?.label.length ?? 0) <= LIMITS.label, `${c.headline} | ${c.reason}`)
  }
  const cases = fc.record({ life: lives, price: fc.oneof(fc.integer({ min: 1, max: 60_000 }), fc.integer({ min: 60_000, max: 2_000_000 })), category }).map(({ life, ...x }) => ({ ...life, ...x }))
  // Each one is read three times over, so there are fewer of them.
  await holds(cases, rule, { numRuns: process.env.FUZZ ? 6000 : 500 })
  for (const kind of [
    ...WARNS,
    "payday",
    "limit",
    "bill-due",
    "big-bill",
    "a goal that pays a bill",
    "a bill right after an unknown payday",
    "goals-short, entry",
    "goals-short, loosen",
    "needs alone",
    "fits after pay",
    "more than one pay",
  ])
    assert.ok(seen.has(kind), `no notebook had ${kind}`)
})

const word = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.constantFrom(
      ..."coffee grab lunch rent salary bonus ana ben mama and at with to from kay ni si may utang bayad lent lent me borrowed paid back owes owe split save withdraw refund balance total + - , : ; & 1/2 7/11 dec 3 2026 yesterday kahapon last friday ₱ php".split(
        " "
      )
    ),
  },
  { weight: 3, arbitrary: fc.oneof(fc.integer({ min: 0, max: 99_999 }).map(String), fc.constantFrom("1,250.50", "25k", "p150", "0.01", "120+80", "-50", "1,25", "99999999999")) },
  { weight: 1, arbitrary: fc.string({ maxLength: 8 }) }
)
const lines = fc.array(word, { maxLength: 9 }).map((w) => w.join(" "))
const people = fc.array(fc.record({ name: names, balance: fc.integer({ min: -100_000, max: 100_000 }) }), { maxLength: 3 })

test("any line at all is read without breaking, and what it saves can be loaded again exactly", async () => {
  await holds(fc.record({ text: lines, people }), ({ text, people }) => {
    const one = readLine(text, { today: TODAY, people })
    const all = [one, ...(readMany(text, { today: TODAY, people }) ?? []), ...readLines(text, { today: TODAY, people }).readings]
    for (const r of all) {
      if (r.kind !== "entry") continue
      const { draft } = r
      assert.ok(Number.isSafeInteger(draft.amount) && draft.amount > 0 && draft.amount <= MAX_AMOUNT)
      assert.ok(othersShare(draft) + sum((draft.parts ?? []).map((p) => p.amount)) <= draft.amount)
      assert.ok(!r.date || r.date <= TODAY, "never in the future")
      const saved = { id: "x", date: r.date ?? TODAY, createdAt: 1, ...draft }
      assert.deepEqual(readEntry(JSON.parse(JSON.stringify(saved))), JSON.parse(JSON.stringify(saved)))
    }
  })
})
