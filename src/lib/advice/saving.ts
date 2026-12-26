// Putting money aside: on payday, for a big bill ahead, for a goal. One ask at a time, always named, never more than half
// of what's free once bills and needs until the next pay are covered.
import { between, total } from "../book.ts"
import { billWord, type Bill } from "../bills.ts"
import { everyday } from "../budget.ts"
import { cashSince } from "../cash.ts"
import { daysBetween, fullDate, longDate, monthName, monthOf, shortDate } from "../dates.ts"
import { ENOUGH_DAYS } from "../forecast.ts"
import { formatPesoWhole as pesos, roundDown } from "../format.ts"
import { isUsed, likelyMonth } from "../goal-plans.ts"
import { goalOf, type GoalState, type Reach } from "../goals.ts"
import { CADENCES } from "../model.ts"
import { median } from "../needs.ts"
import { wordsOf } from "../words.ts"
import type { Action, Line, Rule } from "./card.ts"
import { budgetDay, days, down, dueRow, line, row, rows, seeDue, short, untilPay, up } from "./card.ts"
import { SALARY } from "../pay.ts"
import { fullMonths, isStale, type Facts } from "./facts.ts"
import { cashShort } from "./safety.ts"

/** How many paydays there still are up to a date, or null when nobody knows when pay comes. */
const paydaysTo = ({ pay }: Facts, date: string): number | null => (pay?.next ? pay.coming.filter((d) => d <= date).length : null)

/** What's in hand, or without a balance what's left of the pay that just came, for someone who earns more than they spend. */
export function inHand({ cash, pay, window, data, today }: Facts): number | null {
  if (cash.known) return cash.amount
  return pay && window && window.income > window.spent && pay.sinceDays <= (pay.gap ?? 30) ? cashSince(data, pay.last.date, today) : null
}

/** What the days until pay take when they go on as they do: your usual pace, and never less than needs. */
export const dayCost = (f: Facts) => Math.max(f.basics ?? 0, f.forecast.rate)
/** What's left of today's needs. Before lunch, the money for it isn't free. */
export const restOfToday = (f: Facts) => Math.max(0, (f.basics ?? 0) - everyday(between(f.book.spends, f.today, f.today)))
/** The least that's worth asking to put aside. */
export const LEAST = 5000

/**
 * What's free today once bills and the days until the next payday are covered, with what that pay will be short of, and
 * without a payday the bills right after the days looked at too. Null when the notebook can't say: before it's known what a day of needs costs, and with half of the
 * days missing or a stretch of them since the money was counted, unless even the needs that were logged are too much.
 */
export function spare(f: Facts): number | null {
  const have = inHand(f)
  if (have === null || f.basics === null) return null
  const free = have - f.ahead.dueTotal - dayCost(f) * f.ahead.days - restOfToday(f) - total(f.ahead.after) - f.short
  return free > 0 && (f.complete.share < ENOUGH_DAYS || isStale(f)) ? null : free
}

/** Pay of the last days, that nothing was put aside from yet: the payday card is about this one. */
const justPaid = ({ pay, book, today }: Facts) =>
  !!pay && pay.sinceDays <= 2 && total(between(book.incomes, pay.last.date, pay.last.date)) >= 50000 && !between(book.savings, pay.last.date, today).some((s) => s.amount > 0)

/**
 * `turns` are the paydays still to come before it. `last` is when pay just came and there are none: then all of it is due from
 * this one. `goal` is the one it's saved for in, and `used` is one that paid the last of these. `loose` is what was saved for
 * it without one.
 */
export type BigBill = { bill: Bill; left: number; saved: number; step: number; turns: number | null; last: boolean; goal: GoalState | null; used: GoalState | null; loose: string[] }

/**
 * The big bills that aren't monthly ones, 10 days to 4 months away, and what each payday takes to have them ready. Soonest
 * first. One with a goal stays until its last payday, however near that is.
 */
export function bigBillsAhead(f: Facts): BigBill[] {
  // Only what no goal holds: a peso that's in one can't be a bill's too.
  const free = f.book.savings.filter((s) => goalOf(s, f.data.goals ?? []) === null)
  const fresh = justPaid(f) ? 1 : 0
  return f.bills.flatMap((bill) => {
    const away = daysBetween(f.today, bill.due)
    const rare = bill.every === "quarter" || bill.every === "year" || bill.times === 1
    if (!rare || bill.left === 0 || away < 0 || away > 120 || bill.amount < 100000 || (f.usual && bill.amount < f.usual.spent * 0.1)) return []
    const own = f.pots.goals.find((g) => g.goal.id === bill.pot?.goal.id) ?? null
    // A goal that paid the last one has done its job.
    const used = own && isUsed(own) ? own : null
    const goal = used ? null : own
    const name = wordsOf(bill.name)
    const loose = goal ? [] : free.filter((s) => (!bill.last || s.date > bill.last) && name.every((w) => wordsOf(s.note).includes(w)))
    const saved = Math.max(0, goal ? goal.saved : total(loose))
    const left = bill.amount - saved
    const turns = paydaysTo(f, bill.due)
    // Due before the next pay, it's simply one of the bills to keep money for, unless a goal still waits for this pay's part.
    const last = !!goal && !!fresh && turns === 0
    if (left <= 0 || (!last && (turns === 0 || away < 10))) return []
    return [{ bill, left, saved, turns, last, step: up(left / (turns === null ? Math.max(1, Math.floor(away / 7)) : turns + fresh), 50), goal, used, loose: loose.map((s) => s.id) }]
  })
}

/** Money for a bill goes into a goal of its own with what was saved for it, so it's only counted there. The goal's card takes over from this one. */
const asGoal = ({ bill, used, loose }: BigBill): Action => ({
  type: "goals",
  ...(used ? { id: used.goal.id } : {}),
  goal: { name: bill.name, amount: bill.amount, by: bill.due, ...(bill.every === "year" ? { again: "year" } : {}), ...(loose.length ? { loose } : {}) },
})

const weeksTo = (f: Facts, date: string) => Math.round(daysBetween(f.today, date) / 7)

export const bigBill: Rule = (f) => {
  const big = bigBillsAhead(f).find((b) => !b.goal)
  if (!big) return null
  const { bill, left, saved, step, turns } = big
  const weeks = weeksTo(f, bill.due)
  const free = spare(f)
  const once = step >= left
  const later = turns === 1 ? "the next" : `each of the next ${turns}`
  const each =
    turns === null
      ? once
        ? `${pesos(left)} by then`
        : `About ${pesos(step)} a week`
      : once
        ? `${pesos(left)} from the next payday`
        : `${pesos(step)} from ${justPaid(f) ? `this pay and ${later}` : `${later} paydays`}`
  // Saving for it only helps when today's bills and needs are safe.
  const can = free === null || free >= step
  return {
    id: `big-bill:${bill.key}:${bill.due}`,
    group: "look",
    figure: left,
    saves: can,
    headline: `${short(bill.name, 16)} in ${weeks <= 1 ? "a week" : `${weeks} weeks`}: ${pesos(bill.amount)}`,
    reason: `${each} covers ${saved ? "the rest of it" : "it"}${once ? "" : " without a dent in that month"}.`,
    action: can ? { label: "Make it a goal", do: asGoal(big) } : { label: "See the bill", do: { type: "bills" } },
    why: [["Due", longDate(bill.due)], ["Amount", pesos(bill.amount)], ...row("Set aside for it", saved), ...(turns ? [["Paydays before it", String(turns)] as Line] : [])],
  }
}

/** The share to put aside next: three points above what you manage now, from 5% to 20%. */
const nextRate = (f: Facts) => Math.min(20, Math.max(5, Math.floor(f.window && f.window.income > 0 ? (f.window.saved / f.window.income) * 100 : 0) + 3))

/** The goal the next saving is for: one that still asks for something this month, else the one that takes the rest. */
export const nextGoal = (f: Facts): GoalState | null => {
  const open = f.pots.goals.filter((g) => !g.done)
  return open.find((g) => g.need > g.put) ?? open.find((g) => g.goal.rest) ?? open[0] ?? null
}

/**
 * How much more went out than came in over the last three whole months, or null when it didn't, or when they can't say. By
 * whole months, because where the paydays fall in the last 90 days can make a saver look short.
 */
export function shortfall(f: Facts): { gap: number; income: number; spent: number } | null {
  const months = fullMonths(f.book, f.month, 3)
  if (months.length < 3 || months.filter((m) => m.income > 0).length < 2) return null
  const [income, spent] = [months.reduce((n, m) => n + m.income, 0), months.reduce((n, m) => n + m.spent, 0)]
  return spent > income * 1.03 && spent - income >= 100000 ? { gap: spent - income, income, spent } : null
}

/** Over budget, owing someone ₱500 or more, or spending more than comes in: then pay has other work to do first. */
export const isTight = (f: Facts) => (!!f.plan && f.plan.left < 0) || f.people.some((p) => p.name && p.balance <= -50000) || shortfall(f) !== null

/** Pay that just came in: what it has to cover, or one amount for one named thing. */
export const payday: Rule = (f) => {
  const { pay, ahead } = f
  if (!pay || !justPaid(f)) return null
  const came = total(between(f.book.incomes, pay.last.date, pay.last.date))
  const free = spare(f)
  const until = ahead.payday && untilPay(f)
  // A part of this pay is spoken for: the next one has more to carry than it brings. Only what's really there can be kept.
  const keep = free === null ? 0 : down(Math.min(f.short, free + f.short), 50)
  if (keep >= 50000 && until && !isTight(f) && free! < came * 0.2) {
    const [next, then] = pay.coming
    const needs = f.short + pay.usualNext!
    return {
      id: `payday:${pay.last.id}`,
      group: "look",
      headline: `Keep ${pesos(keep)} of this pay for after ${shortDate(next)}`,
      reason: `The next one has about ${pesos(needs)} to carry until ${shortDate(then)}, and usually brings ${pesos(pay.usualNext!)}.`,
      action: { label: "See what's due", do: { type: "bills" } },
      why: [["Bills and needs after it", pesos(needs)], ["It usually brings", pesos(pay.usualNext!)], ["Short by", pesos(f.short)]], // prettier-ignore
    }
  }
  if (isTight(f) || (free !== null && free < LEAST * 2)) {
    // The cash warning says this better.
    if (cashShort(f)) return null
    const have = f.cash.known ? f.cash.amount : cashSince(f.data, pay.last.date, f.today)
    const left = have - ahead.dueTotal
    const each = roundDown(left / (ahead.days + 1))
    const due = `${pesos(ahead.dueTotal)} of ${billWord(ahead.dueTotal, ahead.likely)} come before ${until}`
    if (!until || (each <= 0 && (f.cash.known || !ahead.dueTotal))) return null
    // The smaller of the two is the one to go by.
    const budget = budgetDay(f)
    const limit = budget !== null && budget < each && (budget ? `the budget is the limit: ${pesos(budget)} a day.` : `the budget has nothing left for ${monthName(f.month)}.`)
    return {
      id: `payday:${pay.last.id}`,
      group: "look",
      headline: ahead.dueTotal ? `${pesos(came)} came in. Bills first` : `${pesos(have)} until ${until}`,
      reason:
        left < 0
          ? `${due}, more than what's left of this pay.`
          : !ahead.dueTotal
            ? limit
              ? `That lasts, and ${limit}`
              : `Spread out, that's about ${pesos(each)} a day.`
            : limit
              ? `${due}. After those, ${limit}`
              : `${due}. After those, ${f.cash.known ? "what's in hand" : "what's left of this pay"} is ${each > 0 ? `about ${pesos(each)} a day` : `${pesos(left)} until then`}.`,
      action: seeDue(f),
      why: [
        ["Came in", `${pesos(came)} on ${shortDate(pay.last.date)}`],
        [f.cash.known ? "In hand" : "Left of it", pesos(have)],
        ...rows(ahead.due.map(dueRow), 6),
        ["Next payday, going by the last ones", longDate(ahead.payday!)],
      ],
    }
  }
  if (free === null) return null
  const extra = pay.usual !== null && came >= pay.usual * 1.5 && came >= 100000
  // A bill has a date that won't move, so it goes before any other goal, in a goal of its own or not yet.
  const [big] = bigBillsAhead(f)
  const goal = big ? big.goal : nextGoal(f)
  const { aside } = f.data
  // What's free has all of a bill that comes before the next pay taken off it, so the last part of one is there already.
  const last = !!big?.last
  // This month's part of a goal is shared by the paydays left in it, and the last one before its date asks for all of it.
  const next = pay.coming.filter((d) => !goal?.by || d <= goal.by)
  const part = !goal || goal.need <= goal.put ? 0 : pay.coming.length && !next.length ? goal.left : (goal.need - goal.put) / (1 + next.filter((d) => monthOf(d) === f.month).length)
  const wish = aside ? (came * aside) / 100 : extra ? came / 2 : big ? big.step : part || (came * nextRate(f)) / 100
  const amount = last ? big.left : down(Math.min(wish, free / 2, goal && !big && goal.goal.amount ? goal.left : Infinity), 50)
  if (amount < LEAST) return null
  const what = goal ? goal.goal.name : big?.bill.name
  const safe = f.cash.known && until ? ` Bills and needs until ${until} are covered.` : ""
  return {
    id: `payday:${pay.last.id}`,
    group: "look",
    saves: true,
    headline: extra ? `Give the ${pesos(came)} a job today` : what ? `Payday: ${pesos(amount)} for ${short(what, 20)}` : `Payday: put ${pesos(amount)} aside first`,
    reason: extra
      ? `It's bigger than your usual pay. Put some aside before it blends in, and enjoy the rest.`
      : what && (big || goal!.left)
        ? `${pesos(big ? big.left : goal!.left)} to go.${safe || " It's easiest before the rest gets spent."}`
        : `Moving it as soon as pay lands is easier than saving what's left.${safe}`,
    action: big && !goal ? { label: "Make it a goal", do: asGoal(big) } : { label: `Save ${pesos(amount)}`, do: { type: "write", text: line("save", amount, what?.toLowerCase()) } },
    why: [
      ["Came in", `${pesos(came)} on ${shortDate(pay.last.date)}`],
      ...(pay.usual ? [["Your usual payment", pesos(pay.usual)] as Line] : []),
      ...(aside ? [["Your own rule", `${aside}% of what comes in`] as Line] : []),
      [`${f.cash.known ? "Free after bills and your usual days" : "Free, going by this pay"}${last ? ", this one too" : ""}`, pesos(free)],
    ],
  }
}

/** The 13th month pay deadline in Philippine law (Presidential Decree 851): 24 December. */
const THIRTEENTH = "12-24"

export const thirteenth: Rule = (f) => {
  const day = f.today.slice(5)
  const january = day <= "01-15"
  if (day < "11-15" && !january) return null
  // In January the question is still about last year's.
  const year = String(Number(f.today.slice(0, 4)) - (january ? 1 : 0))
  const logged = f.book.incomes.filter((m) => m.date >= `${year}-01-01` && m.date <= f.today && /13th|thirteenth/i.test(m.note))
  if (logged.some((m) => m.date >= `${year}-11-01`)) return null
  // Some employers pay half of it in the middle of the year.
  const got = total(logged)
  const pays = between(f.book.incomes, `${year}-01-01`, `${year}-12-31`).filter((m) => m.date <= f.today && SALARY.test(m.note))
  const byMonth = [...new Set(pays.map((m) => monthOf(m.date)))].map((key) => ({ key, sum: total(pays.filter((m) => monthOf(m.date) === key)) }))
  const done = byMonth.filter((m) => m.key < monthOf(f.today))
  // A month that was under way when the log began, or still is, can miss a payday, so it doesn't say what a month brings.
  const ended = done.filter((m) => !f.book.first || f.book.first <= `${m.key}-05`)
  if (byMonth.length < 2 || !ended.length) return null
  // The last few months, so a raise halfway through the year counts for what's still to come.
  const usual = median(ended.slice(-3).map((m) => m.sum))
  // The year isn't over: this month and the ones after it count at the usual pay. A log that began later in the year has
  // missed some of it, so it goes by a usual month instead.
  const whole = !!f.book.first && f.book.first <= `${year}-01-31`
  const still = january ? 0 : usual * (13 - Number(f.today.slice(5, 7)))
  const amount = whole ? down((done.reduce((n, m) => n + m.sum, 0) + still) / 12, 50) : down(usual, 500)
  const rest = down(amount - got, 50)
  if (rest < Math.max(50000, got && amount * 0.25)) return null
  const late = january || day > THIRTEENTH
  const goal = nextGoal(f)
  return {
    id: `thirteenth:${year}`,
    group: "look",
    figure: rest,
    saves: !late,
    headline: late ? "Has your 13th month pay arrived?" : "Decide on your 13th month pay now",
    reason: `${late ? "Employers had until 24 December. Yours would be" : "Due by 24 December:"} about ${pesos(rest)}${got ? " more" : whole ? "" : " if you've worked there since January"}.`,
    action: late
      ? { label: "Log it", do: { type: "write", text: `+${Math.round(rest / 100)} 13th month` } }
      : { label: goal ? `See ${short(goal.goal.name, 16)}` : "Set a savings goal", do: { type: "goals", ...(goal ? { id: goal.goal.id } : {}) } },
    why: [
      ["A usual month's salary here", pesos(usual)],
      ...row("Already logged", got),
      ["Going by", "What you logged. The law goes by basic pay, so yours may differ"],
      ["Who gets it", "Rank-and-file employees in private companies, after at least a month"],
    ],
    fact: late ? "thirteenth" : "bonusTax",
  }
}

export const cushion: Rule = (f) => {
  const { usual, pots } = f
  // Days nobody logged only make money look spare.
  if (f.complete.share < ENOUGH_DAYS) return null
  // Money that's put aside for a goal can't be counted as a cushion too, also when all of it is there.
  if (!usual || usual.essentials <= 0 || pots.goals.some((g) => !g.goal.done && g.saved > 0) || isTight(f)) return null
  const saved = Math.max(0, pots.total)
  const steps: [number, string][] = [
    [up(usual.essentials / 4, 500), "a rough week"],
    [up(usual.essentials, 500), "a month of needs"],
    [up(usual.essentials * 3, 500), "three months of needs"],
  ]
  const next = steps.find(([target]) => saved < target)
  const free = spare(f)
  // Only suggest saving what recent months could spare.
  const weeklySpare = f.window ? ((f.window.income - f.window.spent) / f.window.days) * 7 : 0
  if (!next || weeklySpare <= 0 || (free !== null && free < 10000)) return null
  const gap = next[0] - saved
  const weekly = down(Math.min(gap, Math.max(gap / 8, 5000), weeklySpare * 0.5, free === null ? Infinity : free / 2), 10)
  if (weekly < 5000) return null
  return {
    id: `cushion:${next[1]}`,
    group: "look",
    figure: gap,
    saves: true,
    headline: `${pesos(gap)} more covers ${next[1]}`,
    reason: pots.known
      ? `You have ${pesos(saved)} set aside. A small cushion is what stops one bad week becoming debt.`
      : `You've logged ${pesos(saved)} in savings. Have more? Type savings balance and the amount.`,
    action: { label: `Save ${pesos(weekly)}`, do: { type: "write", text: line("save", weekly) } },
    why: [
      ["A month of needs costs you", `${pesos(usual.essentials)}, bills included`],
      ["At one step a week", `${days(Math.ceil(gap / weekly) * 7)} to get there`],
    ],
    fact: "pdic",
  }
}

const monthYear = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`
/** "between April and July 2027", "around May 2027", "in April 2027 at the earliest". */
export const reachText = ({ from, to }: Reach) =>
  to === null
    ? `in ${monthYear(from)} at the earliest`
    : from === to
      ? `around ${monthYear(from)}`
      : `between ${from.slice(0, 4) === to.slice(0, 4) ? monthName(from) : monthYear(from)} and ${monthYear(to)}`

/** What's in a goal, with what was bought from it already, so both add up to the amount with what's still to go. */
export const inGoal = ({ goal, saved, bought }: GoalState): Line[] => [["Put aside", goal.amount ? `${pesos(saved)} of ${pesos(goal.amount)}` : pesos(saved)], ...row("Used so far", bought)]

/** The bill a goal is for. Its date isn't yours to move. */
const billOf = (f: Facts, { goal }: GoalState) => f.bills.find((b) => b.pot?.goal.id === goal.id)

export const goals: Rule = (f) => {
  const { goals } = f.pots
  const change = (g: GoalState) => ({ label: "Change the goal", do: { type: "goals" as const, id: g.goal.id } })
  // The bill's own card asks about one that's late.
  const passed = goals.find((g) => !g.done && g.by && g.by < f.today && !billOf(f, g)?.late)
  if (passed)
    return {
      id: `goal-passed:${passed.goal.id}:${passed.by}`,
      group: "look",
      headline: `${short(passed.goal.name)}: ${pesos(passed.left)} to go`,
      reason: `${fullDate(passed.by!, f.today)} has passed. Pick another date and the months ahead share the rest.`,
      action: { ...change(passed), label: "Pick a new date" },
      why: inGoal(passed),
    }
  // With a payday known, a bill's goal goes by paydays and not by months, and the card on payday says how much.
  const grown = goals.find((g) => g.grown !== null && !(f.pay?.next && billOf(f, g)))
  if (grown) {
    const likely = likelyMonth(grown, f.today)
    const bill = billOf(f, grown)
    return {
      id: `goal-grown:${grown.goal.id}:${f.month}`,
      group: "look",
      figure: grown.need,
      headline: `${short(grown.goal.name)} asks ${pesos(grown.need)} a month now`,
      reason: `It was ${pesos(grown.grown!)} when you began. ${bill ? `The bill comes on ${fullDate(bill.due, f.today)}.` : likely ? `Or give it until ${monthYear(likely)}.` : "A later date works too."}`,
      action: bill ? { ...change(grown), label: "See the goal" } : change(grown),
      why: [...inGoal(grown), ...(grown.pace ? [["Your pace", `about ${pesos(grown.pace)} a month`] as Line] : [])],
    }
  }
  // A full fund that fills up again is there to be left alone, and one that was paid from is bought already.
  const reached = goals.find((g) => !g.goal.done && g.done && g.goal.again !== "refill" && !isUsed(g))
  if (reached)
    return {
      id: `goal-done:${reached.goal.id}:${reached.goal.amount}`,
      group: "good",
      headline: `${short(reached.goal.name)} is all there`,
      reason: `${pesos(reached.saved)} put aside. Paid from savings, it won't count against your month.`,
      action: { label: "Buy it", do: { type: "write", text: line(reached.goal.name.toLowerCase(), reached.goal.amount - reached.bought, "from savings") } },
      why: reached.bought ? inGoal(reached) : [],
    }
  const goal = nextGoal(f)
  if (!goal || !goal.pace || goal.pace < 5000 || goal.saved <= 0) return null
  return {
    id: `goal-pace:${goal.goal.id}:${f.month}`,
    group: "good",
    headline: goal.left ? `${short(goal.goal.name)}: ${pesos(goal.left)} to go` : `${short(goal.goal.name)} holds ${pesos(goal.saved)}`,
    reason: goal.reach ? `At your pace, about ${pesos(goal.pace)} a month, it's there ${reachText(goal.reach)}.` : `You put aside about ${pesos(goal.pace)} a month for it.`,
    action: null,
    why: inGoal(goal),
  }
}

/** Money kept back for a goal in a month that can't miss it. Saying so is all it takes: skipping one is no failure. */
export const keptTight: Rule = (f) => {
  const { plan, basics } = f
  if (!plan || !plan.kept || basics === null || plan.left < 0 || plan.perDay >= basics) return null
  const goal = f.pots.goals.find((g) => g.goal.first && g.need > g.put && !billOf(f, g))
  if (!goal) return null
  return {
    id: `kept-tight:${f.month}`,
    group: "look",
    figure: plan.kept,
    headline: `${pesos(plan.kept)} kept back is a lot this month`,
    reason: `It leaves ${pesos(Math.max(0, plan.perDay))} a day, and needs usually take ${pesos(basics)}. ${short(goal.goal.name, 14)} can wait a month.`,
    action: { label: "Change the goal", do: { type: "goals", id: goal.goal.id } },
    why: [["Kept back", pesos(plan.kept)], ["Left to spend", pesos(plan.left)]], // prettier-ignore
  }
}

/**
 * Goals that add up to more than there is. Mostly money was taken out without saying which goal it came from. When all of it
 * can have come from one, that line is the one to put right: taking it out of a goal as well would leave the gap as it was.
 * When only a part did, or a savings balance is lower than the goals, just the difference moves out of one of them.
 */
export const goalsShort: Rule = (f) => {
  const { pots, savings, book, data, today } = f
  const gap = -pots.free
  const held = pots.goals.filter((g) => !g.goal.done)
  if (gap <= 10000 || pots.total + gap <= 0) return null
  const unsaid = book.savings.findLast((m) => m.amount < 0 && m.date <= today && goalOf(m, data.goals ?? []) === null)
  const card = {
    id: `goals-short:${f.month}`,
    group: "look" as const,
    figure: gap,
    why: rows(
      held.map((g) => ({ name: short(g.goal.name, 24), amount: g.saved })),
      6
    ),
  }
  if (unsaid && -unsaid.amount <= gap && held.some((g) => g.saved >= -unsaid.amount) && (!savings.since || unsaid.date >= savings.since))
    return {
      ...card,
      headline: `${pesos(-unsaid.amount)} came out without saying from where`,
      reason: `Your goals add up to ${pesos(gap)} more than there is. Pick the one it came from.`,
      action: { label: "Pick the goal", do: { type: "entry", id: unsaid.id } },
    }
  // The one that can wait longest has the latest date, or none.
  const { goal, saved } = held.findLast((g) => g.saved >= gap) ?? held.reduce((a, b) => (b.saved > a.saved ? b : a))
  return {
    ...card,
    headline: `Your goals hold ${pesos(gap)} too many`,
    reason: `They add up to ${pesos(pots.total + gap)}, and ${pesos(pots.total)} is put aside. Take the difference out of the one that can wait.`,
    action: { label: `Take it off ${short(goal.name, 12)}`, do: { type: "loosen", id: goal.id, amount: Math.min(gap, saved) } },
  }
}

/** An installment that just ended: the one moment its money is easy to keep. */
export const paidOff: Rule = (f) => {
  const bill = f.bills.find((b) => b.times && b.times > 1 && b.left === 0 && b.last)
  if (!bill) return null
  const goal = nextGoal(f)
  return {
    id: `paid-off:${bill.key}`,
    group: "good",
    headline: `${short(bill.name)} is paid off`,
    reason: `That frees ${pesos(bill.amount)} every ${CADENCES[bill.every]}.${goal ? ` Some of it could go to ${short(goal.goal.name)}.` : ""}`,
    action: { label: goal ? "See the goal" : "Set a savings goal", do: { type: "goals", ...(goal ? { id: goal.goal.id } : {}) } },
    why: [["Payments", String(bill.times)], ["In all", pesos(bill.amount * bill.times!)]], // prettier-ignore
  }
}
