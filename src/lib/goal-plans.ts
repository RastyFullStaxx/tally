// Planning a goal: whether it has done its job, what changing it does to its plan, and a date that would work. And putting
// back one that was removed. Apart from `goals.ts` and `ledger.ts`, which Today needs, because only the sheets and the
// advisor do any of this.
import { monthOf, shiftMonth } from "./dates.ts"
import { restOf, type GoalState } from "./goals.ts"
import { SAVINGS_KEPT, withGoal, withoutCheck } from "./ledger.ts"
import type { Data, SavingGoal } from "./model.ts"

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

/**
 * Puts back a goal that was removed, as it was `before`. Removing it moved what was there before Tally to the goal that takes
 * the rest, or wrote it down as a balance (see `withoutGoal`). That's taken back out, or the same money would be there twice.
 * A goal that has started taking the rest since goes on with it.
 */
export function restoreGoal(data: Data, before: Data, id: string, now: number): Data {
  const goal = before.goals?.find((g) => g.id === id)
  if (!goal) return data
  const { rest, ...own } = goal
  const start = goal.start ?? 0
  const heir = restOf((data.goals ?? []).filter((g) => g.id !== id))
  const was = before.goals!.find((g) => g.id === heir?.id)
  const kept = `${SAVINGS_KEPT}${id}`
  const hasKept = (d: Data) => !!d.checks?.some((c) => c.id === kept)
  let next = data
  if (heir && start && (heir.start ?? 0) - (was?.start ?? 0) >= start) next = withGoal(next, { ...heir, start: heir.start! - start || undefined, at: now })
  else if (hasKept(data) && !hasKept(before)) next = withoutCheck(next, kept, now)
  return withGoal(next, { ...own, ...(rest && (!heir || was?.rest) ? { rest } : {}), at: now })
}

/** The month a goal gets there at its pace, for suggesting another date. Null without a pace, or past five years. */
export function likelyMonth(g: GoalState, today: string): string | null {
  const months = g.pace ? Math.ceil(g.left / g.pace) : Infinity
  return months <= 60 ? shiftMonth(monthOf(today), Math.max(1, months)) : null
}
