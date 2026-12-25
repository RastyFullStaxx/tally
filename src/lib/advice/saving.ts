// Putting money aside: on payday, for a big bill ahead, for a goal. One ask at a time, always named, never more than half
// of what's free once bills and needs until the next pay are covered.
import { between, total } from "../book.ts"
import { billWord, type Bill } from "../bills.ts"
import { cashSince } from "../cash.ts"
import { daysBetween, longDate, monthName, monthOf, shortDate } from "../dates.ts"
import { ENOUGH_DAYS } from "../forecast.ts"
import { formatPesoWhole as pesos, roundDown } from "../format.ts"
import { goalOf, isUsed, likelyMonth, type GoalState, type Reach } from "../goals.ts"
import { CADENCES } from "../model.ts"
import { wordsOf } from "../words.ts"
import type { Action, Line, Rule } from "./card.ts"
import { days, down, line, row, rows, seeDue, short, up } from "./card.ts"
import { fullMonths, median, SALARY, type Facts } from "./facts.ts"

/** How many paydays there still are up to a date, or null when nobody knows when pay comes. */
const paydaysTo = ({ pay }: Facts, date: string): number | null => (pay?.next && pay.gap ? (pay.next > date ? 0 : 1 + Math.floor(daysBetween(pay.next, date) / pay.gap)) : null)

/** What's in hand, or without a balance what's left of the pay that just came, for someone who earns more than they spend. */
function inHand({ cash, pay, window, data, today }: Facts): number | null {
  if (cash.known) return cash.amount
  return pay && window && window.income > window.spent && pay.sinceDays <= (pay.gap ?? 30) ? cashSince(data, pay.last.date, today) : null
}

/**
 * What's free today once bills and needs until the next payday are covered. Null when the notebook can't say: before it's
 * known what a day of needs costs, and with half of the days missing, unless even the needs that were logged are too much.
 */
export function spare(f: Facts): number | null {
  const have = inHand(f)
  if (have === null || f.basics === null) return null
  const free = have - f.ahead.need
  return free > 0 && f.complete.share < ENOUGH_DAYS ? null : free
}

/** `goal` is the one it's saved for in, and `used` is one that paid the last of these. `loose` is what was saved for it without one. */
export type BigBill = { bill: Bill; left: number; saved: number; step: number; turns: number | null; goal: GoalState | null; used: GoalState | null; loose: string[] }

/** The big bills that aren't monthly ones, 10 days to 4 months away, and what each payday takes to have them ready. Soonest first. */
export function bigBillsAhead(f: Facts): BigBill[] {
  // Only what no goal holds: a peso that's in one can't be a bill's too.
  const free = f.book.savings.filter((s) => goalOf(s, f.data.goals ?? []) === null)
  return f.bills.flatMap((bill) => {
    const away = daysBetween(f.today, bill.due)
    const rare = bill.every === "quarter" || bill.every === "year" || bill.times === 1
    if (!rare || bill.left === 0 || away < 10 || away > 120 || bill.amount < 100000 || (f.usual && bill.amount < f.usual.spent * 0.1)) return []
    const own = f.pots.goals.find((g) => g.goal.id === bill.pot?.goal.id) ?? null
    // A goal that paid the last one has done its job.
    const used = own && isUsed(own) ? own : null
    const goal = used ? null : own
    const name = wordsOf(bill.name)
    const loose = goal ? [] : free.filter((s) => (!bill.last || s.date > bill.last) && name.every((w) => wordsOf(s.note).includes(w)))
    const saved = Math.max(0, goal ? goal.saved : total(loose))
    const left = bill.amount - saved
    const turns = paydaysTo(f, bill.due)
    // Due before the next pay, it's simply one of the bills to keep money for.
    if (left <= 0 || turns === 0) return []
    return [{ bill, left, saved, turns, step: up(left / (turns ?? Math.max(1, Math.floor(away / 7))), 50), goal, used, loose: loose.map((s) => s.id) }]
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
  const each = turns === null ? `About ${pesos(step)} a week` : turns <= 1 ? `${pesos(left)} from the next payday` : `${pesos(step)} from each of the next ${turns} paydays`
  // Saving for it only helps when today's bills and needs are safe.
  const can = free === null || free >= step
  return {
    id: `big-bill:${bill.key}:${bill.due}`,
    group: "look",
    figure: left,
    saves: can,
    headline: `${short(bill.name, 16)} in ${weeks <= 1 ? "a week" : `${weeks} weeks`}: ${pesos(bill.amount)}`,
    reason: `${each} covers ${saved ? "the rest of it" : "it"} without a dent in that month.`,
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
  if (!pay || pay.sinceDays > 2) return null
  const came = total(between(f.book.incomes, pay.last.date, pay.last.date))
  if (came < 50000 || between(f.book.savings, pay.last.date, f.today).some((s) => s.amount > 0)) return null
  const free = spare(f)
  const until = ahead.payday && shortDate(ahead.payday)
  if (isTight(f) || (free !== null && free < 10000)) {
    const have = f.cash.known ? f.cash.amount : cashSince(f.data, pay.last.date, f.today)
    const left = have - ahead.dueTotal
    const each = roundDown(left / (ahead.days + 1))
    const due = `${pesos(ahead.dueTotal)} of ${billWord(ahead.dueTotal, ahead.likely)} come before ${until}`
    // With a balance the cash warning says this better.
    if (!until || (each <= 0 && (f.cash.known || !ahead.dueTotal))) return null
    return {
      id: `payday:${pay.last.id}`,
      group: "look",
      headline: ahead.dueTotal ? `${pesos(came)} came in. Bills first` : `${pesos(came)} until ${until}`,
      reason:
        left < 0
          ? `${due}, more than what's left of this pay.`
          : each <= 0
            ? `${due}. That leaves ${pesos(left)} until then.`
            : `${ahead.dueTotal ? `${due}. That leaves` : "Spread out, that's"} about ${pesos(each)} a day.`,
      action: seeDue(f),
      why: [
        ["Came in", `${pesos(came)} on ${shortDate(pay.last.date)}`],
        [f.cash.known ? "In hand" : "Left of it", pesos(have)],
        ...rows(
          ahead.due.map((d) => ({ name: `${short(d.bill.name, 20)}, ${shortDate(d.date)}${d.bill.sure ? "" : ", likely"}`, amount: d.amount })),
          6
        ),
        ["Next payday, going by the last ones", longDate(ahead.payday!)],
      ],
    }
  }
  if (free === null) return null
  const extra = pay.usual !== null && came >= pay.usual * 1.5 && came >= 100000
  // A bill has a date that won't move, so it goes before any other goal, in a goal of its own or not yet.
  const [big] = bigBillsAhead(f)
  const goal = big ? big.goal : nextGoal(f)
  const turns = pay.gap && pay.gap <= 17 ? 2 : 1
  const { aside } = f.data
  const wish = aside ? (came * aside) / 100 : extra ? came / 2 : big ? big.step : goal && goal.need > goal.put ? Math.min(goal.need / turns, goal.need - goal.put) : (came * nextRate(f)) / 100
  const amount = down(Math.min(wish, free / 2, goal && !big && goal.goal.amount ? goal.left : Infinity), 50)
  if (amount < 5000) return null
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
      [f.cash.known ? "Free after bills and needs" : "Free, going by this pay", pesos(free)],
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
  if (byMonth.length < 2) return null
  const done = byMonth.filter((m) => m.key < monthOf(f.today))
  // The last few months, so a raise halfway through the year counts for what's still to come.
  const usual = median((done.length ? done : byMonth).slice(-3).map((m) => m.sum))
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
  return {
    id: `cushion:${next[1]}`,
    group: "look",
    figure: gap,
    saves: true,
    headline: `${pesos(gap)} more covers ${next[1]}`,
    reason: pots.known
      ? `You have ${pesos(saved)} set aside. A small cushion is what stops one bad week becoming debt.`
      : `You've logged ${pesos(saved)} in savings. Have more? Type savings balance and the amount.`,
    action: weekly >= 5000 ? { label: `Save ${pesos(weekly)}`, do: { type: "write", text: line("save", weekly) } } : null,
    why: [
      ["A month of needs costs you", `${pesos(usual.essentials)}, bills included`],
      ["At one step a week", `${days(Math.ceil(gap / Math.max(weekly, 1)) * 7)} to get there`],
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
      reason: `${longDate(passed.by!)} has passed. Pick another date and the months ahead share the rest.`,
      action: { ...change(passed), label: "Pick a new date" },
      why: inGoal(passed),
    }
  const grown = goals.find((g) => g.grown !== null)
  if (grown) {
    const likely = likelyMonth(grown, f.today)
    const bill = billOf(f, grown)
    return {
      id: `goal-grown:${grown.goal.id}:${f.month}`,
      group: "look",
      figure: grown.need,
      headline: `${short(grown.goal.name)} asks ${pesos(grown.need)} a month now`,
      reason: `It was ${pesos(grown.grown!)} when you began. ${bill ? `The bill comes on ${longDate(bill.due)}.` : likely ? `Or give it until ${monthYear(likely)}.` : "A later date works too."}`,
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

/** Goals that add up to more than there is: money was taken out without saying which goal it came from. */
export const goalsShort: Rule = (f) =>
  f.pots.free < -10000
    ? {
        id: `goals-short:${f.month}`,
        group: "look",
        figure: -f.pots.free,
        headline: `Your goals hold ${pesos(-f.pots.free)} too many`,
        reason: `They add up to ${pesos(f.pots.total - f.pots.free)}, and ${pesos(f.pots.total)} is put aside. Take it off the one that can wait.`,
        action: { label: "See your goals", do: { type: "goals" } },
        why: rows(
          f.pots.goals.filter((g) => !g.goal.done).map((g) => ({ name: short(g.goal.name, 24), amount: g.saved })),
          6
        ),
      }
    : null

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
