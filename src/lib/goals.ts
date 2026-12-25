// What you're saving for. Savings are one pot of money, and each goal holds a part of it: what you put in under its name,
// less what you took out or paid from it. One goal can take everything that names none, so the parts always add up to the
// whole. When a goal will be reached is a range, worked out from the last months, and nothing at all from too few.
import { bookOf, type Money } from "./book.ts"
import { savingsNow } from "./cash.ts"
import { dayOf, daysBetween, monthOf, shiftDay, shiftMonth, toMonths } from "./dates.ts"
import type { Data, SavingGoal } from "./model.ts"
import { wordsOf } from "./words.ts"

/** The first month it's likely to be there, and the last one when that isn't too far off to mean anything. */
export type Reach = { from: string; to: string | null }

export type GoalState = {
  goal: SavingGoal
  saved: number
  used: number // paid from it so far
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
  let best: { id: string; words: number } | null = null
  for (const goal of goals) {
    if (goal.done) continue
    const words = wordsOf(goal.name)
    const matched = words.filter((w) => said.some((s) => s === w || (s.length >= 4 && w.startsWith(s)) || (w.length >= 4 && s.startsWith(w)))).length
    // Every word that was typed has to belong to the goal, or every word of the goal has to be there.
    if (matched && (matched === words.length || matched >= said.length) && matched > (best?.words ?? 0)) best = { id: goal.id, words: matched }
  }
  return best && best.id
}

/** The open goal that takes what names no goal. Two phones can each have picked one: the newest choice is it. */
const restOf = (goals: readonly SavingGoal[]) => goals.filter((g) => g.rest && !g.done).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))[0]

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

/** The date a goal is for. One that comes back every year moves on once it was paid from, or a month after its date. */
function dateOf(goal: SavingGoal, flows: readonly Money[], today: string): string | null {
  if (!goal.by || goal.again !== "year") return goal.by ?? null
  let by = goal.by
  for (let k = 1; k < 100; k++) {
    const used = flows.some((m) => m.paid && m.date > shiftDay(by, -60) && m.date <= shiftDay(by, 31))
    if (!used && by >= shiftDay(today, -31)) break
    by = `${shiftMonth(monthOf(goal.by), 12 * k)}-${goal.by.slice(8)}`
    if (dayOf(by) !== dayOf(shiftDay(by, 0))) by = shiftDay(`${by.slice(0, 8)}01`, -1)
  }
  return by
}

export function savingsOf(data: Data, today: string): Savings {
  const goals = data.goals ?? []
  const { amount, known } = savingsNow(data, today)
  // What was there before Tally is part of a balance you typed. Without one, it's added.
  const total = known ? amount : amount + goals.reduce((n, g) => n + (g.done ? 0 : (g.start ?? 0)), 0)
  const rest = restOf(goals)
  const flows = new Map(goals.map((g) => [g.id, flowsOf(data, g.id)]))
  const own = (g: SavingGoal) => (g.start ?? 0) + sum(flows.get(g.id)!, (m) => m.date <= today)
  const held = goals.filter((g) => g !== rest && !g.done).reduce((n, g) => n + own(g), 0)
  const first = `${monthOf(today)}-01`

  const states = goals.map((goal): GoalState => {
    const moves = flows.get(goal.id)!
    const saved = goal === rest ? total - held : own(goal)
    const put = sum(moves, (m) => m.date >= first && m.date <= today && !m.paid)
    const paid = sum(moves, (m) => m.date >= first && m.date <= today && !!m.paid)
    const left = Math.max(0, goal.amount - saved)
    const done = !!goal.done || (goal.amount > 0 && left === 0)
    const by = dateOf(goal, moves, today)
    const from = goal.from && goal.from > first ? goal.from : first
    // A plan made after the 15th starts with the next month.
    const early = goal.from !== undefined && goal.from >= `${monthOf(today)}-16`
    const need = goal.done || early ? 0 : needOf(goal.amount, saved - put - paid, by, goal.each, from)
    const then = goal.from && by && !goal.done ? needOf(goal.amount, saved - sum(moves, (m) => m.date >= goal.from! && m.date <= today), by, goal.each, goal.from) : null
    return {
      goal,
      saved,
      used: -sum(moves, (m) => !!m.paid && m.date <= today),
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
