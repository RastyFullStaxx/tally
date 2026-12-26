// Planning a goal: whether it has done its job, what changing it does to its plan, and a date that would work. Apart from
// `goals.ts`, which Today needs, because only the Goals sheet and the advisor plan anything.
import { monthOf, shiftMonth } from "./dates.ts"
import type { GoalState } from "./goals.ts"
import type { SavingGoal } from "./model.ts"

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

/** The month a goal gets there at its pace, for suggesting another date. Null without a pace, or past five years. */
export function likelyMonth(g: GoalState, today: string): string | null {
  const months = g.pace ? Math.ceil(g.left / g.pace) : Infinity
  return months <= 60 ? shiftMonth(monthOf(today), Math.max(1, months)) : null
}
