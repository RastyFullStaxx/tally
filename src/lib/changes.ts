// Changes made on Budget, on Insights and in the sheets. Apart from `ledger.ts`, which the first line typed needs.
import { localDate } from "./dates.ts"
import { restOf, savingsOf } from "./goals.ts"
import { SAVINGS_KEPT, changedAt, firstGoal, known, newEntry, placed, stamp, touch, withCheck, withGoal } from "./ledger.ts"
import type { BillDecision, Carry, Data, Entry, TipVote } from "./model.ts"

export const withAside = (data: Data, aside: number | undefined, now: number): Data => ({ ...data, aside, stamps: touch(data, "aside", now) })

export const withMuted = (data: Data, muted: string[], now: number): Data => ({ ...data, muted, stamps: touch(data, "muted", now) })

export const withCarry = (data: Data, carry: Carry, now: number): Data => ({ ...data, carry, stamps: touch(data, "carry", now) })

/** Sets or clears your answer on one detected bill. */
export function withBill(data: Data, item: string, decision: BillDecision | null, now: number): Data {
  const bills = { ...data.bills }
  if (decision) bills[item] = decision
  else delete bills[item]
  return { ...data, bills, stamps: touch(data, `bill:${item}`, now) }
}

/** Money moved out of a goal and left in savings for none: a line out and a line in, so it can be seen and undone. */
export const outOfGoal = (goal: string, amount: number, date: string, [out, back]: [string, string], now: number): Entry[] => [
  newEntry({ amount, income: true, note: "", category: "savings", goal }, date, out, now),
  newEntry({ amount, income: false, note: "", category: "savings" }, date, back, now + 1),
]

/** Gives savings to a goal, whatever they were for before. */
export function intoGoal(data: Data, ids: readonly string[], goal: string, now: number): Data {
  if (!ids.length) return data
  const moved = new Set(ids)
  return { ...data, entries: data.entries.map((e) => (moved.has(e.id) ? { ...e, goal, updatedAt: stamp(now, changedAt(e)) } : e)) }
}

/**
 * Removes a goal. What was put aside for it stays in savings, for no goal or for the one that takes the rest. What was there
 * before Tally is written on the goal only, so it moves to the one that takes the rest. Without one, what savings come to is
 * written down as a balance, or that money would vanish with the goal. A balance you typed has it already.
 */
export function withoutGoal(data: Data, id: string, now: number): Data {
  const gone = data.goals?.find((g) => g.id === id)
  const rest = restOf((data.goals ?? []).filter((g) => g.id !== id))
  const today = localDate(new Date(now))
  if (gone?.start && !rest && !data.checks?.some((c) => c.of === "savings"))
    data = withCheck(data, { id: `${SAVINGS_KEPT}${id}`, of: "savings", date: today, amount: Math.max(0, savingsOf(data, today).total), at: now })
  if (gone?.start && rest) data = withGoal(data, { ...rest, start: (rest.start ?? 0) + gone.start, at: now })
  const goals = (data.goals ?? []).filter((g) => g.id !== id)
  return { ...data, goals, goal: firstGoal(goals), deleted: { ...data.deleted, [id]: stamp(now, known(data, data.goals, id)) }, stamps: touch(data, "goal", now) }
}

/** Keeps one vote per tip (the latest) and the last 200 in all. */
export const withVote = (data: Data, vote: TipVote): Data => ({ ...data, votes: placed(data, data.votes, vote).slice(-200) })

/** Takes a vote back. It's marked like any other removal, or the second copy would put it back a moment later. */
export const withoutVote = (data: Data, id: string, now: number): Data => ({
  ...data,
  votes: (data.votes ?? []).filter((v) => v.id !== id),
  deleted: { ...data.deleted, [id]: stamp(now, known(data, data.votes, id)) },
})
