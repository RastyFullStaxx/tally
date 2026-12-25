// What you're saving for. Savings are one pot of money, and each goal holds a part of it: what you put in under its name,
// less what you took out or paid from it. One goal can take everything that names none, so the parts always add up to the
// whole. When a goal will be reached is a range, worked out from the last months, and nothing at all from too few.
import { bookOf, type Money } from "./book.ts"
import { savingsNow } from "./cash.ts"
import { dayInMonth, dayOf, daysBetween, monthOf, shiftDay, shiftMonth, toMonths } from "./dates.ts"
import { fromSavings, isRefund, isSaving, type Data, type Entry, type SavingGoal } from "./model.ts"
import { wordsOf } from "./words.ts"

/** The first month it's likely to be there, and the last one when that isn't too far off to mean anything. */
export type Reach = { from: string; to: string | null }

export type GoalState = {
  goal: SavingGoal
  saved: number
  used: number // paid from it so far, by what was bought in its name
  bought: number // the part of that which counts as reached. 0 for one that needs the money again
  since: string // the day from which it counts. "" is from the start
  left: number // still to go, never below zero. 0 without a target
  done: boolean // everything is there, or you said so
  by: string | null // its date, the next one for a goal that comes back every year
  need: number // what this month asks for: to make the date, or the amount you set. 0 when it asks for nothing
  put: number // put in this month, less what was taken out
  grown: number | null // what a month asked for when the plan began, when it has clearly grown since
  pace: number | null // what you put aside for it a month, once there's a month to go by
  reach: Reach | null
}

export type Savings = {
  total: number
  known: boolean // you typed a real balance
  goals: GoalState[] // open ones first, soonest date first
  free: number // for no goal. Below zero when the goals hold more than there is
}

const MONTH = 30
/** Student's t for an 80% range, by degrees of freedom from 3 on. */
const T80 = [1.64, 1.53, 1.48, 1.44, 1.41]

/** What went in and out over whole 30-day stretches back from today, newest first: three deposits make two gaps, not three. */
function stretches(flows: readonly Money[], today: string): number[] {
  const moves = flows.filter((f) => !f.paid)
  const first = moves.find((f) => f.amount > 0)
  if (!first || first.date > today) return []
  const n = Math.min(6, Math.floor((daysBetween(first.date, today) + 1) / MONTH))
  return Array.from({ length: n }, (_, k) => {
    const [from, to] = [shiftDay(today, -MONTH * (k + 1)), shiftDay(today, -MONTH * k)]
    return moves.reduce((sum, f) => (f.date > from && f.date <= to ? sum + f.amount : sum), 0)
  })
}

/** What you put aside a month, or null before there's a whole month to go by. Buying what you saved for doesn't slow it. */
export function paceOf(flows: readonly Money[], today: string): number | null {
  const months = stretches(flows, today)
  return months.length ? Math.max(0, Math.round(months.reduce((a, b) => a + b, 0) / months.length)) : null
}

/**
 * When `left` more will be there, 8 times in 10, by how much the months so far differ from each other. The far end is left
 * out when it's over three times as far as the near one: then only the earliest says something. Null under two months.
 */
export function reachOf(flows: readonly Money[], left: number, today: string): Reach | null {
  const months = stretches(flows, today)
  const n = months.length
  const mean = months.reduce((a, b) => a + b, 0) / n
  if (n < 2 || mean <= 0 || left <= 0) return null
  // Few months say little about how much they vary, so each starts from the guess that they vary by 60%.
  const variance = (months.reduce((sum, m) => sum + (m - mean) ** 2, 0) + 2 * (0.6 * mean) ** 2) / (n + 1)
  const z = T80[Math.min(n - 2, T80.length - 1)]
  const at = (side: 1 | -1) => {
    for (let t = 0.25; t <= 60; t += 0.25) if (t * mean + side * z * Math.sqrt(t * variance + (t * t * variance) / n) >= left) return t
    return null
  }
  const [soon, far] = [at(1), at(-1)]
  if (soon === null) return null
  const month = (t: number) => monthOf(shiftDay(today, Math.round(t * 30.44)))
  return { from: month(soon), to: far === null || far > Math.max(3, soon * 3) ? null : month(far) }
}

/** The goal a savings note names: "laptop" and "new laptop" both mean Laptop. The longest match wins, and none is null. */
export function goalNamed(note: string, goals: readonly Pick<SavingGoal, "id" | "name" | "done">[]): string | null {
  const said = wordsOf(note)
  if (!said.length) return null
  let best: { id: string; words: number; whole: boolean; length: number } | null = null
  for (const goal of goals) {
    if (goal.done) continue
    const words = wordsOf(goal.name)
    const matched = words.filter((w) => said.some((s) => s === w || (s.length >= 4 && w.startsWith(s)) || (w.length >= 4 && s.startsWith(w)))).length
    // Every word that was typed has to belong to the goal, or every word of the goal has to be there.
    if (!matched || (matched < words.length && matched < said.length)) continue
    // "Laptop" is the goal called that, not the one for a laptop bag.
    const next = { id: goal.id, words: matched, whole: matched === words.length, length: words.length }
    if (!best || matched > best.words || (matched === best.words && (next.whole === best.whole ? next.length < best.length : next.whole))) best = next
  }
  return best && best.id
}

/** The open goal that takes what names no goal. Two phones can each have picked one: the newest choice is it. */
export const restOf = (goals: readonly SavingGoal[]) => goals.filter((g) => g.rest && !g.done).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))[0]

/** Which goal money goes to or comes from: the one it names, or the one that takes the rest. */
export const goalOf = (x: { goal?: string }, goals: readonly SavingGoal[]): string | null => (goals.some((g) => g.id === x.goal) ? x.goal! : (restOf(goals)?.id ?? null))

/** The money that went into a goal (above zero) and out of it. `null` is for what no goal holds. */
export const flowsOf = (data: Pick<Data, "entries" | "goals">, id: string | null): Money[] => bookOf(data.entries).savings.filter((m) => goalOf(m, data.goals ?? []) === id)

const monthsBetween = (from: string, to: string) => toMonths(monthOf(to)) - toMonths(monthOf(from))
const sum = (flows: readonly Money[], keep: (m: Money) => boolean) => flows.reduce((n, m) => (keep(m) ? n + m.amount : n), 0)

/**
 * What a month asks for: what's left, over the months to the date, this one included. It goes by what was there when the
 * month began, so the figure holds still while you pay into it, and a month that was missed spreads over the ones after.
 */
export function needOf(target: number, before: number, by: string | null, each: number | undefined, start: string): number {
  const left = Math.max(0, target - Math.max(0, before))
  if (!by) return each ? (target ? Math.min(each, left) : each) : 0
  if (by < start) return 0
  // Whole months, so each one that passes takes exactly one off. A date in the first half of a month needs it by the one before.
  const months = Math.max(1, monthsBetween(start, by) + (dayOf(by) >= 15 ? 1 : 0))
  return Math.min(left, Math.ceil(left / months / 1000) * 1000)
}

/**
 * When a plan first asks for something: the day it was made, or the month after when that was past the 15th. A date before
 * the middle of that month can't wait for it.
 */
export function startOf(from: string, by: string | null | undefined): string {
  const next = shiftMonth(monthOf(from), 1)
  return dayOf(from) >= 16 && (!by || by >= `${next}-15`) ? `${next}-01` : from
}

/**
 * The date a goal is for. One that comes back every year moves on once it was paid from, or a month after its date. Its months
 * begin again with the one after that (`anew`): the month it was paid in has been asked for already.
 */
function dateOf(goal: SavingGoal, flows: readonly Money[], today: string): { by: string | null; anew: string } {
  if (!goal.by || goal.again !== "year") return { by: goal.by ?? null, anew: "" }
  let by = goal.by
  let anew = ""
  for (let k = 1; k < 100; k++) {
    const used = flows.findLast((m) => m.paid && m.goal === goal.id && m.date > shiftDay(by, -60) && m.date <= shiftDay(by, 31))
    if (!used && by >= shiftDay(today, -31)) break
    anew = `${shiftMonth(monthOf(used?.date ?? shiftDay(by, 31)), 1)}-01`
    by = dayInMonth(shiftMonth(monthOf(goal.by), 12 * k), dayOf(goal.by))
  }
  return { by, anew }
}

export function savingsOf(data: Data, today: string): Savings {
  const goals = data.goals ?? []
  const { amount, known } = savingsNow(data, today)
  // What was there before Tally is part of a balance you typed. Without one, it's added, also for a goal you're finished
  // with: the money was real, and what was bought with it has been taken off.
  const total = known ? amount : amount + goals.reduce((n, g) => n + (g.start ?? 0), 0)
  const rest = restOf(goals)
  const flows = new Map(goals.map((g) => [g.id, flowsOf(data, g.id)]))
  const own = (g: SavingGoal) => (g.start ?? 0) + sum(flows.get(g.id)!, (m) => m.date <= today)
  const held = goals.filter((g) => g !== rest && !g.done).reduce((n, g) => n + own(g), 0)
  const first = `${monthOf(today)}-01`

  const states = goals.map((goal): GoalState => {
    const moves = flows.get(goal.id)!
    const saved = goal === rest ? total - held : own(goal)
    const put = sum(moves, (m) => m.date >= first && m.date <= today && !m.paid)
    // Buying the thing is what a goal is for, so what was paid in its name counts as reached. Something else that savings
    // paid for only takes from it, and one that comes back or fills up again needs the money again.
    const paidFor = (from: string, to: string) => -sum(moves, (m) => !!m.paid && m.goal === goal.id && m.date >= from && m.date < to)
    // It counts from the start. A goal used again after most of it was bought counts from its new plan.
    const since = goal.since ?? (goal.from && paidFor("", goal.from) * 2 >= goal.amount ? goal.from : "")
    const reached = (to: string) => (goal.again ? 0 : paidFor(since, to))
    const tomorrow = shiftDay(today, 1)
    const bought = reached(tomorrow)
    const left = Math.max(0, goal.amount - saved - bought)
    const done = !!goal.done || (goal.amount > 0 && left === 0)
    const { by, anew } = dateOf(goal, moves, today)
    const plan = goal.from && goal.from > anew ? goal.from : anew
    const begun = plan ? startOf(plan, by) : first
    const from = begun > first ? begun : first
    // What was there when the month began: what was paid since is put back, and what was bought before counts.
    const before = saved - put - sum(moves, (m) => !!m.paid && m.date >= from && m.date <= today) + reached(from)
    const need = goal.done || from > today ? 0 : needOf(goal.amount, before, by, goal.each, from)
    const then = plan && by && !goal.done ? needOf(goal.amount, saved - sum(moves, (m) => m.date >= plan && m.date <= today) + reached(plan), by, goal.each, begun) : null
    return {
      goal,
      saved,
      used: paidFor("", tomorrow),
      bought,
      since,
      left,
      done,
      by,
      need: done ? 0 : need,
      put: Math.max(0, put),
      grown: !done && then !== null && then > 0 && need > then * 1.05 + 1000 ? then : null,
      pace: done ? null : paceOf(moves, today),
      reach: done || !goal.amount ? null : reachOf(moves, left, today),
    }
  })
  const order = (s: GoalState) => `${s.goal.done ? 2 : s.done ? 1 : 0}${s.by ?? "9999"}${s.goal === rest ? 1 : 0}`
  return { total, known, goals: states.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)), free: rest ? 0 : total - held }
}

/** Whether most of a goal was bought already, and not only something small that goes with it. */
const isMostlyBought = ({ goal, bought }: GoalState) => bought > 0 && bought * 2 >= goal.amount

/** Whether a goal has done its job: it was bought, and nothing is left to save for it. One that comes back never has. */
export const isUsed = (g: GoalState) => g.done && isMostlyBought(g)

/**
 * The days a changed goal counts from. Another amount or date begins the plan again (`from`), so nobody is behind for having
 * changed it, and what was bought for it so far still counts (`since`). Once most of it is bought it can be for the next
 * one: with another amount, or with next to nothing left to save. `first` is the notebook's first day.
 */
export function replanned(was: GoalState | undefined, plan: Pick<SavingGoal, "amount" | "by" | "each">, first: string, today: string): Pick<SavingGoal, "from" | "since"> {
  if (!was) return { from: today }
  const { amount, by, each, from, since } = was.goal
  if (amount === plan.amount && by === plan.by && each === plan.each) return { ...(from ? { from } : {}), ...(since ? { since } : {}) }
  const next = isMostlyBought(was) && (amount !== plan.amount || was.left * 10 <= amount)
  return { from: today, since: next ? today : was.since || first }
}

/** Whether an entry took more out of savings than was ever there, what was there before Tally included. */
export const overdrew = (data: Data, entry: Entry) => (isSaving(entry) ? entry.income : fromSavings(entry) > 0) && savingsOf(data, entry.date).total < 0

/** What a line just written did for its goal: now it's all there, or the thing itself was bought. Null for anything else. */
export function goalNews(data: Data, entry: Entry, today: string): { goal: SavingGoal; news: "full" | "bought" } | null {
  if (!isSaving(entry) && !entry.goal) return null
  const id = goalOf(entry, data.goals ?? [])
  const state = savingsOf(data, today).goals.find((g) => g.goal.id === id)
  if (!state?.goal.amount || state.goal.done || state.goal.again) return null
  const { goal, saved, bought, left } = state
  if (isSaving(entry)) return !entry.income && left === 0 && saved + bought - entry.amount < goal.amount ? { goal, news: "full" } : null
  // Half of it or more: this was the thing itself.
  return fromSavings(entry) * 2 >= goal.amount ? { goal, news: "bought" } : null
}

const ABOUT_REFUND = /^(?:refund|refunded|cashback|money|back|from|for|my|the|ng|sa)$/
/**
 * What savings paid for that this money back is about: the last thing with the same words that cost at least as much. The
 * money came out of savings, so that's where it goes back to.
 */
export function refundOf(data: Pick<Data, "entries">, entry: Entry): Entry | undefined {
  const words = isRefund(entry) ? wordsOf(entry.note).filter((w) => !ABOUT_REFUND.test(w)) : []
  if (!words.length) return
  const paid = data.entries.filter((e) => fromSavings(e) > 0 && e.amount >= entry.amount && e.date <= entry.date)
  return paid.filter((e) => ((said) => words.every((w) => said.includes(w)))(wordsOf(e.note))).sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))[0]
}

/** The month a goal gets there at its pace, for suggesting another date. Null without a pace, or past five years. */
export function likelyMonth(g: GoalState, today: string): string | null {
  const months = g.pace ? Math.ceil(g.left / g.pace) : Infinity
  return months <= 60 ? shiftMonth(monthOf(today), Math.max(1, months)) : null
}

/**
 * What a month keeps back for goals that come first: what they ask for, or what was put in when that's more. So typing the
 * saving changes nothing in a day's amount, because it was kept already. For a month that's over it's what really went in,
 * and for one ahead what it will ask for if nothing more goes in before it.
 */
export function keptFor(data: Data, month: string, today: string): number {
  const goals = (data.goals ?? []).filter((g) => g.first && (!g.from || monthOf(g.from) <= month))
  if (!goals.length) return 0
  const now = monthOf(today)
  if (month >= now) return savingsOf(data, month === now ? today : `${month}-01`).goals.reduce((n, g) => (g.goal.first && !g.goal.done ? n + Math.max(g.need, g.put) : n), 0)
  return goals.reduce(
    (n, g) =>
      n +
      Math.max(
        0,
        sum(flowsOf(data, g.id), (m) => monthOf(m.date) === month && !m.paid)
      ),
    0
  )
}
