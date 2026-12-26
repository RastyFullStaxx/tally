// "Can I afford it?" One price against the budget, the cash you've said you have, and the goal, with the sums shown.
import { comingBills, dueBetween } from "../bills.ts"
import { dueIn } from "../bills-ahead.ts"
import { total } from "../book.ts"
import { budgetPlan } from "../budget.ts"
import { daysBetween, monthName, shiftDay, shiftMonth } from "../dates.ts"
import { MOST_DAYS } from "../forecast.ts"
import { capitalize, formatPesoWhole as pesos } from "../format.ts"
import { addEntries, newEntry } from "../ledger.ts"
import { days, dueRow, keptApart, payWaits, row, rows, short, thenDue, untilPay, type Line } from "./card.ts"
import { factsOf, isStale, type Facts } from "./facts.ts"
import { budgetHeading, budgetOver, cashPace, cashShort, isOff } from "./safety.ts"
import { inHand, nextGoal } from "./saving.ts"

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

/** What's there once pay has come, less the bills and needs up to the pay after it. 0 when nobody knows when that is. */
function afterPay({ data, today, pay, ahead, basics }: Facts, have: number): number {
  const [next, then] = pay?.coming ?? []
  if (!then) return 0
  const due = dueBetween(comingBills(data, today), today, shiftDay(then, -1)).filter((d) => d.date >= next)
  return have - ahead.need + (pay!.usual ?? pay!.last.amount) - due.reduce((n, d) => n + d.hand, 0) - (basics ?? 0) * daysBetween(next, then)
}

/**
 * Whether Tally would warn about the money once this is bought: "room to spare" can't be taken back a tap later. Something
 * big counts once, and something small moves the daily pace, so the most that still does is tried as well: when that gets a
 * warning, nothing dearer has room to spare.
 */
const warnsAfter = (price: number, f: Facts): boolean =>
  [...new Set([price, Math.min(price, Math.floor(f.forecast.once))])].some((amount) => {
    const bought = newEntry({ amount, income: false, note: "something new", category: "other" }, f.today, "asked", 0)
    const after = factsOf(addEntries(f.data, [bought]), f.today)
    return [cashShort, cashPace, budgetOver, budgetHeading].some((rule) => rule(after))
  })

/**
 * No means the money isn't there: past the budget once its bills are paid, or gone before pay comes. When it's there and
 * only the days after get thinner, the answer is yes, with what's left a day. Something dearer never gets a better answer.
 */
export function canAfford(price: number, f: Facts): Answer {
  const { plan, ahead, forecast } = f
  // Without a budget or a balance there's still the last pay, for someone who earns more than they spend.
  const ofPay = plan || f.cash.known ? 0 : (inHand(f) ?? 0)
  const cash = ofPay > 0 ? { known: true, amount: ofPay } : f.cash
  const hand = ofPay > 0 ? "what's left of your pay" : "what's in hand"
  if (!plan && !cash.known) return { verdict: "unknown", headline: "Tally can't tell yet", detail: "Set a budget, or type balance and what you have in hand.", sums: [] }
  if (isOff(f)) return { verdict: "unknown", headline: "The count is below zero, so it can't tell", detail: "Type balance and what you have in hand, then ask again.", sums: [["In hand by the log", pesos(cash.amount)]] } // prettier-ignore
  // A usual day is what you mostly spend; a bare one is needs only.
  const rate = forecast.rate || f.basics || 0
  const needs = f.basics ?? 0
  const until = ahead.payday ? untilPay(f) : null
  const month = monthName(f.month)

  // Two limits, each over its own days: the budget to the month's end, the cash to the next payday. The budget's days are
  // the ones the forecast counts on, so December's cost more.
  const blank = plan?.blank.cost ?? 0 // what days nobody wrote down likely took, as Today counts it
  const budget = plan && { left: plan.left - blank, due: plan.due, likely: forecast.likely, after: 0, days: Math.max(1, f.daysAfter), last: !f.daysAfter, usual: rate * (1 + forecast.warm) }
  // Without a payday nothing says that money comes before the bills right after those days, so what's left covers them too.
  // When needs leave too little for that (`missed`), the answer is about those bills.
  const { after } = ahead
  const then = cash.amount - ahead.need - price
  const missed = cash.known && then < total(after)
  const pocket = cash.known ? { left: cash.amount, due: ahead.dueTotal, likely: ahead.likely, after: missed ? 0 : total(after), days: Math.max(1, ahead.days), last: !ahead.days, usual: rate } : null
  type Side = NonNullable<typeof budget>
  const roomIn = (x: Side) => x.left - x.due - x.after - price
  // In the first week a day takes what the days so far did, or half of what there is for each when nothing is logged. Something
  // dearer than such a day that leaves next to nothing for the others isn't affordable.
  const early = f.basics === null
  // Days nobody wrote down can only have taken from what's left, so with some missing there's no "room to spare".
  const gappy = forecast.trust === "none" || f.complete.share < MOST_DAYS
  const soFar = (x: Side) => rate || (x.left - x.due) / x.days / 2
  const thin = (x: Side) => early && !x.last && price > soFar(x) && (x.left - x.due - price) / x.days < soFar(x) / 4
  // Cash that won't cover needs until pay comes isn't there, whatever the budget says.
  const broke = cash.known && then < 0
  const gone = broke ? pocket : [budget, pocket].find((x) => x && (roomIn(x) < 0 || thin(x)))
  const spareDay = (x: Side) => roomIn(x) / x.days - x.usual
  const side = gone ?? (!budget || (pocket && (missed || spareDay(pocket) < spareDay(budget))) ? pocket! : budget)
  const { left, due, likely, usual } = side
  const room = roomIn(side)
  const each = room / side.days
  // On the last day of the month, or with pay coming tomorrow, there's no day after this one to plan for.
  const lastDay = side.last
  const leaves = side === budget ? "for the rest of today" : payWaits(f) ? "until pay comes" : "until pay comes tomorrow"
  const one = after.length === 1
  const kept = side.after ? ` ${keptApart(after)}.` : ""

  const sums: Line[] = [[side === budget ? `Left in ${month}'s budget` : ofPay > 0 ? "Left of your last pay" : "In hand", pesos(side === budget ? left + blank : left)]]
  if (side === budget) sums.push(...row("Blank days, likely", -blank))
  sums.push(...row(side === budget ? "Bills still to come" : `Bills ${until ? `until ${until}` : "ahead"}`, likely - due), ...row("Likely bills", -likely))
  if (side.after) sums.push(...rows(after.map(dueRow), 2).map(([name, amount]): Line => [name, `-${amount}`]))
  sums.push(["This", `-${pesos(price)}`])
  if (room >= 0) sums.push(lastDay ? ["Leaves, for today", pesos(room)] : [`Leaves, for ${days(side.days)}`, `${pesos(each)} a day`])
  if ((broke || (missed && !gone)) && needs) sums.push(["A day of needs", pesos(needs)])
  else if (early) sums.push(...row("A day so far", rate))
  else if (usual && !gappy) sums.push([side === budget && forecast.warm ? "A usual December day" : "Your usual day", pesos(usual)])

  const goal = nextGoal(f)
  if (goal?.pace) {
    const later = Math.round((price / goal.pace) * 10) / 10
    if (later >= 0.5 && later <= 60) sums.push([`${short(goal.goal.name)}, if it came from savings`, `${later} months later`])
  }

  if (!gone) {
    if (missed)
      return {
        verdict: "tight",
        headline: `Yes, but then ${one ? "comes" : "come"} ${thenDue(after)}`,
        detail: `${early ? `This leaves ${pesos(then)} for ${one ? "it" : "them"} and the days until then` : `Needs until then leave about ${pesos(then)}`}, and ${one ? "it takes" : "they take"} ${pesos(total(after))}.`,
        sums: [...sums, ...rows(after.map(dueRow), 2)],
      }
    if (early && !lastDay && each < soFar(side))
      return {
        verdict: "tight",
        headline: `Yes, but it leaves ${pesos(each)} a day`,
        detail: `That's for ${days(side.days)}.${kept} ${rate ? `So far a day took about ${pesos(rate)}.` : "It's too early to know what a day takes."}`,
        sums,
      }
    if (early || (gappy && each >= usual))
      return {
        verdict: "tight",
        headline: "Yes, going by what's left",
        detail: `It leaves about ${lastDay ? `${pesos(room)} ${leaves}` : `${pesos(each)} a day for ${days(side.days)}`}.${kept} Too little is logged to know what your days usually take.`,
        sums,
      }
    if (each >= usual && isStale(f))
      return {
        verdict: "tight",
        headline: "Yes, going by what's written",
        detail: `${days(f.unwritten)} in a row are blank, so there may be less. Type balance and what you have to be sure.`,
        sums,
      }
    if (each >= usual && !warnsAfter(price, f)) return { verdict: "yes", headline: "Yes, with room to spare", detail: `Your usual days still fit after it.${kept}`, sums }
    return {
      verdict: "tight",
      headline: "Yes, but the rest gets tight",
      // Less than needs take isn't an amount that works, though the money for it is there.
      detail: lastDay
        ? `It leaves ${pesos(room)} ${leaves}.`
        : side === budget && each < needs
          ? `It leaves about ${pesos(each)} a day in ${month}'s budget, and needs take about ${pesos(needs)}.`
          : `It works if the next ${side.days === 1 ? "day stays" : `${side.days} days stay`} near ${pesos(each)}.${kept}`,
      sums,
    }
  }

  // Already past it before this: saying it doesn't fit would only be half of it, and so would a "no" to lunch.
  if (side === budget && room + price < 0)
    return {
      verdict: "no",
      headline: plan!.left > 0 ? `${blank ? "Bills and blank days take" : "Bills take"} what's left${blank ? "" : ` of ${month}'s budget`}` : `${month}'s budget is used up already`,
      detail: `With this it would be ${pesos(-room)} past it${due ? ", bills to come included" : ""}.${price <= needs ? ` A day still takes about ${pesos(needs)} for needs.` : ""}`,
      sums,
    }

  const weekly = goal?.pace ? (goal.pace / 30) * 7 : 0
  const weeks = weekly > 0 ? Math.ceil(price / weekly) : 0
  const cheap = price <= Math.max(rate * 7, 100000)
  const detail = () => {
    const wait = side === pocket && until && `${payWaits(f) ?? `Pay usually comes around ${until}`}. It fits better after that.`
    // A lunch or a load does, whatever that pay is for.
    if (wait && price <= Math.max(rate, 20000, afterPay(f, cash.amount))) return wait
    if (weeks >= 2 && weeks <= 52 && price > rate * 3) return `Setting aside ${pesos(price / weeks)} a week gets you there in ${weeks} weeks.`
    if (side === budget) {
      const next = nextMonth(f, rate)
      const name = monthName(shiftMonth(f.month, 1))
      if (next.room >= price) return `It would fit ${name}'s budget better.`
      // Lunch isn't something to save up for.
      if (cheap) return `${room + price > 0 ? pesos(room + price) : "Nothing"} is left for ${plan!.daysLeft > 1 ? `the ${days(plan!.daysLeft)} to go` : "today"}${due ? ", bills apart" : ""}.`
      return `${price > next.afterBills ? "It's more than a month's budget can take" : `${name}'s usual days leave no room for it either`}, so it's something to save up for.`
    }
    if (wait) return "It's more than one pay leaves after bills and needs, so it's something to save up for."
    return `${capitalize(hand)} is needed for the days ahead.`
  }
  return { verdict: "no", headline: side === pocket ? `Not from ${hand}` : `Not in ${month}`, detail: detail(), sums }
}
