// "Can I afford it?" One price against the budget, the cash you've said you have, and the goal, with the sums shown.
import { monthName, shiftMonth } from "../dates.ts"
import { formatPesoWhole as pesos } from "../format.ts"
import type { Facts } from "./facts.ts"
import { savingPace } from "./rules.ts"

export type Answer = {
  verdict: "yes" | "tight" | "no" | "unknown"
  headline: string
  detail: string
  sums: [label: string, value: string][]
}

export function canAfford(price: number, f: Facts): Answer {
  const { plan, cash } = f
  const sums: [string, string][] = []
  const days = Math.max(1, f.daysAfter)
  // A comfortable day is what you usually spend; a bare one is basics only.
  const usualDay = f.forecast.rate || f.basics || 0
  const basics = f.basics ?? usualDay

  let room: number | null = null
  if (plan) {
    room = plan.left - f.dueTotal - price
    sums.push(["Left in the budget", pesos(plan.left)])
  } else if (cash.known) {
    room = cash.amount - f.dueTotal - price
  }
  if (cash.known) sums.push(["In hand", pesos(cash.amount)])
  if (f.dueTotal) sums.push(["Bills still to come", `-${pesos(f.dueTotal)}`])
  sums.push(["This", `-${pesos(price)}`])
  if (room === null) return { verdict: "unknown", headline: "Tally can't tell yet", detail: "Set a budget, or type balance and what you have in hand.", sums: [] }

  const perDay = room / days
  sums.push([`Leaves, for ${days} ${days === 1 ? "day" : "days"}`, `${pesos(Math.max(0, perDay))} a day`])
  if (usualDay) sums.push(["Your usual day", pesos(usualDay)])

  const goal = f.data.goal
  const pace = savingPace(f)
  if (goal && pace > 0 && f.savings.amount < goal.amount) {
    const delay = Math.round((price / pace) * 10) / 10
    if (delay >= 0.5) sums.push([`${goal.name}, if it came from savings`, `${delay} months later`])
  }

  // Money in the budget that isn't in your pocket can't be spent.
  const broke = cash.known && cash.amount - f.dueTotal - price < basics * Math.min(days, f.pay?.gap ?? days)
  if (room >= 0 && !broke && perDay >= usualDay) return { verdict: "yes", headline: "Yes, with room to spare", detail: "Your usual days still fit after it.", sums }
  if (room >= 0 && !broke && perDay >= basics)
    return { verdict: "tight", headline: "Yes, but the rest gets tight", detail: `It works if the next ${days === 1 ? "day stays" : `${days} days stay`} near ${pesos(perDay)}.`, sums }
  const weekly = pace > 0 ? (pace / 30) * 7 : 0
  const weeks = weekly > 0 ? Math.ceil(price / weekly) : 0
  return {
    verdict: "no",
    headline: broke && room >= 0 ? "Not from what's in hand" : `Not in ${monthName(f.month)}`,
    detail:
      weeks > 0 && weeks <= 52
        ? `Setting aside ${pesos(price / weeks)} a week gets you there in ${weeks} ${weeks === 1 ? "week" : "weeks"}.`
        : `Try it against ${monthName(shiftMonth(f.month, 1))}'s budget instead.`,
    sums,
  }
}
