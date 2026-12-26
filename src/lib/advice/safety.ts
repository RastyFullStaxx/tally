// What can hurt before the next payday: money running out, bills, the budget and its limits.
import { spentOn, total } from "../book.ts"
import { fromTomorrow } from "../budget.ts"
import { dayOf, daysBetween, longDate, monthName, monthOf, shiftDay, shiftMonth, shortDate } from "../dates.ts"
import { billWord, dueBetween, installmentPaid, type Due } from "../bills.ts"
import { capitalize, formatPesoWhole as pesos, roundDown } from "../format.ts"
import { MOST_DAYS } from "../forecast.ts"
import type { Card, Line, Rule } from "./card.ts"
import { billRows, CREDIT_CARD, days, down, isChoice, label, LENDING_APP, list, nameOf, payLine, payWaits, row, seeDue, short, stop, untilPay, up } from "./card.ts"
import { againstUsual, risen, type Facts } from "./facts.ts"

/** Whether the cash counted from the last balance typed can't be right. */
export const isOff = ({ cash }: Facts) => cash.known && cash.amount <= -5000

/** The first day the cash doesn't cover, at `each` a day and the bills, until pay comes. Null when it lasts. */
export function runsOut(f: Facts, each = f.basics): string | null {
  if (!f.cash.known || each === null) return null
  let left = f.cash.amount
  for (let i = 0; i <= f.ahead.days; i++) {
    const date = shiftDay(f.today, i)
    left -= (i ? each : 0) + total(f.ahead.due.filter((d) => d.date === date))
    if (left < 0) return date
  }
  return null
}

/**
 * Money that won't last until pay comes. Pay that lands later doesn't help, so it's never counted: it's what the warning
 * is about.
 */
export const cashShort: Rule = (f) => {
  const { ahead, cash } = f
  // Nobody holds less than nothing: something is missing from the log, and every figure that starts from the count is off by it.
  if (isOff(f))
    return {
      id: `count-off:${cash.since}`,
      group: "now",
      figure: -cash.amount,
      headline: `Your count is ${pesos(-cash.amount)} below zero`,
      reason: "Money that came in isn't logged, or something was paid by card. Type what you have and it's right again.",
      action: { label: "Type what I have", do: { type: "write", text: "balance " } },
      why: [
        ["Counted from", longDate(cash.since!)],
        ["In hand by the log", pesos(cash.amount)],
      ],
    }
  const day = runsOut(f)
  if (!day || f.basics === null) return null
  const gap = ahead.need - cash.amount
  if (gap < 5000) return null
  const have = Math.max(0, cash.amount)
  // Without a payday the days looked at end somewhere, and that's no date to live towards: then it's said how far it goes.
  const until = untilPay(f)
  const waits = payWaits(f)
  // The first bills it can't pay: one that's bigger than what's in hand, or the ones that are together.
  let owed = 0
  const beyond = ahead.due.findIndex((d) => (owed += d.amount) > have)
  const bill = ahead.due.slice(0, beyond + 1).find((d) => d.amount > have)
  const helps = f.people.find((p) => p.name && p.balance >= gap)
  return {
    id: `cash-short:${ahead.end}`,
    ...(bill ? { bill: bill.bill.key } : {}),
    group: "now",
    figure: gap,
    headline: bill
      ? `${pesos(have)} won't cover ${short(bill.bill.name, 14)}, ${bill.bill.sure ? "" : "likely "}${pesos(bill.amount)}`
      : beyond >= 0
        ? `${pesos(have)} won't cover ${beyond + 1} bills, ${pesos(owed)}`
        : ahead.payday
          ? `${pesos(have)} has to last until ${until}`
          : have < f.basics
            ? `${pesos(have)} won't cover a day of needs`
            : `${pesos(have)} lasts until about ${shortDate(day)}`,
    reason: `${ahead.due.length ? "Bills and needs" : "Needs"} come to about ${pesos(ahead.need)} ${waits ? `and ${waits[0].toLowerCase()}${waits.slice(1)}` : ahead.payday ? `until pay on ${until}` : `over the next ${days(ahead.days)}`}. Hold everything else.`,
    action: helps ? { label: `Ask ${short(helps.name, 12)}`, do: { type: "person", key: helps.key } } : seeDue(f),
    why: [
      ["In hand", pesos(cash.amount)],
      ...billRows(f, until),
      [`Needs for ${days(ahead.days)}`, `${pesos(f.basics * ahead.days)}, about ${pesos(f.basics)} a day`],
      ["Short by", pesos(gap)],
      ["Would run out", longDate(day)],
      ...(helps ? [[`${short(helps.name)} owes you`, pesos(helps.balance)] as Line] : []),
    ],
  }
}

/**
 * What `money` comes to a day until pay does. Today counts as one of the days, unless what's left then is less than needs take:
 * it lasts with today's spending done, so then it's from tomorrow.
 */
export function perDay({ ahead, basics }: Facts, money: number): { each: number; when: string } {
  const each = roundDown(money / (ahead.days + 1))
  return each < (basics ?? 0) && ahead.days ? { each: roundDown(money / ahead.days), when: "a day from tomorrow" } : { each, when: "a day" }
}

/** Needs are covered until pay comes, but not at the pace of your usual days: the one time a figure a day really helps. */
export const cashPace: Rule = (f) => {
  const { ahead, cash } = f
  const rate = f.forecast.rate
  if (!cash.known || !ahead.payday || runsOut(f) || rate <= (f.basics ?? 0)) return null
  const day = runsOut(f, rate)
  const { each, when } = perDay(f, cash.amount - ahead.dueTotal)
  if (!day || each <= 0) return null
  const until = shortDate(ahead.payday)
  return {
    id: `cash-pace:${ahead.payday}`,
    group: "look",
    figure: each,
    headline: `${pesos(each)} ${when} gets you to ${until}`,
    reason: `That's when pay usually comes. At your usual ${pesos(rate)} a day, what's in hand lasts until about ${shortDate(day)}.`,
    action: seeDue(f),
    why: [["In hand", pesos(cash.amount)], ...billRows(f, until), ["Days, today included", String(ahead.days + 1)]],
  }
}

/**
 * Whether what's left of the budget covers the bills still to come. No line without a budget to say it about, or when one of
 * these bills falls in the next month: this month's budget holds nothing for that.
 */
const setAside = ({ plan, month }: Facts, soon: readonly Due[]): Line[] =>
  soon.every((d) => !d.hand)
    ? [["Set aside for it already", "Yes, in its goal"]]
    : !plan || soon.some((d) => monthOf(d.date) !== month)
      ? []
      : plan.left >= plan.due
        ? [["Set aside for it already", "Yes, your daily amount leaves room"]]
        : [["Set aside for it", `No, the budget is ${pesos(plan.due - plan.left)} short of its bills`]]

/** Bills within 3 days, said together. Only one that's late or due today is urgent. */
export const billsDue: Rule = (f) => {
  // One that's late and about to come again is one bill to pay now, not two.
  const soon = dueBetween(f.bills, f.today, shiftDay(f.today, 3)).filter((d, i, all) => all.findIndex((x) => x.bill === d.bill) === i)
  const [first] = soon
  if (!first) return null
  const { bill } = first
  // The whole of it, also what its goal pays.
  const { amount } = bill
  const all = soon.reduce((n, d) => n + d.bill.amount, 0)
  const when = (d: (typeof soon)[number]) => {
    const away = daysBetween(f.today, d.date)
    return away <= 0 ? "today" : away === 1 ? "tomorrow" : `on ${shortDate(d.date)}`
  }
  // With days missing from the log, a missing payment says more about the log than about the bill.
  const unsure = bill.late && f.complete.share < MOST_DAYS
  if (unsure)
    return {
      id: `bill-asked:${bill.key}:${bill.due}`,
      group: "look",
      headline: `Was ${short(bill.name)} paid?`,
      reason: `${bill.last ? "It's usually paid around" : "It was due on"} ${shortDate(bill.due)}, and it isn't logged yet.`,
      action: { label: "Yes, log it", do: { type: "write", text: payLine(bill, f.data.entries, shortDate(bill.due).toLowerCase()) } },
      why: [["Last logged", bill.last ? longDate(bill.last) : "Never"], ["About", pesos(amount)]], // prettier-ignore
    }
  const urgent = bill.late || first.date === f.today
  if (soon.length > 1)
    return {
      id: `bills-due:${f.today}`,
      group: urgent ? "now" : "soon",
      figure: all,
      headline: `${soon.length} bills by ${shortDate(soon.at(-1)!.date)}, ${pesos(all)}`,
      reason: `${list(soon.slice(0, 3).map((d) => `${short(d.bill.name, 16)} ${d.bill.late && d.date === f.today ? "now" : when(d)}`))}${soon.length > 3 ? ", and more" : ""}.`,
      action: { label: "See them", do: { type: "bills" } },
      why: [...soon.map((d): Line => [short(d.bill.name, 24), pesos(d.bill.amount)]), ...setAside(f, soon)],
    }
  return {
    id: `bill-due:${bill.key}:${bill.due}`,
    bill: bill.key,
    group: urgent ? "now" : "soon",
    figure: amount,
    headline: `${short(bill.name)} ${!bill.late ? `is due ${when(first)}` : bill.last ? "is usually paid by now" : `was due on ${shortDate(bill.due)}`}`,
    reason: `About ${pesos(amount)}${bill.whole ? ` of ${pesos(bill.whole)} is yours` : ""}, going by ${bill.source === "planned" ? "what you set" : "past payments"}. It isn't logged yet.`,
    action: { label: "Log it", do: { type: "write", text: payLine(bill, f.data.entries) } },
    why: [["Due", longDate(bill.due)], ...(bill.last ? [["Last paid", longDate(bill.last)] as Line] : []), ...setAside(f, soon)],
    ...(LENDING_APP.test(bill.name) && bill.late ? { fact: "collectors" as const } : CREDIT_CARD.test(bill.name) ? { fact: "cardCap" as const } : {}),
  }
}

/** Your usual month, from whole months only: half a month times two is a guess nobody should be held to. */
const usualSpent = (f: Facts): number | null => f.usual?.spent ?? f.lastMonth?.spent ?? null

/** A budget that fits how you live: your usual month less a tenth, within what a lean month brings in, needs at least. */
export function realistic(f: Facts): number | null {
  const spent = usualSpent(f)
  if (spent === null) return null
  if (!f.usual) return Math.max(50000, up(spent, 500))
  const wish = f.usual.lean > 0 ? Math.min(spent * 0.9, f.usual.lean) : spent * 0.9
  return Math.max(50000, down(Math.max(wish, f.usual.essentials), 500))
}

/** Set when this budget never could have worked: what a month really costs is far past it. */
function betterBudget(f: Facts): number | null {
  const [fits, spent] = [realistic(f), usualSpent(f)]
  return f.plan && fits !== null && spent !== null && fits > f.plan.amount * 1.25 && spent > f.plan.amount * 1.4 ? fits : null
}

const doesntFit = (f: Facts, amount: number, group: Card["group"]): Omit<Card, "kind" | "topic"> => ({
  id: `budget-fit:${f.month}`,
  group,
  figure: amount,
  headline: `Your months cost more than ${pesos(f.plan!.amount)}`,
  reason: `They usually come to about ${pesos(usualSpent(f)!)}. A budget near that can tell you something each day.`,
  action: { label: `Try ${pesos(amount)}`, do: { type: "budget", amount } },
  why: [
    ["Your usual month", f.usual ? `${pesos(f.usual.spent)}, the middle of your last ${f.usual.months}` : `${pesos(usualSpent(f)!)}, in ${monthName(f.lastMonth!.key)}`],
    ["Suggested", f.usual ? "Your usual month less a tenth, needs and bills at least" : `What ${monthName(f.lastMonth!.key)} came to`],
  ],
})

type Cause = { category: string | null; headline: string; reason: string; item?: string }

/**
 * What took the month where it is, truthfully: one big thing first, then the category furthest above its usual. A category
 * that's below its usual is never named, and what's a need is only described, not questioned. `bare`: needs alone don't fit, so
 * there's nothing to start with.
 */
function cause(f: Facts, gap: number, bare = false): Cause | null {
  const { plan } = f
  const big = f.odd.filter((s) => s.date.startsWith(f.month)).sort((a, b) => b.amount - a.amount)[0]
  if (big && plan && big.amount >= gap && big.amount >= plan.available * 0.1)
    return {
      category: big.category,
      item: big.item,
      headline: `${short(big.item, 20)} made this month different`,
      reason: `Without it you'd be at ${pesos(plan.spent - big.amount)} of ${pesos(plan.available)}. It's counted once.`,
    }
  const compared = againstUsual(f).sort((a, b) => b.spent - b.usual - (a.spent - a.usual))
  const above = compared.find((c) => c.category !== "other" && c.spent - c.usual >= 50000)
  // Rent paid on the 30th for the month after isn't what this one costs.
  const next = shiftMonth(f.month, 1)
  const early = above && f.categories.get(above.category).base === "bills" && f.bills.find((b) => b.every === "month" && b.last && monthOf(b.last) === f.month && monthOf(b.due) > next)
  if (early)
    return {
      category: "bills",
      headline: `It has ${monthName(next)}'s ${early.name.length > 16 ? "bill" : early.name.toLowerCase()} in it`,
      reason: `You paid it early, on ${shortDate(early.last!)}. That's ${pesos(early.amount)} less to pay in ${monthName(next)}.`,
    }
  if (above) {
    const choice = isChoice(f, above.category)
    // A need only gets named when it explains most of it. Then a choice that's up is the more useful thing to say.
    const other = choice ? null : compared.find((c) => isChoice(f, c.category) && c.spent - c.usual >= 50000)
    const said = !choice && above.spent - above.usual < gap / 2 && other ? other : above
    const [mostly] = risen(f, said.category)
    return {
      category: said.category,
      headline: `It comes down to ${label(f, said.category)}`,
      reason: stop(`That's ${pesos(said.spent - said.usual)} above your usual by this day of the month${mostly ? `, mostly ${short(mostly.item)}` : ""}`),
    }
  }
  if (compared.length || !f.daysAfter || bare) return null
  // An installment is owed until it ends, so it's never what a month comes down to.
  const owed = installmentPaid(f.data, f.today)
  const by = new Map<string, number>()
  for (const s of f.now.spends) if (isChoice(f, s.category) && !owed(s)) by.set(s.category, (by.get(s.category) ?? 0) + s.amount)
  const [biggest, spent] = [...by].reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0])
  return spent >= 100000 && dayOf(f.today) >= 7
    ? { category: biggest, headline: `Start with ${label(f, biggest)}`, reason: `At ${pesos(spent)}, it's the biggest part of this month you can still change.` }
    : null
}

const see = (f: Facts, c: Cause | null): Card["action"] =>
  !c?.category ? null : c.item ? { label: "Adjust the budget", do: { type: "budget" } } : { label: `See ${label(f, c.category)}`, do: { type: "search", text: "this month", category: c.category } }

export const budgetOver: Rule = (f) => {
  if (!f.plan || f.plan.left >= 0) return null
  const fits = betterBudget(f)
  if (fits) return doesntFit(f, fits, "now")
  const why = cause(f, -f.plan.left)
  return {
    id: `budget-over:${f.month}`,
    group: "now",
    figure: -f.plan.left,
    headline: why?.headline ?? "Needs only until the 1st",
    reason: why?.reason ?? "The budget is used up. Holding everything else keeps the gap from growing.",
    action: see(f, why),
    why: [
      ["Budget", f.plan.carried ? `${pesos(f.plan.amount)} ${f.plan.carried > 0 ? "+" : "-"} ${pesos(Math.abs(f.plan.carried))} carried` : pesos(f.plan.amount)],
      ...row("Kept back for goals", f.plan.kept),
      ["Spent", pesos(f.plan.spent)],
      ...row("Bills still to come", f.forecast.due - f.forecast.likely),
      ...row("Likely bills", f.forecast.likely),
      ...(f.basics ? [["A day of needs costs you", `about ${pesos(f.basics)}`] as Line] : []),
    ],
  }
}

export const budgetHeading: Rule = (f) => {
  if (!f.plan || f.plan.left < 0 || f.forecast.trust === "none") return null
  const { left, due } = f.plan
  const { rate, warm, likely, trust, low, high } = f.forecast
  const over = f.forecast.total - f.plan.available
  if (over <= f.plan.available * 0.03 || over < 20000) return null
  const fits = betterBudget(f)
  if (fits) return doesntFit(f, fits, "now")
  const next = fromTomorrow(f.plan)
  const each = roundDown(next ?? Math.max(0, left - due))
  // Less than needs take isn't an amount to hold to: it would say to skip meals. Before those are known, none is given.
  const bare = each > 0 && next !== null && f.basics !== null && next < f.basics
  const why = cause(f, over, bare)
  // The month's cost of that category if it takes the whole cut. A cut past half isn't a plan.
  const category = why?.category && !why.item && isChoice(f, why.category) ? why.category : null
  const spent = category ? spentOn(f.now, category) : 0
  const pace = (spent / dayOf(f.today)) * f.now.days
  const limit = down(pace - over, 100)
  const doable = category && !f.plan.limits.some((l) => l.category === category) && limit > spent && limit >= pace / 2
  return {
    id: `budget-heading:${f.month}`,
    group: "now",
    figure: over,
    headline: bare
      ? "Needs alone take more than what's left"
      : each > 0 && (next === null || f.basics !== null)
        ? `${pesos(each)} ${next === null ? "today" : "a day from tomorrow"} keeps you in budget`
        : due > left
          ? `${capitalize(billWord(due, likely))} will use up what's left`
          : `${pesos(left - due)} left for ${days(f.plan.daysLeft)}${due ? " after bills" : ""}`,
    reason: why
      ? `${why.headline}. ${why.reason}`
      : bare
        ? `They come to about ${pesos(f.basics!)} a day, and ${pesos(each)} is left for each. Leaving the rest for ${monthName(shiftMonth(f.month, 1))} keeps the gap small.`
        : due > left
          ? `${pesos(due)} of ${billWord(due, likely)} are still to come, and ${pesos(left)} is left.`
          : due
            ? "That's for everything but the bills, which are already set aside."
            : "That's for everything until the month ends.",
    action: doable ? { label: `Limit ${label(f, category)}`, do: { type: "budget", limits: { [category]: limit } } } : see(f, why),
    why: [
      ["Spent so far", pesos(f.forecast.spent)],
      ...row("Bills still to come", due - likely),
      ...row("Likely bills, not confirmed", likely),
      [`Everyday, for ${days(f.daysAfter)}`, `${pesos(rate * f.daysAfter)}, about ${pesos(rate)} a day`],
      ...(warm ? [["December usually runs higher", `${pesos(rate * f.daysAfter * warm)}, ${Math.round(warm * 100)}% more`] as Line] : []),
      ["Likely total", `about ${pesos(f.forecast.total)}`],
      ...(trust === "range" ? [["Anywhere from", `${pesos(up(low, 500))} to ${pesos(up(high, 500))}`] as Line] : []),
      ["Budget", pesos(f.plan.available)],
      ...(bare ? [["Left for each day after today", pesos(each)] as Line, ["A day of needs costs you", `about ${pesos(f.basics!)}`] as Line] : []),
    ],
    ...(warm ? { fact: "december" as const } : {}),
  }
}

/** A limit is the clearest wish there is, so it gets followed up: once it's passed, and when little is left for long. */
export const limitReached: Rule = (f) => {
  if (!f.plan || f.plan.left < 0) return null
  const rows = f.plan.limits.filter((l) => l.category !== null)
  const over = rows.filter((l) => l.left < 0).sort((a, b) => a.left - b.left)[0]
  const { daysLeft } = f.plan
  // Only when the bills and the usual days ahead fit in it as well.
  const holds = f.plan.left >= f.plan.due && f.forecast.total <= f.plan.available
  if (over)
    return {
      id: `limit-over:${over.category}:${f.month}`,
      group: "now",
      figure: -over.left,
      headline: `${short(nameOf(f, over.category!))} is ${pesos(-over.left)} past its limit`,
      reason: `${days(daysLeft)} to go.${holds ? " The budget itself still holds, so you can move some over from another limit." : ""}`,
      action: { label: "Adjust the limits", do: { type: "budget" } },
      why: [["Limit", pesos(over.limit)], ["Spent", pesos(over.spent)], ["Left in the whole budget", pesos(f.plan.left)]], // prettier-ignore
    }
  const near = rows.filter((l) => l.left > 0 && l.left <= l.limit * 0.15 && daysLeft >= 5).sort((a, b) => a.left / a.limit - b.left / b.limit)[0]
  return near
    ? {
        id: `limit-near:${near.category}:${f.month}`,
        group: "look",
        figure: near.left,
        headline: `${pesos(near.left)} left for ${label(f, near.category!)}`,
        reason: `That's the limit you set, with ${days(daysLeft)} to go${near.left / daysLeft >= 2000 ? `: about ${pesos(near.left / daysLeft)} a day` : ""}.`,
        action: { label: `See ${label(f, near.category!)}`, do: { type: "search", text: "this month", category: near.category! } },
        why: [["Limit", pesos(near.limit)], ["Spent", pesos(near.spent)]], // prettier-ignore
      }
    : null
}

/** A bill nobody has told Tally about makes every amount look bigger than it is, and the first weeks can't find any. */
export const firstBills: Rule = (f) =>
  f.window || f.bills.length || f.forecast.likely
    ? null
    : {
        id: "first-bills",
        group: "look",
        headline: "Which bills come every month?",
        reason: "Rent, power, internet. Add them once, and what's left for a day leaves room for them.",
        action: { label: "Add a bill", do: { type: "bills", add: true } },
        why: [["Bills Tally knows of", "None yet"]],
      }

export const noBudget: Rule = (f) => {
  if (f.plan) return null
  const spent = usualSpent(f)
  // Before there's a whole month, the days so far say what one would come to.
  const pace = spent === null && f.pace !== null ? up(f.pace * f.now.days, 500) : null
  const amount = realistic(f) ?? pace
  return {
    id: "no-budget",
    group: "look",
    headline: `Give ${monthName(f.month)} a budget`,
    reason: spent
      ? `You usually spend about ${pesos(spent)} a month. With a budget Tally can say what's safe each day.`
      : pace
        ? `Your days come to about ${pesos(f.pace!)}, so a month is about ${pesos(pace)}. Bills come on top.`
        : "Then Tally can say what's safe to spend each day.",
    action: { label: amount ? `Start with ${pesos(amount)}` : "Set a budget", do: { type: "budget", ...(amount ? { amount } : {}) } },
    why: f.usual
      ? [["Your usual month", `${pesos(f.usual.spent)}, the middle of your last ${f.usual.months}`]]
      : spent
        ? [[monthName(f.lastMonth!.key), pesos(spent)]]
        : [["Spent so far", pesos(f.now.spent)]],
  }
}

export const budgetTooLow: Rule = (f) => {
  const fits = f.plan && f.plan.left >= 0 && f.usual ? betterBudget(f) : null
  return fits ? doesntFit(f, fits, "look") : null
}
