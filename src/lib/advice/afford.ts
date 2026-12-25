// "Can I afford it?" One price against the budget, the cash you've said you have, and the goal, with the sums shown.
import { monthName, shiftMonth, shortDate } from "../dates.ts"
import { formatPesoWhole as pesos } from "../format.ts"
import { days, short, type Line } from "./card.ts"
import type { Facts } from "./facts.ts"
import { nextGoal } from "./saving.ts"

export type Answer = {
  verdict: "yes" | "tight" | "no" | "unknown"
  headline: string
  detail: string
  sums: Line[]
}

/**
 * No means the money isn't there: past the budget once its bills are paid, or gone before pay comes. When it's there and
 * only the days after get thinner, the answer is yes, with what's left a day.
 */
export function canAfford(price: number, f: Facts): Answer {
  const { plan, cash, ahead } = f
  if (!plan && !cash.known) return { verdict: "unknown", headline: "Tally can't tell yet", detail: "Set a budget, or type balance and what you have in hand.", sums: [] }
  // A usual day is what you mostly spend; a bare one is needs only.
  const usual = f.forecast.rate || f.basics || 0
  const needs = f.basics ?? usual
  const until = ahead.payday ? shortDate(ahead.payday) : null

  // Two limits, each over its own days: the budget to the month's end, the cash to the next payday.
  const budget = plan && { room: plan.left - f.dueTotal - price, days: Math.max(1, f.daysAfter) }
  const pocket = cash.known ? { room: cash.amount - ahead.dueTotal - price, days: Math.max(1, ahead.days) } : null
  const tighter = budget && pocket ? (pocket.room / pocket.days < budget.room / budget.days ? "pocket" : "budget") : budget ? "budget" : "pocket"
  const { room, days: left } = (tighter === "budget" ? budget : pocket)!
  const each = room / left

  const sums: Line[] = []
  if (tighter === "budget") sums.push([`Left in ${monthName(f.month)}'s budget`, pesos(plan!.left)], ...(f.dueTotal ? [["Bills still to come", `-${pesos(f.dueTotal)}`] as Line] : []))
  else sums.push(["In hand", pesos(cash.amount)], ...(ahead.dueTotal ? [[`Bills ${until ? `until ${until}` : "ahead"}`, `-${pesos(ahead.dueTotal)}`] as Line] : []))
  sums.push(["This", `-${pesos(price)}`])
  if (room >= 0) sums.push([`Leaves, for ${days(left)}`, `${pesos(each)} a day`])
  if (usual) sums.push(["Your usual day", pesos(usual)])

  const goal = nextGoal(f)
  if (goal?.pace) {
    const later = Math.round((price / goal.pace) * 10) / 10
    if (later >= 0.5 && later <= 60) sums.push([`${short(goal.goal.name)}, if it came from savings`, `${later} months later`])
  }

  if (room >= 0 && each >= usual) return { verdict: "yes", headline: "Yes, with room to spare", detail: "Your usual days still fit after it.", sums }
  // Cash that won't cover needs until pay comes isn't there, whatever the budget says.
  if (room >= 0 && !(tighter === "pocket" && room < needs * left))
    return { verdict: "tight", headline: "Yes, but the rest gets tight", detail: `It works if the next ${left === 1 ? "day stays" : `${left} days stay`} near ${pesos(each)}.`, sums }

  // Already past it before this: saying it doesn't fit would only be half of it.
  if (plan && tighter === "budget" && room + price < 0)
    return {
      verdict: "no",
      headline: `${monthName(f.month)}'s budget is used up already`,
      detail: `With this it would be ${pesos(-room)} past it${f.dueTotal ? ", bills to come included" : ""}.`,
      sums,
    }

  const wait = tighter === "pocket" ? until : null
  const next = monthName(shiftMonth(f.month, 1))
  const weekly = goal?.pace ? (goal.pace / 30) * 7 : 0
  const weeks = weekly > 0 ? Math.ceil(price / weekly) : 0
  return {
    verdict: "no",
    headline: tighter === "pocket" ? "Not from what's in hand" : `Not in ${monthName(f.month)}`,
    detail:
      wait && price <= Math.max(usual * 7, 100000)
        ? `Pay usually comes around ${wait}. It fits better after that.`
        : weeks >= 2 && weeks <= 52 && price > usual * 3
          ? `Setting aside ${pesos(price / weeks)} a week gets you there in ${weeks} weeks.`
          : plan
            ? `It would fit ${next}'s budget better.`
            : wait
              ? `Pay usually comes around ${wait}. It fits better after that.`
              : "What's in hand is needed for the days ahead.",
    sums,
  }
}
