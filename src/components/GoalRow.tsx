import { Art } from "@/components/category"
import { pictureFor } from "@/components/Pictures"
import { Bar } from "@/components/ui/Bar"
import { RowButton } from "@/components/ui/Card"
import { reachText } from "@/lib/advice/saving"
import { cx } from "@/lib/cx"
import { fullDate } from "@/lib/dates"
import { formatPesoWhole as pesos } from "@/lib/format"
import { isUsed } from "@/lib/goal-plans"
import type { GoalState } from "@/lib/goals"
import type { SavingGoal } from "@/lib/model"

/** The picture you gave it, or the one its name asks for. */
export const pictureOf = (g: SavingGoal) => g.art ?? pictureFor(g.name) ?? "savings"

/** One line on how a goal is doing, in the words that help most: this month first, then when it'll be there. */
function goalLine(g: GoalState, today: string): string {
  if (g.goal.done) return g.used ? `${pesos(g.used)} used` : "Finished"
  if (g.done) return isUsed(g) ? `${pesos(g.used)} used` : g.bought ? `All there, with ${pesos(g.bought)} used` : "All there"
  if (g.by && g.by < today) return `${fullDate(g.by, today)} has passed`
  if (g.need) return g.put >= g.need ? `${pesos(g.put)} in this month` : g.put ? `${pesos(g.put)} of ${pesos(g.need)} this month` : `${pesos(g.need)} this month`
  if (g.reach) return `At your pace, ${reachText(g.reach)}`
  return g.put ? `${pesos(g.put)} in this month` : g.goal.amount ? `${pesos(g.left)} to go` : "No target"
}

/** A goal in a list: its picture, what's in it and how it's doing. */
export function GoalRow({ state, today, onOpen }: { state: GoalState; today: string; onOpen: () => void }) {
  const { goal, saved } = state
  return (
    <RowButton onClick={onOpen} className={cx("min-h-16 flex-nowrap py-2", goal.done && "opacity-60")}>
      <Art art={pictureOf(goal)} size={40} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="max-w-full min-w-0 truncate font-medium">{goal.name}</span>
          <span className="shrink-0 font-medium money">{pesos(Math.max(0, saved))}</span>
        </span>
        {goal.amount > 0 && !goal.done && (
          <span className="my-1.5 block">
            <Bar label={goal.name} text={`${pesos(Math.max(0, saved))} of ${pesos(goal.amount)}`} value={Math.max(0, Math.min(saved, goal.amount))} max={goal.amount} color="var(--lime)" />
          </span>
        )}
        <span className="flex flex-wrap justify-between gap-x-2 text-small text-faint money">
          <span className="min-w-0">{goalLine(state, today)}</span>
          {goal.amount > 0 && !goal.done && <span className="shrink-0">of {pesos(goal.amount)}</span>}
        </span>
      </span>
    </RowButton>
  )
}
