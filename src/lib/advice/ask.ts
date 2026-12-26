// Questions a person would ask someone who knows their money, answered from the notebook with the sums shown. Only the ones
// it can answer today are offered, so an answer is never "not enough data".
import { billsOf, billWord, comingBills, dateAt, dueBetween } from "../bills.ts"
import { aMonth } from "../bills-ahead.ts"
import { between, total, type Spend } from "../book.ts"
import { dayOf, daysBetween, longDate, monthName, shiftDay, shiftMonth, shortDate } from "../dates.ts"
import { completeness, ENOUGH_DAYS, forecastMonth, MOST_DAYS } from "../forecast.ts"
import { formatPesoWhole as pesos, roundDown } from "../format.ts"
import { billRows, budgetDay, days, dueOn, dueRow, keptApart, LENDING_APP, list, nameOf, row, payWaits, rows, short, thenDue, untilPay, up, type Line } from "./card.ts"
import { fullMonths, isStale, topItems, type Facts } from "./facts.ts"
import { surprisesOf, trim } from "./habits.ts"
import { isOff, perDay, runsOut } from "./safety.ts"
import { dayCost, inGoal, LEAST, nextGoal, reachText, restOfToday, spare } from "./saving.ts"

/** `ask` is how the question is put today, when that depends on the answer. */
export type Reply = { headline: string; detail: string; sums: Line[]; ask?: string }
export type Question = { id: string; ask: string; reply: Reply }

const tooBlank = ({ cash, unwritten }: Facts): Reply => ({
  headline: "Too much is blank to tell",
  detail: `${days(unwritten)} in a row have nothing written since ${longDate(cash.since!)}. Type balance and what you have, then ask again.`,
  sums: [["Counted from", longDate(cash.since!)], ["In hand by the log", pesos(cash.amount)]], // prettier-ignore
})

/**
 * Whether what's in hand lasts until pay comes, and what each day can take. Needs a balance you typed. Without a payday it's
 * asked for the days that were looked at, and the bills right after them count as well.
 */
function lasts(f: Facts): Reply | null {
  const { cash, ahead, basics } = f
  if (!cash.known || basics === null) return null
  if (isOff(f)) return { headline: "The count is below zero, so it can't tell", detail: "Type balance and what you have in hand, then ask again.", sums: [["Counted from", longDate(cash.since!)], ["In hand by the log", pesos(cash.amount)]] } // prettier-ignore
  const out = runsOut(f)
  // Days nobody logged only make needs look smaller: a no still holds, and a yes doesn't.
  if (!out && isStale(f)) return tooBlank(f)
  if (!out && f.complete.share < ENOUGH_DAYS) return null
  const { payday, after } = ahead
  const until = untilPay(f)
  // What needs leave by then, and what the bills right after that take of it.
  const [left, later] = [cash.amount - ahead.need, total(after)]
  const missed = !out && left < later
  const free = cash.amount - ahead.dueTotal - (out || missed ? 0 : later)
  const each = roundDown(free / (ahead.days + 1))
  const said = (): [headline: string, detail: string] => {
    if (out) {
      const reach =
        each > 0
          ? `${pesos(each)} a day gets you to ${payday ? (payWaits(f) ? "payday" : `payday, around ${until}`) : until}.`
          : free < 0
            ? "The bills alone need more than that."
            : "It isn't enough for the days until then."
      return ["Not even on needs alone", `It would run out around ${longDate(out)}. ${reach}`]
    }
    if (missed)
      return [
        `Yes until ${until}, but not for ${thenDue(after)}`,
        `Needs of about ${pesos(basics)} a day leave ${pesos(left)} by then, and ${after.length === 1 ? "it takes" : "they take"} ${pesos(later)}.`,
      ]
    // Next to nothing in hand the day before pay isn't a yes, though nothing more is needed until then.
    if (!ahead.days)
      return [each > 0 ? `Yes, with ${pesos(free)} for today` : `${pesos(free)} is left until ${until}`, `${payWaits(f) ?? "Pay usually comes tomorrow"}. A day of needs takes about ${pesos(basics)}.`]
    const daily = perDay(f, free)
    // The smaller of the two is the one to go by.
    const budget = budgetDay(f)
    if (budget !== null && budget < daily.each) {
      const month = monthName(f.month)
      return [
        `Yes, until ${until}`,
        `It could take ${pesos(daily.each)} ${daily.when}, ${budget ? `and ${month}'s budget ${pesos(budget)}` : `but ${month}'s budget has nothing left`}.${later ? ` ${keptApart(after)} too.` : ""}`,
      ]
    }
    return [`Yes, ${pesos(daily.each)} ${daily.when} until ${until}`, `Your needs come to about ${pesos(basics)} a day, bills apart.${later ? ` ${keptApart(after)} too.` : ""}`]
  }
  const [headline, detail] = said()
  return {
    ...(payday ? {} : { ask: `Will it last until ${until}?` }),
    headline,
    detail: payday ? detail : `${detail} Tally can't tell yet when pay comes.`,
    sums: [["In hand", pesos(cash.amount)], ...billRows(f, until), ...rows(after.map(dueRow), 2), ["Days, today included", String(ahead.days + 1)], ["Needs, a day", pesos(basics)]],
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
  const all = [...by].map(([c, amount]) => ({ key: c, name: nameOf(f, c), amount })).sort((a, b) => b.amount - a.amount)
  // "Other" says nothing. What's biggest in it does: the money sent home, a gift.
  const [other] = topItems(spends.filter((s) => s.category === "other"), 1) // prettier-ignore
  const top = all.filter((c) => c.amount > 0).slice(0, 2).map((c) => (c.key === "other" && other ? short(other.item, 24) : c.name).toLowerCase()) // prettier-ignore
  const early = total(spends.filter((s) => daysBetween(pay.last.date, s.date) <= 3))
  const saved = total(between(f.book.savings, pay.last.date, f.today).filter((s) => s.amount > 0))
  return {
    headline: spent < came ? `${pesos(spent)} of ${pesos(came)} so far` : `All ${pesos(came)} of it${spent > came ? `, and ${pesos(spent - came)} more` : ""}`,
    detail: `${pay.sinceDays > 3 ? `${pesos(early)} went in the first 4 days. ` : ""}Most was ${list(top)}.`,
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
  // Nobody told Tally when these end, so it can't say what's left of them, and leaving them out would say there's nothing.
  const open = aMonth(f.bills.filter((b) => LENDING_APP.test(b.name) && !installments.includes(b)))
  const apps = open.length === 1 ? short(open[0].bill.name) : `${open.length} loan apps`
  if (!installments.length && !people.length)
    return !open.length
      ? null
      : {
          headline: `${pesos(total(open))} a month to ${apps}`,
          detail: `Add how many payments are left to ${open.length === 1 ? "it" : "each"}, and Tally counts them down.`,
          sums: rows(open.map((o) => ({ name: short(o.bill.name, 24), amount: o.amount })), 8), // prettier-ignore
        }
  const [left, borrowed] = [total(installments.map((b) => ({ amount: b.amount * b.left! }))), -total(people.map((p) => ({ amount: p.balance })))]
  const last = installments.map((b) => ({ name: b.name, date: dateAt(b.every, b.due, b.left! - 1) })).sort((a, b) => (a.date < b.date ? 1 : -1))[0]
  return {
    headline: `${pesos(left + borrowed)} in all`,
    detail: open.length
      ? `And ${pesos(total(open))} a month to ${apps}, with no end set. Add how many payments are left, and Tally counts them too.`
      : last
        ? `${short(last.name)} ends last, around ${monthName(last.date)} ${last.date.slice(0, 4)}.`
        : "No installments, only what's between you and others.",
    sums: rows(
      [...installments.map((b) => ({ name: `${short(b.name, 20)}, ${b.left} left`, amount: b.amount * b.left! })), ...people.map((p) => ({ name: p.name || "The others", amount: -p.balance }))],
      8
    ),
  }
}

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
      ? `Not monthly: ${list(rare.slice(0, 2).map(dueOn))}.`
      : `The biggest is ${short(biggest.bill.name)}, ${biggest.bill.sure ? "" : "likely "}${pesos(biggest.amount)} on ${shortDate(biggest.date)}.`,
    sums: rows(
      due.map((d) => ({ name: `${shortDate(d.date)} ${short(d.bill.name, 18)}${d.bill.sure ? "" : ", likely"}`, amount: d.amount })),
      8
    ),
  }
}

/** How much of a month is gone before it starts: bills against usual income, or against the budget. */
function spokenFor(f: Facts): Reply | null {
  const monthly = aMonth(comingBills(f.data, f.today)).sort((a, b) => b.amount - a.amount)
  const fixed = Math.round(total(monthly))
  const [of, what] = f.usual && f.usual.income > 0 ? [f.usual.income, "a usual month's income"] : f.plan ? [f.plan.amount, "the budget"] : [0, ""]
  if (!fixed || !of) return null
  return {
    headline: `${pesos(fixed)} a month, ${Math.round((fixed / of) * 100)}% of ${what}`,
    detail: `That leaves about ${pesos(Math.max(0, of - fixed))} for everything else.`,
    sums: rows(
      monthly.map((b) => ({ name: `${short(b.bill.name, 24)}${b.bill.sure ? "" : ", likely"}`, amount: b.amount })),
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
    headline: months >= 2 ? `About ${Math.floor(months * 2) / 2} months` : months * 30 >= 1 ? `About ${days(Math.floor(months * 30))}` : "Not a day",
    detail: "On needs and bills alone, with nothing coming in and savings used too.",
    sums: [["In hand", pesos(Math.max(0, f.cash.amount))], ["Put aside", pesos(Math.max(0, f.pots.total))], ["Needs and bills, a month", pesos(f.usual.essentials)]], // prettier-ignore
  }
}

/** The month as it would be without its biggest one-off. */
function without(f: Facts): Reply | null {
  // The first of a weekly shop isn't one: the same thing came again.
  const again = (s: Spend) => f.book.spends.some((o) => o.item === s.item && o.date > s.date && daysBetween(s.date, o.date) <= 28 && o.amount * 2 >= s.amount)
  // In the first four weeks everything is new, so nothing can be called a one-off yet.
  if (!f.window) return null
  const big = f.odd.filter((s) => s.date.startsWith(f.month) && !again(s)).sort((a, b) => b.amount - a.amount)[0]
  if (!big || big.amount < 100000) return null
  const rest = f.now.spent - big.amount
  return {
    ask: `What if not for ${short(big.item)}?`,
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
        : `${pesos(g.left)} to go.`,
    sums: [...inGoal(g), ["Your pace", `about ${pesos(g.pace)} a month`]], // prettier-ignore
  }
}

/** What could be put aside today without touching what the days until pay need. */
function saveNow(f: Facts): Reply | null {
  const free = spare(f)
  if (free === null && f.cash.known && isStale(f)) return tooBlank(f)
  if (free === null || f.basics === null) return null
  const { payday, dueTotal, after, days: ahead } = f.ahead
  const until = untilPay(f)
  const each = dayCost(f)
  const usual = each > f.basics
  const now = restOfToday(f)
  const need = dueTotal + each * ahead + now + total(after) + f.short
  const taken = `bills and ${usual ? "your usual days" : "needs"} until ${until}${after.length ? ` and ${thenDue(after)}` : ""}${f.short ? ", and what the next pay is short of" : ""}`
  const half = roundDown(free / 2)
  return {
    headline: half >= LEAST ? `About ${pesos(half)} is safe to put aside` : `Not today, it's needed ${payday ? "until pay" : "for the days ahead"}`,
    detail:
      half >= LEAST
        ? `That's half of what's free after ${taken}. The other half is for surprises.`
        : need
          ? `About ${pesos(need)} goes to ${taken}.`
          : `${free > 0 ? `${pesos(free)} is all there is` : "Nothing is left"} until ${until}.`,
    sums: [
      [f.cash.known ? "In hand" : "Left of the last pay", pesos(free + need)],
      ...billRows(f, until),
      ...rows(after.map(dueRow), 2),
      ...row("What's left of today's needs", now),
      ...row(`Kept for after ${until}`, f.short),
      ...row(`${usual ? "Your usual" : "Needs"} for ${days(ahead)}`, each * ahead),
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
  // The range as it was shown. When only one figure was, there's none that held or missed.
  const [low, high] = [up(said.low, 500), up(said.high, 500)]
  const out = pesos(Math.abs(m.spent - said.total))
  if (said.trust === "point" || low === high)
    return { headline: out === pesos(0) ? "Last month it was right" : `Last month it was ${out} out`, detail: `${before} about ${pesos(said.total)}. It came to ${pesos(m.spent)}.`, sums }
  const held = m.spent >= low && m.spent <= high
  const off = Math.round((Math.abs(m.spent - said.total) / Math.max(1, m.spent)) * 100)
  return {
    headline: held ? `Last month it held` : `Last month it missed`,
    detail: `${before} ${pesos(low)} to ${pesos(high)}. It came to ${pesos(m.spent)}, ${off}% from the middle.`,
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
  ["without", "What if not for one thing?", without],
  ["surprises", "What do surprises cost me?", surprise],
  ["record", "How good are these forecasts?", trackRecord],
]

/** The questions this notebook can answer today, with their answers. */
export const questions = (f: Facts): Question[] =>
  ALL.flatMap(([id, ask, answer]) => {
    const reply = answer(f)
    return reply ? [{ id, ask: reply.ask ?? ask, reply }] : []
  })
