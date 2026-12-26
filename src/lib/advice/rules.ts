// The advisor. Rules run in a fixed order of importance: don't run out of money, pay the bills, keep the budget, then put
// money aside, then habits. Each card is one headline with one figure, one reason and one thing to do in the app; how it
// was worked out sits behind "Why?". A rule stays quiet unless the notebook holds what it needs. No service is asked and
// nothing leaves the phone.
import { daysKept } from "../book.ts"
import { dayNumber, monthName } from "../dates.ts"
import { MOST_DAYS } from "../forecast.ts"
import { formatPesoWhole as pesos } from "../format.ts"
import type { TipVote } from "../model.ts"
import { days, up, type Card, type Rule } from "./card.ts"
import type { Facts } from "./facts.ts"
import { aboveUsual, bigDay, calmer, firstWeek, gaps, habit, lentBefore, limitsKept, loanApps, overIncome, owedToYou, priceRise, renews, surprises, youOwe } from "./habits.ts"
import { billsDue, budgetHeading, budgetOver, budgetTooLow, cashPace, cashShort, firstBills, limitReached, noBudget } from "./safety.ts"
import { bigBill, cushion, goals, goalsShort, keptTight, paidOff, payday, thirteenth } from "./saving.ts"

export { LIMITS, TOPICS, type Action, type Card, type Topic } from "./card.ts"
export { runsOut } from "./safety.ts"

const RULES: [kind: string, topic: Card["topic"], rule: Rule][] = [
  ["cash-short", "safety", cashShort],
  ["budget-over", "budget", budgetOver],
  ["budget-heading", "budget", budgetHeading],
  ["limit", "budget", limitReached],
  ["cash-pace", "safety", cashPace],
  ["bill-due", "bills", billsDue],
  // Wrong facts early: the cards after it are worked out from them.
  ["lent-before", "people", lentBefore],
  ["payday", "saving", payday],
  ["thirteenth", "saving", thirteenth],
  ["big-bill", "saving", bigBill],
  ["first-week", "habits", firstWeek],
  ["first-bills", "bills", firstBills],
  ["no-budget", "budget", noBudget],
  ["budget-too-low", "budget", budgetTooLow],
  ["kept-tight", "saving", keptTight],
  ["goals-short", "saving", goalsShort],
  ["loan-apps", "bills", loanApps],
  ["price-rise", "bills", priceRise],
  ["renews", "bills", renews],
  ["over-income", "budget", overIncome],
  ["owed", "people", owedToYou],
  ["you-owe", "people", youOwe],
  ["big-day", "habits", bigDay],
  ["above-usual", "habits", aboveUsual],
  ["gaps", "habits", gaps],
  ["surprises", "habits", surprises],
  ["cushion", "saving", cushion],
  ["habit", "habits", habit],
  ["paid-off", "bills", paidOff],
  ["goal", "saving", goals],
  ["limits-kept", "budget", limitsKept],
  ["calmer", "habits", calmer],
]

/** Warnings about running out, bills and the budget always show; your answers only quiet the rest. */
const SAFETY = new Set(["cash-short", "bill-due", "budget-over", "budget-heading"])
export const isSafety = (kind: string) => SAFETY.has(kind)
/**
 * What stays true for weeks. These take turns, three days each, and rest in between: a card that has been read ten times is
 * wallpaper, and it hides the next one.
 */
const SLOW = new Set(["first-bills", "loan-apps", "no-budget", "over-income", "owed", "you-owe", "surprises", "cushion", "habit", "goal"])
const TURN = 3
const LEAST_TURNS = 3
const DAY = 86_400_000

/**
 * The cards for today, most important first. A card marked Not useful goes away, and after two such answers its kind
 * rests for two months. A topic you switched off stays off, except for money running out.
 */
export function advise(f: Facts, votes: readonly TipVote[] = [], now = 0): Card[] {
  if (!f.book.size) return []
  const against = votes.filter((v) => v.vote < 0)
  const resting = (kind: string) => against.filter((v) => v.kind === kind && now - v.at < 60 * DAY).length >= 2
  const cards: Card[] = []
  for (const [kind, topic, rule] of RULES) {
    if (f.data.muted?.includes(topic)) continue
    // The budget card already names the category that's running ahead.
    if (kind === "above-usual" && cards.some((c) => c.kind === "budget-over" || c.kind === "budget-heading" || c.kind === "limit")) continue
    const card = rule(f)
    // Two rules can reach the same conclusion: the more important one says it.
    if (!card || cards.some((c) => c.id === card.id || (card.bill && c.bill === card.bill))) continue
    if (SAFETY.has(kind) || !(against.some((v) => v.id === card.id) || resting(kind))) cards.push({ ...card, kind, topic })
  }
  return cards
}

/**
 * The three to show, and the rest for "More". Two warnings at most, one good thing when there's room, and one card that
 * asks to put money aside: none next to money running out, because several asks get none of them done.
 */
export function shortlist(cards: readonly Card[], today = "1970-01-01"): { top: Card[]; more: Card[] } {
  const broke = cards.some((c) => c.kind === "cash-short" || c.kind === "cash-pace")
  const saver = broke ? undefined : cards.find((c) => c.saves)
  const slow = cards.filter((c) => SLOW.has(c.kind))
  // Without a budget there's little else to say, so that one fills an empty screen.
  const turn = slow[Math.floor(dayNumber(today) / TURN) % Math.max(slow.length, LEAST_TURNS)] ?? (cards.length === slow.length ? slow.find((c) => c.kind === "no-budget") : undefined)
  const fits = cards.filter((c) => (!c.saves || c === saver) && (!SLOW.has(c.kind) || c === turn))
  const warnings = fits.filter((c) => c.group === "now").slice(0, 2)
  const good = warnings.length < 2 ? fits.find((c) => c.group === "good") : undefined
  const others = fits.filter((c) => c.group === "soon" || c.group === "look")
  const top = [...warnings, ...others.slice(0, 3 - warnings.length - (good ? 1 : 0)), good].filter((c): c is Card => !!c)
  return { top, more: cards.filter((c) => !top.includes(c)) }
}

/** The month in one sentence, for the top of Insights. `ahead` is whether it says where the month will end. */
export function verdict(f: Facts): { headline: string; detail: string; tone: "over" | "good" | "plain"; ahead?: boolean } {
  const name = monthName(f.month)
  if (!f.now.spends.length) return { headline: `Nothing spent in ${name} yet`, detail: "Entries you type on Today show up here.", tone: "plain" }
  if (!f.plan)
    return {
      headline: `${pesos(f.now.spent)} spent in ${name}`,
      detail: `About ${pesos((f.now.spent - f.now.bills) / daysKept(f.book, f.month, f.today))} a day, bills apart.`,
      tone: "plain",
      ahead: f.bills.length > 0,
    }
  if (f.plan.left < 0)
    return { headline: `${pesos(-f.plan.left)} over budget`, detail: `${pesos(f.plan.spent)} spent of ${pesos(f.plan.available)}, with ${days(f.plan.daysLeft)} to go.`, tone: "over" }
  if (f.forecast.trust === "none") return { headline: `${pesos(f.plan.left)} left for ${days(f.plan.daysLeft)}`, detail: "A forecast shows up once there's enough to go on.", tone: "plain" }
  const { trust, low, high, total, likely } = f.forecast
  const under = Math.round((f.plan.available - total) / 10000) * 10000
  // Forgotten days can only add spending, so a gappy log can say "over" and never "under".
  if (under >= 0 && f.complete.share < MOST_DAYS)
    return {
      headline: `${pesos(f.now.spent)} logged so far`,
      detail: `From ${f.complete.logged} of the last ${days(f.complete.days)}. With more of them, Tally can say where ${name} is heading.`,
      tone: "plain",
    }
  // So can a bill nobody has told Tally about: with none known in the first two months, "under" would promise too much.
  if (under >= 0 && trust === "point" && !f.bills.length && !likely)
    return {
      headline: `${pesos(f.now.spent)} of ${pesos(f.plan.available)} so far`,
      detail: `About ${pesos(f.forecast.rate)} a day, bills apart. Rent or power Tally hasn't seen would come on top.`,
      tone: "plain",
    }
  const counted = likely ? ` ${pesos(likely)} of likely bills is counted.` : ""
  return {
    ahead: true,
    // Two in a hundred is closer than any of this can tell.
    headline: Math.abs(under) > f.plan.available / 50 ? `Heading for ${pesos(Math.abs(under))} ${under > 0 ? "under" : "over"}` : "Heading for right on budget",
    detail: `${trust === "range" && up(low, 500) < up(high, 500) ? `Anywhere from ${pesos(up(low, 500))} to ${pesos(up(high, 500))}` : `About ${pesos(total)} in all`}. The budget is ${pesos(f.plan.available)}.${counted}`,
    // Coral is for what's really over: here, when even the low end is.
    tone: (trust === "range" ? low : total) > f.plan.available ? "over" : under >= 0 ? "good" : "plain",
  }
}
