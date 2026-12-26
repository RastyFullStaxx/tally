// Worth knowing, nothing urgent: what's changed, what comes back, who owes whom. All of it against your own past, never
// against other people's, and never about a meal.
import { installmentPaid } from "../bills.ts"
import { aMonth } from "../bills-ahead.ts"
import { between, total, type Spend } from "../book.ts"
import { dayOf, daysBetween, monthName, shiftDay, shiftMonth, shortDate } from "../dates.ts"
import { MOST_DAYS } from "../forecast.ts"
import { formatPeso, formatPesoWhole as pesos } from "../format.ts"
import { goalNamed, restOf } from "../goals.ts"
import { PER_YEAR } from "../model.ts"
import { median } from "../needs.ts"
import type { Person } from "../people.ts"
import { oldLoans } from "../tidy.ts"
import type { Line, Rule } from "./card.ts"
import { days, down, isChoice, label, LENDING_APP, line, list, nameOf, short, stop, SUBSCRIPTION } from "./card.ts"
import type { Reply } from "./ask.ts"
import { againstUsual, fullMonths, isStale, risen, topItems, type Facts } from "./facts.ts"
import { shortfall } from "./saving.ts"

/** Meals are needs, wherever they're eaten, so "have them half as often" isn't advice. */
const MEALS = new Set(
  "lunch dinner breakfast rice food ulam baon water almusal tanghalian hapunan canteen cafeteria carinderia karinderya turo jollijeep silog tapsilog longsilog meal meals merienda groceries".split(" ")
)
export const isMeal = (item: string) => item.split(" ").some((w) => MEALS.has(w))

export const lentBefore: Rule = (f) => {
  const loans = oldLoans(f.data.entries)
  if (!loans.length) return null
  return {
    id: `lent-before:${loans.length}`,
    group: "look",
    headline: loans.length === 1 ? "One old line looks like a loan" : `${loans.length} old lines look like loans`,
    reason: `${pesos(total(loans))} you lent counts as spending. Mark ${loans.length === 1 ? "it" : "them"} and Tally keeps track of who owes you.`,
    action: { label: loans.length === 1 ? "Mark it" : "Mark them", do: { type: "loans" } },
    why: loans.slice(0, 6).map((e) => [`${shortDate(e.date)} ${short(e.note, 24)}`, formatPeso(e.amount)]),
  }
}

/** The latest lines with someone, and one row for the ones before them, so they add up to what's owed. `sign` -1 is what you owe. */
function linesWith({ lines, balance }: Person, sign: 1 | -1): Line[] {
  const said = (amount: number) => `${amount * sign > 0 ? "+" : "-"}${formatPeso(Math.abs(amount))}`
  const shown = lines.length > 5 ? lines.slice(0, 4) : lines
  const before = balance - total(shown)
  return [...shown.map(({ entry, amount }): Line => [`${shortDate(entry.date)} ${short(entry.note || "No note")}`, said(amount)]), ...(before ? [["Before that", said(before)] as Line] : [])]
}

/** Since when what's owed now is open. What was paid back settled the oldest lines first. */
function openSince({ lines, balance }: Person): string {
  let left = Math.abs(balance)
  return shortDate(lines.find(({ amount }) => amount * balance > 0 && (left -= Math.abs(amount)) <= 0)!.entry.date)
}

export const owedToYou: Rule = (f) => {
  const person = f.people.find((p) => p.name && p.balance >= 20000 && daysBetween(p.lines[0].entry.date, f.today) >= 14)
  if (!person) return null
  return {
    id: `owed:${person.key}:${f.month}`,
    group: "look",
    figure: person.balance,
    headline: `${short(person.name)} still owes you ${pesos(person.balance)}`,
    reason: `Open since ${openSince(person)}. A friendly nudge now is easier than one later.`,
    action: { label: "See the list", do: { type: "person", key: person.key } },
    why: linesWith(person, 1),
  }
}

/** What you owe someone, as a plain fact with an easy first step. Never on a day the money is needed for bills. */
export const youOwe: Rule = (f) => {
  const person = f.people.find((p) => p.name && p.balance <= -20000 && daysBetween(p.lines[0].entry.date, f.today) >= 14)
  if (!person) return null
  const owed = -person.balance
  const part = Math.min(owed, Math.max(20000, down(owed / 10, 100)))
  return {
    id: `you-owe:${person.key}:${f.month}`,
    group: "look",
    figure: owed,
    headline: `You owe ${short(person.name)} ${pesos(owed)}`,
    reason: `Open since ${openSince(person)}. Paying back a part now and then counts too.`,
    action: { label: "Log a payment", do: { type: "write", text: line(`paid back ${person.name.toLowerCase()}`, part) } },
    why: linesWith(person, -1),
  }
}

export const overIncome: Rule = (f) => {
  const gone = shortfall(f)
  if (!gone) return null
  const since = `${shiftMonth(f.month, -3)}-01`
  const big = f.odd.filter((s) => s.date >= since && s.date < `${f.month}-01`).sort((a, b) => b.amount - a.amount)[0]
  // One big thing explains it: that's worth knowing, and there's nothing to cut back on.
  const once = big && big.amount >= gone.gap
  const cut = !once && trim(f)
  return {
    id: `over-income:${f.month}`,
    group: "look",
    figure: gone.gap,
    headline: `${pesos(gone.gap)} more went out than came in`,
    reason: once
      ? `Over the last 3 whole months. ${short(big.item)} was most of it, and without that more came in than went out.`
      : `Over the last 3 whole months, by what's logged. ${cut ? "Seeing where it could give is a good first step." : "Tally sees little to cut, so what comes in is the part to look at."}`,
    action: cut ? { label: "What could give?", do: { type: "ask", id: "trim" } } : null,
    why: [["Came in", pesos(gone.income)], ["Went out", pesos(gone.spent)], ...(once ? [[short(big.item, 24), pesos(big.amount)] as Line] : [])],
  }
}

/** Where the most would come from: choices only, a quarter less of each, never a category going to nothing. */
export function trim(f: Facts): Reply | null {
  const from = shiftDay(f.today, -27)
  if (!f.book.first || f.book.first > from) return null
  const owed = installmentPaid(f.data, f.today)
  const spends = between(f.book.spends, from, f.today).filter((s) => isChoice(f, s.category) && s.amount > 0 && !f.odd.includes(s) && !isMeal(s.item) && !owed(s))
  const by = new Map<string, number>()
  for (const s of spends) by.set(s.category, (by.get(s.category) ?? 0) + s.amount)
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3)
  if (!top.length || top[0][1] < 40000) return null
  const quarter = top.reduce((n, [, sum]) => n + sum / 4, 0)
  const [item] = topItems(spends.filter((s) => s.category === top[0][0]), 1) // prettier-ignore
  return {
    headline: `A quarter less of ${top.length === 1 ? "one thing" : `${top.length} things`} keeps ${pesos(quarter)} a month`,
    detail: `${nameOf(f, top[0][0])} would give the most${item && item.count > 1 ? `: ${short(item.item)} alone was ${pesos(item.total)} in 4 weeks` : ""}.`,
    sums: top.map(([c, sum]): Line => [nameOf(f, c), `${pesos(sum)}, a quarter is ${pesos(sum / 4)}`]),
  }
}

export const priceRise: Rule = (f) => {
  const bill = f.bills.find((b) => b.change && b.change.to > b.change.from && b.last && daysBetween(b.last, f.today) <= 35)
  if (!bill?.change) return null
  const more = bill.change.to - bill.change.from
  return {
    id: `price-rise:${bill.key}:${bill.change.to}`,
    group: "look",
    figure: bill.change.to,
    headline: `${short(bill.name)} costs ${pesos(more)} more now`,
    reason: `${formatPeso(bill.change.to)}, where it was ${formatPeso(bill.change.from)}. ${SUBSCRIPTION.test(bill.name) ? "Check if the plan still suits you." : "The next one is counted at the new price."}`,
    action: { label: "See the payments", do: { type: "search", text: bill.key } },
    why: [["Over a year", `${pesos(more * PER_YEAR[bill.every])} more`]],
  }
}

/** What several lending apps take together. Each is small by itself, so nobody adds them up until a new one doesn't fit. */
export const loanApps: Rule = (f) => {
  const apps = aMonth(f.bills.filter((b) => LENDING_APP.test(b.name))).sort((a, b) => b.amount - a.amount)
  const all = total(apps)
  const share = f.usual && f.usual.income > 0 ? all / f.usual.income : 0
  if (!apps.length || (apps.length < 2 && share < 0.15) || all < 50000) return null
  const names = apps.map((a) => short(a.bill.name, 14))
  return {
    id: `loan-apps:${f.month}`,
    group: "look",
    figure: all,
    headline: `${pesos(all)} a month goes to loan apps`,
    reason: `${share >= 0.05 ? `That's ${Math.round(share * 100)}% of what comes in. ` : ""}Each one that ends frees its part, so a new one is worth holding off.`,
    action: { label: "What do I still owe?", do: { type: "ask", id: "owing" } },
    why: apps.map((a, i): Line => [names[i], `${pesos(a.amount)} a month`]),
    fact: "smallLoan",
  }
}

/** One subscription, asked about just before it renews: most are kept because nobody asks. */
export const renews: Rule = (f) => {
  const soon = f.bills
    .filter((b) => SUBSCRIPTION.test(b.name) && (b.every === "month" || b.every === "year") && !b.late && b.left !== 0)
    .filter((b) => daysBetween(f.today, b.due) >= 1 && daysBetween(f.today, b.due) <= 4)
    .sort((a, b) => b.amount * PER_YEAR[b.every] - a.amount * PER_YEAR[a.every])
  // Each one gets its month to be asked about, twice a year, so they don't all come at once every time.
  const bill = soon.find((b) => (Number(b.due.slice(5, 7)) + b.key.length) % 6 === 0)
  if (!bill) return null
  return {
    id: `renews:${bill.key}:${bill.due.slice(0, 7)}`,
    group: "look",
    figure: bill.amount,
    headline: `${short(bill.name)} renews on ${shortDate(bill.due)}`,
    reason: `${pesos(bill.amount * PER_YEAR[bill.every])} a year. Still using it?`,
    action: { label: "I stopped it", do: { type: "stop", key: bill.key } },
    why: f.bills.filter((b) => SUBSCRIPTION.test(b.name)).map((b) => [short(b.name, 24), `${formatPeso(b.amount)} a ${b.every === "year" ? "year" : "month"}`]), // prettier-ignore
  }
}

export const aboveUsual: Rule = (f) => {
  if (f.complete.share < 0.5) return null
  const c = againstUsual(f)
    .filter((x) => isChoice(f, x.category) && x.spent - x.usual >= 50000 && x.spent >= x.usual * 1.25)
    .sort((a, b) => b.spent - b.usual - (a.spent - a.usual))[0]
  if (!c) return null
  const mostly = risen(f, c.category, 2)
  return {
    id: `above-usual:${c.category}:${f.month}`,
    group: "look",
    figure: c.spent - c.usual,
    headline: `${short(nameOf(f, c.category))} is ${pesos(c.spent - c.usual)} above your usual`,
    reason: `Mostly ${list(mostly.map((i) => short(i.item)))}, next to the same days of your last months.`,
    action: { label: `See ${label(f, c.category)}`, do: { type: "search", text: "this month", category: c.category } },
    why: [
      [`This month to ${shortDate(f.today)}`, pesos(c.spent)],
      ["Usually by now", c.usual ? pesos(c.usual) : "Nothing"],
      ...mostly.map((i): Line => [short(i.item, 24), `${i.count > 1 ? `${i.count} times, ` : ""}${pesos(i.total)}`]),
    ],
  }
}

/** A day well above your usual one, the morning after: a nudge that works for choices, so needs and one-offs stay out. */
export const bigDay: Rule = (f) => {
  if (f.complete.share < 0.6 || !f.book.first || f.book.first > shiftDay(f.today, -28)) return null
  const counts = (s: Spend) => s.base !== "bills" && s.base !== "groceries" && s.base !== "health"
  const byDay = new Map<string, Spend[]>()
  for (const s of between(f.book.spends, shiftDay(f.today, -35), shiftDay(f.today, -1))) if (counts(s)) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s])
  const yesterday = shiftDay(f.today, -1)
  const usual = median([...byDay].filter(([date]) => date !== yesterday).map(([, list]) => total(list)))
  const isBig = (date: string) => {
    const spent = total(byDay.get(date) ?? [])
    // More than five usual days is a one-off: a trip, a phone. It's counted once and an easy day doesn't change it.
    return usual > 0 && spent >= usual * 2 && spent - usual >= 50000 && spent <= usual * 6
  }
  if (!isBig(yesterday)) return null
  // Said once a week at most, or it's only noise.
  for (let k = 2; k <= 7; k++) if (isBig(shiftDay(f.today, -k))) return null
  const then = byDay.get(yesterday)!
  if (total(then.filter((s) => isChoice(f, s.category))) < total(then) * 0.6) return null
  return {
    id: `big-day:${yesterday}`,
    group: "look",
    headline: `Yesterday came to ${pesos(total(then))}`,
    reason: `Mostly ${list(topItems(then, 2).map((i) => short(i.item)))}. A usual day is about ${pesos(usual)}.`,
    action: { label: "See yesterday", do: { type: "search", text: "yesterday" } },
    why: [["Usual day", `${pesos(usual)}, the middle of the last weeks, without bills, groceries and health`]],
  }
}

/** Six gifts in December aren't six a month, all year. */
const isGift = (item: string) => /\b(?:gifts?|regalo|pamasko|aguinaldo)\b/.test(item)

export const habit: Rule = (f) => {
  const from = shiftDay(f.today, -27)
  if (!f.book.first || f.book.first > from) return null
  const top = topItems(
    between(f.book.spends, from, f.today).filter((s) => isChoice(f, s.category) && !isMeal(s.item) && !isGift(s.item) && s.amount > 0),
    20
  ).find((i) => i.count >= 6 && i.total >= 60000)
  if (!top) return null
  return {
    id: `habit:${top.item}:${f.month}`,
    group: "look",
    figure: top.total,
    headline: `${short(top.item)}: ${top.count} times in 4 weeks`,
    reason: `About ${pesos(top.total / top.count)} each. Skipping one in four keeps ${pesos((top.total / 4) * 13)} a year.`,
    action: { label: "See them", do: { type: "search", text: top.item } },
    why: [["In all", pesos(top.total)], ["Counted", `${shortDate(from)} to ${shortDate(f.today)}`]], // prettier-ignore
  }
}

/** What unusual buys come to in a month, when they come nearly every month. Null until that can be seen. */
export function surprisesOf(f: Facts): { usual: number; months: { key: string; sum: number }[] } | null {
  const months = fullMonths(f.book, f.month, 4).map(({ key }) => ({ key, sum: total(f.odd.filter((s) => s.date.startsWith(key))) }))
  return months.length >= 3 && months.filter((m) => m.sum >= 50000).length >= 3 ? { usual: median(months.map((m) => m.sum)), months } : null
}

/** Each unusual buy looks like the last one ever. Added up, they're a cost like any other. */
export const surprises: Rule = (f) => {
  const found = dayOf(f.today) <= 7 && f.complete.share >= 0.6 ? surprisesOf(f) : null
  if (!found || found.usual < 50000) return null
  const recent = [...new Set(f.odd.filter((s) => s.date >= `${shiftMonth(f.month, -4)}-01`).map((s) => s.item))].slice(-3)
  const monthly = down(found.usual, 100)
  // Kept apart for that, in a goal of its own: without one it would fill the goal that takes the rest.
  const own = f.pots.goals.find((g) => g.goal.id === goalNamed("surprises", f.data.goals ?? []))
  if (own && own.put >= monthly) return null
  const apart = !own && !!restOf(f.data.goals ?? [])
  return {
    // Once in three months is enough for something that doesn't change.
    id: `surprises:${f.month.slice(0, 4)}:${Math.ceil(Number(f.month.slice(5)) / 3)}`,
    group: "look",
    figure: monthly,
    saves: true,
    headline: `Unusual buys run about ${pesos(monthly)} a month`,
    reason: `Lately ${stop(list(recent.map((i) => short(i, 16))))} Something like it comes up nearly every month.`,
    action: apart
      ? { label: "Make it a goal", do: { type: "goals", goal: { name: "Surprises", amount: 0, each: monthly } } }
      : { label: `Save ${pesos(monthly)}`, do: { type: "write", text: line("save", monthly, "surprises") } },
    why: found.months.map((m): Line => [monthName(m.key), pesos(m.sum)]),
  }
}

/** What the first seven days came to: the first thing the notebook knows that its owner may not. */
export const firstWeek: Rule = (f) => {
  const { first } = f.book
  const since = first ? daysBetween(first, f.today) : 0
  if (!first || since < 7 || since > 9 || f.complete.share < 0.7) return null
  const week = between(f.book.spends, first, shiftDay(first, 6))
  const all = total(week)
  const by = new Map<string, number>()
  for (const s of week) by.set(s.category, (by.get(s.category) ?? 0) + s.amount)
  const top = [...by].sort((a, b) => b[1] - a[1])
  if (all < 50000 || top.length < 2) return null
  return {
    id: `first-week:${first}`,
    group: "look",
    figure: all,
    headline: `Your first week came to ${pesos(all)}`,
    reason: `${short(nameOf(f, top[0][0]))} took the most, ${pesos(top[0][1])}, then ${label(f, top[1][0])}.`,
    action: { label: "See the days", do: { type: "calendar" } },
    why: [...top.slice(0, 4).map(([c, sum]): Line => [nameOf(f, c), pesos(sum)]), ...(f.pace ? [["A day, bills apart", `about ${pesos(f.pace)}`] as Line] : [])],
  }
}

export const gaps: Rule = (f) => {
  const missing = f.complete.days - f.complete.logged
  if (f.complete.days < 14 || (f.complete.share >= 0.6 && !isStale(f))) return null
  return {
    id: `gaps:${f.month}`,
    group: "look",
    figure: missing,
    headline: `${days(missing)} have no entries`,
    reason: "A free day and a forgotten one look the same, so Tally can't say you're under budget. Fill in what you remember.",
    action: { label: "Open the calendar", do: { type: "calendar" } },
    why: [["Days with something logged", `${f.complete.logged} of the last ${f.complete.days}`]],
  }
}

/** Last month's limits, in the first week of the next one: kept, or passed but still less than before there was one. */
export const limitsKept: Rule = (f) => {
  if (dayOf(f.today) > 7) return null
  const before = shiftMonth(f.month, -1)
  const month = f.book.months.get(before)
  const limits = f.lastLimits
  if (!month || !limits.length || f.complete.share < MOST_DAYS) return null
  const kept = limits.filter((l) => l.spent > 0 && l.left >= 0)
  const names = list(kept.map((l) => nameOf(f, l.category!)))
  if (kept.length)
    return {
      id: `limits-kept:${before}`,
      group: "good",
      headline: kept.length > 1 && names.length > 24 ? `${kept.length} limits kept in ${monthName(before)}` : `${short(names, 24)} stayed inside`,
      reason: `${kept.length === 1 ? "The limit" : "The limits"} you set for ${monthName(before)} held.`,
      action: null,
      why: kept.map((l): Line => [nameOf(f, l.category!), `${pesos(l.spent)} of ${pesos(l.limit)}`]),
    }
  const better = limits.find((l) => l.old !== null && l.old - l.spent >= 50000)
  return better
    ? {
        id: `limits-better:${better.category}:${before}`,
        group: "good",
        headline: `${short(nameOf(f, better.category!))}: ${pesos(better.old! - better.spent)} below before`,
        reason: `Past its limit of ${pesos(better.limit)}, and still less than before you set one.`,
        action: { label: "Adjust the limit", do: { type: "budget" } },
        why: [["Before the limit", `${pesos(better.old!)} a month`], [monthName(before), pesos(better.spent)]], // prettier-ignore
      }
    : null
}

export const calmer: Rule = (f) => {
  if (f.complete.share < MOST_DAYS || dayOf(f.today) < 10) return null
  const c = againstUsual(f)
    .filter((x) => isChoice(f, x.category) && x.usual - x.spent >= 50000 && x.spent <= x.usual * 0.7)
    .sort((a, b) => b.usual - b.spent - (a.usual - a.spent))[0]
  return c
    ? {
        id: `calmer:${c.category}:${f.month}`,
        group: "good",
        headline: `${short(nameOf(f, c.category))} is ${pesos(c.usual - c.spent)} below your usual`,
        reason: "By this day of the month, and most days were logged, so it's real.",
        action: null,
        why: [["Usually by now", pesos(c.usual)], ["This month", pesos(c.spent)]], // prettier-ignore
      }
    : null
}
