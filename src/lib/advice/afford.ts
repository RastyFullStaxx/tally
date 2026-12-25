// "Can I afford it?" One price against the budget, the cash you've said you have, and the goal, with the sums shown.
import { comingBills, dueIn } from "../bills.ts"
import { total } from "../book.ts"
import { budgetPlan } from "../budget.ts"
import { monthName, shiftMonth, shortDate } from "../dates.ts"
import { formatPesoWhole as pesos } from "../format.ts"
import { addEntries, newEntry } from "../ledger.ts"
import { days, row, short, type Line } from "./card.ts"
import { factsOf, type Facts } from "./facts.ts"
import { budgetHeading, budgetOver, cashPace, cashShort } from "./safety.ts"
import { nextGoal } from "./saving.ts"

export type Answer = {
  verdict: "yes" | "tight" | "no" | "unknown"
  headline: string
  detail: string
  sums: Line[]
}

/** What next month's budget has left once its bills are taken off, and its usual days as well. */
function nextMonth(f: Facts, usual: number): { afterBills: number; room: number } {
  const month = shiftMonth(f.month, 1)
  const plan = budgetPlan(f.data, month, f.today)
  const afterBills = plan ? plan.amount - plan.kept - total(dueIn(comingBills(f.data, f.today), month)) : 0
  return { afterBills, room: afterBills - usual * (plan?.days ?? 0) }
}

/** Whether Tally would warn about the money once this is bought: "room to spare" can't be taken back a tap later. */
function warnsAfter(price: number, f: Facts): boolean {
  const bought = newEntry({ amount: price, income: false, note: "something new", category: "other" }, f.today, "asked", 0)
  const after = factsOf(addEntries(f.data, [bought]), f.today)
  return [cashShort, cashPace, budgetOver, budgetHeading].some((rule) => rule(after))
}

/**
 * No means the money isn't there: past the budget once its bills are paid, or gone before pay comes. When it's there and
 * only the days after get thinner, the answer is yes, with what's left a day.
 */
export function canAfford(price: number, f: Facts): Answer {
  const { plan, cash, ahead, forecast } = f
  if (!plan && !cash.known) return { verdict: "unknown", headline: "Tally can't tell yet", detail: "Set a budget, or type balance and what you have in hand.", sums: [] }
  // A usual day is what you mostly spend; a bare one is needs only.
  const rate = forecast.rate || f.basics || 0
  const needs = f.basics ?? rate
  const until = ahead.payday ? shortDate(ahead.payday) : null
  const month = monthName(f.month)

  // Two limits, each over its own days: the budget to the month's end, the cash to the next payday. The budget's days are
  // the ones the forecast counts on, so December's cost more.
  const budget = plan && { left: plan.left, due: plan.due, likely: forecast.likely, days: Math.max(1, f.daysAfter), usual: rate * (1 + forecast.warm) }
  const pocket = cash.known ? { left: cash.amount, due: ahead.dueTotal, likely: ahead.likely, days: Math.max(1, ahead.days), usual: rate } : null
  // Cash that won't cover needs until pay comes isn't there, whatever the budget says.
  const broke = !!pocket && pocket.left - pocket.due - price < needs * ahead.days
  const spareDay = (x: NonNullable<typeof budget>) => (x.left - x.due - price) / x.days - x.usual
  const side = broke || !budget || (pocket && spareDay(pocket) < spareDay(budget)) ? pocket! : budget
  const { left, due, likely, usual } = side
  const room = left - due - price
  const each = room / side.days

  const sums: Line[] = [[side === budget ? `Left in ${month}'s budget` : "In hand", pesos(left)]]
  sums.push(...row(side === budget ? "Bills still to come" : `Bills ${until ? `until ${until}` : "ahead"}`, likely - due), ...row("Likely bills", -likely), ["This", `-${pesos(price)}`])
  if (room >= 0) sums.push([`Leaves, for ${days(side.days)}`, `${pesos(each)} a day`])
  if (broke && needs) sums.push(["A day of needs", pesos(needs)])
  else if (usual && forecast.trust !== "none") sums.push([side === budget && forecast.warm ? "A usual December day" : "Your usual day", pesos(usual)])

  const goal = nextGoal(f)
  if (goal?.pace) {
    const later = Math.round((price / goal.pace) * 10) / 10
    if (later >= 0.5 && later <= 60) sums.push([`${short(goal.goal.name)}, if it came from savings`, `${later} months later`])
  }

  if (room >= 0 && !broke) {
    if (each >= usual && forecast.trust === "none")
      return {
        verdict: "tight",
        headline: "Yes, going by what's left",
        detail: `It leaves about ${pesos(each)} a day for ${days(side.days)}. Too little is logged to know what your days usually take.`,
        sums,
      }
    if (each >= usual && !warnsAfter(price, f)) return { verdict: "yes", headline: "Yes, with room to spare", detail: "Your usual days still fit after it.", sums }
    return { verdict: "tight", headline: "Yes, but the rest gets tight", detail: `It works if the next ${side.days === 1 ? "day stays" : `${side.days} days stay`} near ${pesos(each)}.`, sums }
  }

  // Already past it before this: saying it doesn't fit would only be half of it.
  if (side === budget && room + price < 0)
    return { verdict: "no", headline: `${month}'s budget is used up already`, detail: `With this it would be ${pesos(-room)} past it${due ? ", bills to come included" : ""}.`, sums }

  const weekly = goal?.pace ? (goal.pace / 30) * 7 : 0
  const weeks = weekly > 0 ? Math.ceil(price / weekly) : 0
  const cheap = price <= Math.max(rate * 7, 100000)
  const detail = () => {
    const wait = side === pocket && until && `Pay usually comes around ${until}. It fits better after that.`
    if (wait && cheap) return wait
    if (weeks >= 2 && weeks <= 52 && price > rate * 3) return `Setting aside ${pesos(price / weeks)} a week gets you there in ${weeks} weeks.`
    if (side === budget) {
      const next = nextMonth(f, rate)
      const name = monthName(shiftMonth(f.month, 1))
      if (next.room >= price) return `It would fit ${name}'s budget better.`
      // Lunch isn't something to save up for.
      if (cheap) return `${room + price > 0 ? pesos(room + price) : "Nothing"} is left for the ${days(side.days)} to go${due ? ", bills apart" : ""}.`
      return `${price > next.afterBills ? "It's more than a month's budget can take" : `${name}'s usual days leave no room for it either`}, so it's something to save up for.`
    }
    if (wait) return f.pay?.usual && price > f.pay.usual ? "It's more than one pay brings in, so it's something to save up for." : wait
    return "What's in hand is needed for the days ahead."
  }
  return { verdict: "no", headline: side === pocket ? "Not from what's in hand" : `Not in ${month}`, detail: detail(), sums }
}
