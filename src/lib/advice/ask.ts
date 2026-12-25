// Questions a person would ask someone who knows their money, answered from the notebook with the sums shown. Only the ones
// it can answer today are offered, so an answer is never "not enough data".
import { billsOf, billWord, comingBills, dateAt, dueBetween, type Bill } from "../bills.ts"
import { between, total } from "../book.ts"
import { dayOf, daysBetween, longDate, monthName, shiftDay, shiftMonth, shortDate } from "../dates.ts"
import { completeness, ENOUGH_DAYS, forecastMonth, MOST_DAYS } from "../forecast.ts"
import { formatPesoWhole as pesos, roundDown } from "../format.ts"
import type { Cadence } from "../model.ts"
import { billRows, days, isChoice, list, nameOf, row, rows, short, up, type Line } from "./card.ts"
import { fullMonths, isInstallment, topItems, type Facts } from "./facts.ts"
import { isMeal, surprisesOf } from "./habits.ts"
import { runsOut } from "./safety.ts"
import { inGoal, nextGoal, reachText, spare } from "./saving.ts"

export type Reply = { headline: string; detail: string; sums: Line[] }
export type Question = { id: string; ask: string; reply: Reply }

const PER_MONTH: Record<Cadence, number> = { week: 52 / 12, fortnight: 26 / 12, halfmonth: 2, month: 1, quarter: 1 / 3, year: 1 / 12 }

/** Whether what's in hand lasts until pay comes, and what each day can take. Needs a balance you typed. */
function lasts(f: Facts): Reply | null {
  const { cash, ahead, basics } = f
  if (!cash.known || basics === null) return null
  const until = shortDate(ahead.payday ?? shiftDay(ahead.end, 1))
  const pay = ahead.payday ? "payday, around " : ""
  const out = runsOut(f)
  // Days nobody logged only make needs look smaller: a no still holds, and a yes doesn't.
  if (!out && f.complete.share < ENOUGH_DAYS) return null
  const free = cash.amount - ahead.dueTotal
  const each = roundDown(free / (ahead.days + 1))
  return {
    // Next to nothing in hand the day before pay isn't a yes, though nothing more is needed until then.
    headline: out ? `Not at your usual pace` : each > 0 ? `Yes, ${pesos(each)} a day until ${until}` : `${pesos(free)} is left until ${until}`,
    detail: out
      ? `It would run out around ${longDate(out)}. ${each > 0 ? `${pesos(each)} a day gets you to ${pay}${until}.` : free < 0 ? "The bills alone need more than that." : "It isn't enough for the days until then."}`
      : !ahead.days
        ? `Pay usually comes tomorrow. A day of needs takes about ${pesos(basics)}.`
        : `Your needs come to about ${pesos(basics)} a day, bills apart.`,
    sums: [["In hand", pesos(cash.amount)], ...billRows(f, until), ["Days, today included", String(ahead.days + 1)], ["Needs, a day", pesos(basics)]],
  }
}

/** Where the last pay went, from the day it came to the day before the next one. */
function lastPay(f: Facts): Reply | null {
  const { pay } = f
  if (!pay || pay.last.amount < 50000 || pay.sinceDays < 3) return null
  const came = total(between(f.book.incomes, pay.last.date, pay.last.date))
  const spends = between(f.book.spends, pay.last.date, f.today)
  const spent = total(spends)
  if (spent <= 0) return null
  const by = new Map<string, number>()
  for (const s of spends) by.set(s.category, (by.get(s.category) ?? 0) + s.amount)
  const all = [...by].map(([c, amount]) => ({ name: nameOf(f, c), amount })).sort((a, b) => b.amount - a.amount)
  const top = all.filter((c) => c.amount > 0).slice(0, 2)
  const early = total(spends.filter((s) => daysBetween(pay.last.date, s.date) <= 3))
  const saved = total(between(f.book.savings, pay.last.date, f.today).filter((s) => s.amount > 0))
  return {
    headline: `${pesos(spent)} of ${pesos(came)} so far`,
    detail: `${pesos(early)} of it went in the first 4 days. Most was ${list(top.map((c) => c.name.toLowerCase()))}.`,
    sums: [["Came in", `${pesos(came)}, ${shortDate(pay.last.date)}`], ...rows(all, 6), ...row("Put aside", saved)],
  }
}

/** The last whole months, in against out. */
function balance(f: Facts): Reply | null {
  const months = fullMonths(f.book, f.month, 3)
  if (months.length < 2 || months.filter((m) => m.income > 0).length < 2) return null
  const [income, spent, saved] = [total(months.map((m) => ({ amount: m.income }))), total(months.map((m) => ({ amount: m.spent }))), total(months.map((m) => ({ amount: m.saved })))]
  const gap = income - spent
  return {
    headline: gap >= 0 ? `No, ${pesos(gap)} less went out than came in` : `Yes, by ${pesos(-gap)}`,
    detail: `Over the last ${months.length} whole months, by what's logged.${gap > 0 && saved < gap / 2 ? " Not much of the difference was put aside." : ""}`,
    sums: [...months.map((m): Line => [monthName(m.key), `${pesos(m.income)} in, ${pesos(m.spent)} out`]), ["Put aside", pesos(saved)]],
  }
}

/** This month against the same days of the last one, by what moved most. */
function changed(f: Facts): Reply | null {
  const before = shiftMonth(f.month, -1)
  const last = fullMonths(f.book, f.month, 1)[0]
  if (last?.key !== before || dayOf(f.today) < 3 || !f.now.spends.length || f.complete.share < 0.4) return null
  const upTo = between(last.spends, `${before}-01`, `${before}-${String(Math.min(dayOf(f.today), last.days)).padStart(2, "0")}`)
  const now = total(f.now.spends.filter((s) => s.date <= f.today))
  const then = total(upTo)
  const moved = f.categories.all
    .map((c) => ({ name: c.name, by: total(f.now.spends.filter((s) => s.category === c.key && s.date <= f.today)) - total(upTo.filter((s) => s.category === c.key)) }))
    .filter((c) => Math.abs(c.by) >= 10000)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
  const gap = now - then
  const name = monthName(before)
  return {
    headline: Math.abs(gap) < 20000 ? `About the same as ${name}` : `${pesos(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than ${name} by now`,
    detail: moved.length ? `${moved[0].name} moved most: ${pesos(Math.abs(moved[0].by))} ${moved[0].by > 0 ? "more" : "less"}.` : "No category moved by much.",
    sums: moved.slice(0, 6).map((c): Line => [c.name, `${c.by > 0 ? "+" : "-"}${pesos(Math.abs(c.by))}`]),
  }
}

/** Everything still to be paid to someone: installments with an end, and people. */
function owing(f: Facts): Reply | null {
  const installments = f.bills.filter((b) => b.left && b.times && b.times > 1)
  const people = f.people.filter((p) => p.balance < 0)
  if (!installments.length && !people.length) return null
  const [left, borrowed] = [total(installments.map((b) => ({ amount: b.amount * b.left! }))), -total(people.map((p) => ({ amount: p.balance })))]
  const last = installments.map((b) => ({ name: b.name, date: dateAt(b.every, b.due, b.left! - 1) })).sort((a, b) => (a.date < b.date ? 1 : -1))[0]
  return {
    headline: `${pesos(left + borrowed)} in all`,
    detail: last ? `${short(last.name)} ends last, around ${monthName(last.date)} ${last.date.slice(0, 4)}.` : "No installments, only what's between you and others.",
    sums: rows(
      [...installments.map((b) => ({ name: `${short(b.name, 20)}, ${b.left} left`, amount: b.amount * b.left! })), ...people.map((p) => ({ name: p.name || "The others", amount: -p.balance }))],
      8
    ),
  }
}

/** After the name of a bill that Tally isn't sure of. */
const likely = ({ sure }: Bill) => (sure ? "" : ", likely")

/** What's coming in the next three months besides the usual monthly bills. */
function comingUp(f: Facts): Reply | null {
  // The whole of each, whoever or whatever pays it.
  const due = dueBetween(comingBills(f.data, f.today), f.today, shiftDay(f.today, 90)).map(({ bill, date }) => ({ bill, date, amount: bill.amount }))
  if (!due.length) return null
  const rare = due.filter((d) => d.bill.every === "quarter" || d.bill.every === "year" || d.bill.times === 1)
  const biggest = due.reduce((a, b) => (b.amount > a.amount ? b : a))
  const all = total(due)
  return {
    headline: `${pesos(all)} of ${billWord(all, total(due.filter((d) => !d.bill.sure)))} in 90 days`,
    detail: rare.length
      ? `Not monthly: ${list(rare.slice(0, 2).map((d) => `${short(d.bill.name, 16)} on ${shortDate(d.date)}${likely(d.bill)}`))}.`
      : `The biggest is ${short(biggest.bill.name)}, ${biggest.bill.sure ? "" : "likely "}${pesos(biggest.amount)} on ${shortDate(biggest.date)}.`,
    sums: rows(
      due.map((d) => ({ name: `${shortDate(d.date)} ${short(d.bill.name, 18)}${likely(d.bill)}`, amount: d.amount })),
      8
    ),
  }
}

/** How much of a month is gone before it starts: bills against usual income, or against the budget. */
function spokenFor(f: Facts): Reply | null {
  const monthly = comingBills(f.data, f.today)
    .filter((b) => b.left !== 0 && b.times !== 1)
    .map((bill) => ({ bill, amount: bill.amount * PER_MONTH[bill.every] }))
    .sort((a, b) => b.amount - a.amount)
  const fixed = Math.round(total(monthly))
  const [of, what] = f.usual && f.usual.income > 0 ? [f.usual.income, "a usual month's income"] : f.plan ? [f.plan.amount, "the budget"] : [0, ""]
  if (!fixed || !of) return null
  return {
    headline: `${pesos(fixed)} a month, ${Math.round((fixed / of) * 100)}% of ${what}`,
    detail: `That leaves about ${pesos(Math.max(0, of - fixed))} for everything else.`,
    sums: rows(
      monthly.map((b) => ({ name: `${short(b.bill.name, 24)}${likely(b.bill)}`, amount: b.amount })),
      8
    ),
  }
}

/** How long the money lasts with nothing coming in, on needs and bills alone. */
function runway(f: Facts): Reply | null {
  if (!f.cash.known || !f.usual || f.usual.essentials <= 0) return null
  const have = Math.max(0, f.cash.amount) + Math.max(0, f.pots.total)
  const months = have / f.usual.essentials
  return {
    headline: months >= 2 ? `About ${Math.floor(months * 2) / 2} months` : `About ${days(Math.floor(months * 30))}`,
    detail: "On needs and bills alone, with nothing coming in and savings used too.",
    sums: [["In hand", pesos(Math.max(0, f.cash.amount))], ["Put aside", pesos(Math.max(0, f.pots.total))], ["Needs and bills, a month", pesos(f.usual.essentials)]], // prettier-ignore
  }
}

/** Where the most would come from: choices only, a quarter less of each, never a category going to nothing. */
function trim(f: Facts): Reply | null {
  const from = shiftDay(f.today, -27)
  if (!f.book.first || f.book.first > from) return null
  const owed = isInstallment(f)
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

/** The month as it would be without its biggest one-off. */
function without(f: Facts): Reply | null {
  const big = f.odd.filter((s) => s.date.startsWith(f.month)).sort((a, b) => b.amount - a.amount)[0]
  if (!big || big.amount < 100000) return null
  const rest = f.now.spent - big.amount
  return {
    headline: `${pesos(rest)} without ${short(big.item)}`,
    detail: f.plan
      ? `${rest <= f.plan.available ? "That's inside" : "That's still past"} the ${pesos(f.plan.available)} budget. It's counted once and doesn't raise your daily pace.`
      : "It's counted once and doesn't raise your daily pace.",
    sums: [
      ["Spent this month", pesos(f.now.spent)],
      [`${short(big.item, 20)}, ${shortDate(big.date)}`, `-${pesos(big.amount)}`],
    ],
  }
}

/** When the next goal is likely to be there, and what more a month would change. */
function goalWhen(f: Facts): Reply | null {
  const g = nextGoal(f)
  if (!g || !g.pace || !g.left) return null
  const more = up(g.pace * 0.25, 50)
  const sooner = Math.round(g.left / g.pace - g.left / (g.pace + more))
  return {
    headline: g.reach ? `${short(g.goal.name)}: ${reachText(g.reach)}` : `${short(g.goal.name)}: too early to say`,
    detail: g.need
      ? `This month it asks for ${pesos(g.need)}, and ${pesos(g.put)} is in.`
      : sooner >= 1
        ? `${pesos(more)} more a month gets it about ${sooner === 1 ? "a month" : `${sooner} months`} sooner.`
        : "It's nearly there.",
    sums: [...inGoal(g), ["Your pace", `about ${pesos(g.pace)} a month`]], // prettier-ignore
  }
}

/** What could be put aside today without touching what the days until pay need. */
function saveNow(f: Facts): Reply | null {
  const free = spare(f)
  if (free === null || f.basics === null) return null
  const until = shortDate(f.ahead.payday ?? shiftDay(f.ahead.end, 1))
  const half = roundDown(free / 2)
  return {
    headline: half >= 10000 ? `About ${pesos(half)} is safe to put aside` : "Not today, it's needed until pay",
    detail:
      half >= 10000
        ? `That's half of what's free after bills and needs until ${until}. The other half is for surprises.`
        : f.ahead.need
          ? `Bills and needs until ${until} come to about ${pesos(f.ahead.need)}.`
          : `${pesos(free)} is all there is until ${until}.`,
    sums: [
      [f.cash.known ? "In hand" : "Left of the last pay", pesos(free + f.ahead.need)],
      ...billRows(f, until),
      [`Needs for ${days(f.ahead.days)}`, pesos(f.basics * f.ahead.days)],
      ["Free", pesos(free)],
    ],
  }
}

/** What the forecast said in the middle of last month, against what the month came to. Right or wrong, it's shown. */
function trackRecord(f: Facts): Reply | null {
  const month = shiftMonth(f.month, -1)
  const m = f.book.months.get(month)
  const then = `${month}-15`
  // A month that wasn't written down to its end can't say how good the forecast was.
  if (!m || !f.book.first || f.book.first > `${month}-01` || completeness(f.data, `${month}-${m.days}`).share < MOST_DAYS) return null
  const data = { ...f.data, entries: f.data.entries.filter((e) => e.date <= then) }
  const said = forecastMonth(data, then, billsOf(data, then))
  if (said.trust === "none") return null
  const sums: Line[] = [["Likely total then", pesos(said.total)], ["It came to", pesos(m.spent)]] // prettier-ignore
  const before = `On 15 ${monthName(month)} Tally would have said`
  // Only one figure was shown, so there's no range that held or missed.
  const out = pesos(Math.abs(m.spent - said.total))
  if (said.trust === "point")
    return { headline: out === pesos(0) ? "Last month it was right" : `Last month it was ${out} out`, detail: `${before} about ${pesos(said.total)}. It came to ${pesos(m.spent)}.`, sums }
  const held = m.spent >= said.low && m.spent <= said.high
  const off = Math.round((Math.abs(m.spent - said.total) / Math.max(1, m.spent)) * 100)
  return {
    headline: held ? `Last month it held` : `Last month it missed`,
    detail: `${before} ${pesos(up(said.low, 500))} to ${pesos(up(said.high, 500))}. It came to ${pesos(m.spent)}, ${off}% from the middle.`,
    sums,
  }
}

function surprise(f: Facts): Reply | null {
  const found = surprisesOf(f)
  if (!found) return null
  return {
    headline: `About ${pesos(found.usual)} a month`,
    detail: "Big buys that aren't part of your usual weeks. The forecast doesn't count on them, so leave some room.",
    sums: found.months.map((m): Line => [monthName(m.key), pesos(m.sum)]),
  }
}

const ALL: [id: string, ask: string, answer: (f: Facts) => Reply | null][] = [
  ["lasts", "Will it last until payday?", lasts],
  ["changed", "What changed from last month?", changed],
  ["trim", "Where could I spend less?", trim],
  ["save", "How much can I put aside?", saveNow],
  ["last-pay", "Where did my last pay go?", lastPay],
  ["coming", "What's coming up?", comingUp],
  ["balance", "Am I spending more than I earn?", balance],
  ["goal", "When will I reach my goal?", goalWhen],
  ["owing", "What do I still owe?", owing],
  ["fixed", "How much is already spoken for?", spokenFor],
  ["runway", "How long could I go without pay?", runway],
  ["without", "What if not for the big one?", without],
  ["surprises", "What do surprises cost me?", surprise],
  ["record", "How good are these forecasts?", trackRecord],
]

/** The questions this notebook can answer today, with their answers. */
export const questions = (f: Facts): Question[] =>
  ALL.flatMap(([id, ask, answer]) => {
    const reply = answer(f)
    return reply ? [{ id, ask, reply }] : []
  })
