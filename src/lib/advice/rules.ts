// The advisor. Rules run in a fixed order of importance: don't run out of money, pay the bills, keep the budget, then
// put money aside, then habits. Each card is one headline with one figure, one reason and one thing to do in the app; how
// it was worked out sits behind "Why?". A rule stays quiet unless the notebook holds what it needs. No service is asked
// and nothing leaves the phone.
import { between, spentOn, total } from "../book.ts"
import { fromTomorrow } from "../budget.ts"
import { dayOf, daysBetween, longDate, monthName, shiftDay, shiftMonth, shortDate } from "../dates.ts"
import { capitalize, formatPeso, formatPesoWhole as pesos, roundDown } from "../format.ts"
import { CADENCES, type BudgetRow, type TipVote } from "../model.ts"
import { oldLoans } from "../tidy.ts"
import { againstUsual, median, topItems, type Facts } from "./facts.ts"

export type Action =
  | { type: "budget"; amount?: number; limits?: BudgetRow["limits"] } // the budget sheet, filled in
  | { type: "bills" }
  | { type: "goal" }
  | { type: "calendar" }
  | { type: "person"; key: string }
  | { type: "search"; text: string; category?: string }
  | { type: "write"; text: string } // puts a line in the entry field, ready to save
  | { type: "loans" } // marks old lines as money lent

export type Card = {
  id: string // the same card on another day keeps its id, so an answer on it lasts
  kind: string
  group: "now" | "look" | "good"
  headline: string
  reason: string
  action: { label: string; do: Action } | null
  why: [label: string, value: string][]
}

/** The most a card may hold. Longer isn't clearer. Held by tests over many notebooks. */
export const LIMITS = { headline: 48, reason: 120, label: 24 }

const nameOf = (f: Facts, category: string) => f.categories.get(category).name
/** A category inside a sentence: the built-in ones in small letters, yours as you wrote them. */
const label = (f: Facts, category: string) => {
  const { own, name } = f.categories.get(category)
  return own ? short(name) : name.toLowerCase()
}
const up = (centavos: number, to: number) => Math.ceil(centavos / (to * 100)) * to * 100
const down = (centavos: number, to: number) => Math.floor(centavos / (to * 100)) * to * 100
/** A typed line: "save 1850". */
const line = (word: string, centavos: number) => `${word} ${Math.round(centavos / 100)}`
/** Names in a card stay short: a note can be a whole sentence. */
const short = (name: string, most = 18) => capitalize(name.length > most ? `${name.slice(0, most - 1).trimEnd()}…` : name)
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

/** Meals and fares are needs, so "have them half as often" isn't advice. */
const NEEDS = new Set("lunch dinner breakfast rice food ulam baon water almusal tanghalian hapunan".split(" "))
/** What a person can choose to spend less on. Other isn't one thing, so there's nothing to say about it. */
const isChoice = (f: Facts, category: string) => category !== "other" && !f.categories.get(category).need
/** Bills that are easy to stop. */
const SUBSCRIPTION = /\b(netflix|spotify|youtube|icloud|disney|hbo|max|prime|viu|apple|chatgpt|claude|canva|adobe|xbox|playstation|notion|dropbox|google one|gym)\b/i

type Rule = (f: Facts) => Omit<Card, "kind"> | null

// ---- Now: what can hurt before the month ends ---------------------------------------------------------------------

/** The day the cash runs out if only basics and the known bills are paid, or null when it lasts to the month's end. */
export function runsOut(f: Facts): string | null {
  if (!f.cash.known || f.basics === null) return null
  let left = f.cash.amount
  for (let i = 0; i <= f.daysAfter; i++) {
    const date = shiftDay(f.today, i)
    left -= (i ? f.basics : 0) + total(f.due.filter((d) => d.date === date))
    if (left < 0) return date
  }
  return null
}

const cashShort: Rule = (f) => {
  const day = runsOut(f)
  if (!day || f.basics === null) return null
  const need = f.basics * f.daysAfter + f.dueTotal
  const gap = need - f.cash.amount - (f.pay?.expected ?? 0)
  if (gap <= 0) return null
  return {
    id: `cash-short:${f.month}`,
    group: "now",
    headline: `Cash may run out around ${shortDate(day)}`,
    reason: `${capitalize(f.due.length ? "bills and basics" : "basics")} need about ${pesos(need)} before the 1st. Hold everything else.`,
    action: f.due.length ? { label: "See what's due", do: { type: "bills" } } : null,
    why: [
      ["In hand", pesos(f.cash.amount)],
      ["Bills still to come", pesos(f.dueTotal)],
      [`Basics for ${days(f.daysAfter)}`, pesos(f.basics * f.daysAfter)],
      ...(f.pay?.expected ? [["Income that usually still comes", pesos(f.pay.expected)] as [string, string]] : []),
      ["Short by", pesos(gap)],
    ],
  }
}

const billDue: Rule = (f) => {
  const next = f.due.find((d) => d.bill.late) ?? f.due.find((d) => daysBetween(f.today, d.date) <= 3)
  if (!next) return null
  const { bill, amount } = next
  const away = daysBetween(f.today, bill.due)
  const when = bill.late ? "is usually paid by now" : away <= 0 ? "is due today" : away === 1 ? "is due tomorrow" : `is due in ${away} days`
  return {
    id: `bill-due:${bill.key}:${f.month}`,
    group: "now",
    headline: `${short(bill.name)} ${when}`,
    reason: `About ${pesos(amount)}, going by ${bill.source === "planned" ? "what you set" : "past payments"}. It isn't logged yet.`,
    action: { label: "Log it", do: { type: "write", text: line(bill.name.toLowerCase(), amount) } },
    why: [["Due", longDate(bill.due)], ...(bill.last ? [["Last paid", longDate(bill.last)] as [string, string]] : []), ["Set aside for it already", "Yes, your daily amount leaves room for it"]],
  }
}

/** A budget that fits how you live: your usual month less a tenth, within what a lean month brings in, basics at least. */
function realistic(f: Facts): number | null {
  if (!f.usual) return f.forecast.trust === "none" ? null : Math.max(50000, down(f.forecast.total, 500))
  const wish = f.usual.lean > 0 ? Math.min(f.usual.spent * 0.9, f.usual.lean) : f.usual.spent * 0.9
  return Math.max(50000, down(Math.max(wish, f.usual.essentials), 500))
}

/** Set when this budget never could have worked: what a month really costs is far past it. */
function betterBudget(f: Facts): number | null {
  if (!f.plan) return null
  const fits = realistic(f)
  return fits !== null && fits > f.plan.amount * 1.25 && (f.usual?.spent ?? f.forecast.total) > f.plan.amount * 1.4 ? fits : null
}

const doesntFit = (f: Facts, amount: number, group: Card["group"]): Omit<Card, "kind"> => ({
  id: `budget-fit:${f.month}`,
  group,
  headline: `${pesos(f.plan!.amount)} doesn't fit your months`,
  reason: `${f.usual ? `You usually spend about ${pesos(f.usual.spent)}` : `This one is heading for ${pesos(f.forecast.total)}`}. A budget you can keep works better than one you break.`,
  action: { label: `Try ${pesos(amount)}`, do: { type: "budget", amount } },
  why: [
    ...(f.usual ? [["Your usual month", `${pesos(f.usual.spent)}, the middle of your last ${f.usual.months}`] as [string, string]] : []),
    ["Suggested", f.usual ? "Your usual month less a tenth, basics and bills at least" : "What this month is likely to come to"],
  ],
})

const likelyTotal = (f: Facts) => (f.forecast.trust === "range" ? `${pesos(up(f.forecast.low, 500))} to ${pesos(up(f.forecast.high, 500))}` : `about ${pesos(f.forecast.total)}`)

/** The category to look at first: furthest above its usual, or simply the biggest one a person can change. */
function mainCause(f: Facts): { category: string; headline: string; reason: string } | null {
  const above = againstUsual(f)
    .filter((c) => isChoice(f, c.category) && c.spent - c.usual >= 50000)
    .sort((a, b) => b.spent - b.usual - (a.spent - a.usual))[0]
  if (above)
    return {
      category: above.category,
      headline: `${short(nameOf(f, above.category))} is what's pushing it`,
      reason: `It's ${pesos(above.spent - above.usual)} above your usual by this day of the month.`,
    }
  const [biggest, spent] = [...f.now.byCategory].filter(([c]) => isChoice(f, c)).reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0])
  return spent >= 100000 && dayOf(f.today) >= 7
    ? { category: biggest, headline: `Start with ${label(f, biggest)}`, reason: `At ${pesos(spent)}, it's the biggest part of this month you can still change.` }
    : null
}

const budgetOver: Rule = (f) => {
  if (!f.plan || f.plan.left >= 0) return null
  const fits = betterBudget(f)
  if (fits) return doesntFit(f, fits, "now")
  const cause = mainCause(f)
  return {
    id: `budget-over:${f.month}`,
    group: "now",
    headline: cause?.headline ?? "Basics only until the 1st",
    reason: cause?.reason ?? "The budget is used up. Holding everything else keeps the gap from growing.",
    action: cause ? { label: `See ${label(f, cause.category)}`, do: { type: "search", text: "this month", category: cause.category } } : null,
    why: [
      ["Budget", f.plan.carried ? `${pesos(f.plan.amount)} ${f.plan.carried > 0 ? "+" : "-"} ${pesos(Math.abs(f.plan.carried))} carried` : pesos(f.plan.amount)],
      ["Spent", pesos(f.plan.spent)],
      ...(f.dueTotal ? [["Bills still to come", pesos(f.dueTotal)] as [string, string]] : []),
      ...(f.basics ? [["A day of basics costs you", `about ${pesos(f.basics)}`] as [string, string]] : []),
    ],
  }
}

const budgetHeading: Rule = (f) => {
  if (!f.plan || f.plan.left < 0 || f.forecast.trust === "none") return null
  const over = f.forecast.total - f.plan.available
  if (over <= f.plan.available * 0.03 || over < 20000) return null
  const fits = betterBudget(f)
  if (fits) return doesntFit(f, fits, "now")
  const cause = mainCause(f)
  const next = fromTomorrow(f.plan)
  const each = roundDown(next ?? Math.max(0, f.plan.left - f.plan.due))
  // The month's cost of that category if it takes the whole cut. A cut past half isn't a plan.
  const spent = cause ? spentOn(f.now, cause.category) : 0
  const pace = (spent / dayOf(f.today)) * f.now.days
  const limit = down(pace - over, 100)
  const doable = cause && limit > spent && limit >= pace / 2
  return {
    id: `budget-heading:${f.month}`,
    group: "now",
    headline: each > 0 ? `${pesos(each)} ${next === null ? "today" : "a day from tomorrow"} keeps you inside` : "Bills will use up what's left",
    reason: cause ? `${cause.headline}. ${cause.reason}` : "That's for everything but the bills, which are already set aside.",
    action: doable
      ? { label: `Limit ${label(f, cause.category)}`, do: { type: "budget", limits: { [cause.category]: limit } } }
      : cause
        ? { label: `See ${label(f, cause.category)}`, do: { type: "search", text: "this month", category: cause.category } }
        : null,
    why: [
      ["Spent so far", pesos(f.forecast.spent)],
      ...(f.forecast.due ? [["Bills still to come", pesos(f.forecast.due)] as [string, string]] : []),
      ["Everyday spending", `about ${pesos(f.forecast.rate)} a day`],
      ["Likely total", likelyTotal(f)],
      ["Budget", pesos(f.plan.available)],
    ],
  }
}

// ---- Worth a look -------------------------------------------------------------------------------------------------

const noBudget: Rule = (f) => {
  if (f.plan) return null
  const amount = realistic(f)
  return {
    id: "no-budget",
    group: "look",
    headline: `Give ${monthName(f.month)} a budget`,
    reason: f.usual ? `You usually spend about ${pesos(f.usual.spent)} a month. With a budget Tally can say what's safe each day.` : "Then Tally can say what's safe to spend each day.",
    action: { label: amount ? `Start with ${pesos(amount)}` : "Set a budget", do: { type: "budget", ...(amount ? { amount } : {}) } },
    why: f.usual ? [["Your usual month", `${pesos(f.usual.spent)}, the middle of your last ${f.usual.months}`]] : [],
  }
}

const budgetTooLow: Rule = (f) => {
  const fits = f.plan && f.plan.left >= 0 && f.usual ? betterBudget(f) : null
  return fits ? doesntFit(f, fits, "look") : null
}

const lentBefore: Rule = (f) => {
  const loans = oldLoans(f.data.entries)
  if (!loans.length) return null
  return {
    id: `lent-before:${loans.length}`,
    group: "now",
    headline: loans.length === 1 ? "One old line looks like a loan" : `${loans.length} old lines look like loans`,
    reason: `${pesos(total(loans))} you lent counts as spending. Mark ${loans.length === 1 ? "it" : "them"} and Tally keeps track of who owes you.`,
    action: { label: loans.length === 1 ? "Mark it" : "Mark them", do: { type: "loans" } },
    why: loans.slice(0, 6).map((e) => [`${shortDate(e.date)} ${short(e.note, 24)}`, formatPeso(e.amount)]),
  }
}

/** The share to put aside next: three points above what you manage now, from 5% to 20%. */
const nextRate = (f: Facts) => Math.min(20, Math.max(5, Math.floor(f.window && f.window.income > 0 ? (f.window.saved / f.window.income) * 100 : 0) + 3))

const moneyArrived: Rule = (f) => {
  const pay = f.pay
  if (!pay || pay.sinceDays > 3 || pay.last.amount < 50000) return null
  if (between(f.book.savings, pay.last.date, f.today).some((s) => s.amount > 0)) return null
  const extra = pay.usual !== null && pay.last.amount >= pay.usual * 1.5 && pay.last.amount >= 100000
  const rate = extra ? 50 : nextRate(f)
  const amount = down((pay.last.amount * rate) / 100, 50)
  if (amount < 5000) return null
  // Money that bills already need isn't there to save.
  if (f.cash.known && f.cash.amount - amount < f.dueTotal + (f.basics ?? 0) * Math.min(f.daysAfter, 14)) return null
  return {
    id: `money-arrived:${pay.last.id}`,
    group: "look",
    headline: extra ? `Give the ${pesos(pay.last.amount)} a job today` : `${pesos(pay.last.amount)} came in. Save first`,
    reason: extra ? "It's bigger than your usual payment. Put half aside before it blends in, and enjoy the rest." : `Moving ${rate}% as soon as money lands is easier than saving what's left.`,
    action: { label: `Save ${pesos(amount)}`, do: { type: "write", text: line("save", amount) } },
    why: [
      ["Came in", `${pesos(pay.last.amount)} on ${shortDate(pay.last.date)}`],
      ...(pay.usual ? [["Your usual payment", pesos(pay.usual)] as [string, string]] : []),
      ...(f.window && f.window.income > 0 ? [[`Saved, last ${f.window.days} days`, `${Math.round((f.window.saved / f.window.income) * 100)}% of what came in`] as [string, string]] : []),
    ],
  }
}

/** The 13th month pay deadline in Philippine law (Presidential Decree 851): 24 December. */
const THIRTEENTH = "12-24"

const thirteenth: Rule = (f) => {
  const salary = f.pay?.salary
  const day = f.today.slice(5)
  if (!salary || salary.months < 2 || day < "11-15" || f.book.incomes.some((m) => m.date >= `${f.today.slice(0, 4)}-11-01` && /13th|thirteenth/i.test(m.note))) return null
  // A notebook that began later in the year hasn't seen the earlier pay, so it goes by a usual month instead.
  const whole = !!f.book.first && f.book.first <= `${f.today.slice(0, 4)}-01-31`
  const amount = whole ? down(salary.thisYear / 12, 50) : down(salary.month, 500)
  if (amount < 50000) return null
  const late = day > THIRTEENTH
  return {
    id: `thirteenth:${f.today.slice(0, 4)}`,
    group: "look",
    headline: late ? "Has your 13th month pay arrived?" : "Decide on your 13th month pay now",
    reason: `${late ? "Employers had until 24 December. Yours would be" : "Due by 24 December:"} about ${pesos(amount)}${whole ? "" : " if you've worked there since January"}.`,
    action: late ? { label: "Log it", do: { type: "write", text: `+${Math.round(amount / 100)} 13th month` } } : { label: f.data.goal ? "Edit your goal" : "Set a savings goal", do: { type: "goal" } },
    why: [
      whole ? ["Salary logged this year", pesos(salary.thisYear)] : ["A usual month's salary here", pesos(salary.month)],
      ["The rule", "A twelfth of the basic salary earned in the year, so a part year gets a part"],
      ["Who gets it", "Employees in private companies who worked at least a month"],
    ],
  }
}

const owedToYou: Rule = (f) => {
  const person = f.people.find((p) => p.name && p.balance >= 20000 && daysBetween(p.lines[0].entry.date, f.today) >= 14)
  if (!person) return null
  const since = person.lines.at(-1)!.entry.date
  return {
    id: `owed:${person.key}:${f.month}`,
    group: "look",
    headline: `${short(person.name)} still owes you ${pesos(person.balance)}`,
    reason: `Open since ${shortDate(since)}. A friendly nudge now is easier than one later.`,
    action: { label: "See the list", do: { type: "person", key: person.key } },
    why: person.lines.slice(0, 5).map(({ entry, amount }) => [`${shortDate(entry.date)} ${short(entry.note || "No note")}`, `${amount > 0 ? "+" : "-"}${formatPeso(Math.abs(amount))}`]),
  }
}

const priceRise: Rule = (f) => {
  const bill = f.bills.find((b) => b.change && b.change.to > b.change.from && b.last && daysBetween(b.last, f.today) <= 35)
  if (!bill?.change) return null
  const more = bill.change.to - bill.change.from
  return {
    id: `price-rise:${bill.key}:${bill.change.to}`,
    group: "look",
    headline: `${short(bill.name)} now costs ${pesos(more)} more`,
    reason: `It went from ${formatPeso(bill.change.from)} to ${formatPeso(bill.change.to)}. Check if the plan still suits you.`,
    action: { label: "See the payments", do: { type: "search", text: bill.key } },
    why: [["Over a year", `${pesos(more * (bill.every === "month" ? 12 : bill.every === "quarter" ? 4 : 1))} more`]],
  }
}

const subscriptions: Rule = (f) => {
  const subs = f.bills.filter((b) => b.every === "month" && SUBSCRIPTION.test(b.name))
  const each = total(subs)
  if (subs.length < 2 || each < 40000) return null
  return {
    id: `subscriptions:${subs.length}:${f.today.slice(0, 4)}`,
    group: "look",
    headline: `${subs.length} subscriptions, ${pesos(each)} a month`,
    reason: `That's ${pesos(each * 12)} a year. Stop any you didn't open this month.`,
    action: { label: "See them", do: { type: "bills" } },
    why: subs.map((b) => [short(b.name, 24), `${formatPeso(b.amount)} a month`]),
  }
}

const cushion: Rule = (f) => {
  const { usual, savings } = f
  if (!usual || usual.essentials <= 0) return null
  const saved = Math.max(0, savings.amount)
  const steps: [number, string][] = [
    [up(usual.essentials / 4, 500), "a rough week"],
    [up(usual.essentials, 500), "a month of basics"],
    [up(usual.essentials * 3, 500), "three months of basics"],
  ]
  const next = steps.find(([target]) => saved < target)
  if (!next) return null
  // Only suggest saving what recent months could spare.
  const spare = f.window ? ((f.window.income - f.window.spent) / f.window.days) * 7 : 0
  if (spare <= 0) return null
  const gap = next[0] - saved
  const weekly = down(Math.min(gap, Math.max(gap / 8, 5000), spare * 0.5), 10)
  return {
    id: `cushion:${next[1]}`,
    group: "look",
    headline: `${pesos(gap)} more covers ${next[1]}`,
    reason: savings.known
      ? `You have ${pesos(saved)} set aside. A small cushion is what stops one bad week becoming debt.`
      : `You've logged ${pesos(saved)} in savings. Have more? Type savings balance and the amount.`,
    action: weekly >= 5000 ? { label: `Save ${pesos(weekly)}`, do: { type: "write", text: line("save", weekly) } } : null,
    why: [
      ["A month of basics costs you", `${pesos(usual.essentials)}, bills included`],
      ["At one step a week", `${days(Math.ceil(gap / Math.max(weekly, 1)) * 7)} to get there`],
      ["Where to keep it", "Any bank covered by PDIC insures up to ₱1,000,000"],
    ],
  }
}

const aboveUsual: Rule = (f) => {
  if (f.complete.share < 0.5) return null
  const c = againstUsual(f)
    .filter((x) => isChoice(f, x.category) && x.spent - x.usual >= 50000 && x.spent >= x.usual * 1.25)
    .sort((a, b) => b.spent - b.usual - (a.spent - a.usual))[0]
  if (!c) return null
  const mostly = topItems(
    f.now.spends.filter((s) => s.category === c.category),
    2
  )
  return {
    id: `above-usual:${c.category}:${f.month}`,
    group: "look",
    headline: `${short(nameOf(f, c.category))} is ${pesos(c.spent - c.usual)} above your usual`,
    reason: `Mostly ${list(mostly.map((i) => short(i.item)))}, by this day of the month.`,
    action: { label: `See ${label(f, c.category)}`, do: { type: "search", text: "this month", category: c.category } },
    why: [
      [`This month to ${shortDate(f.today)}`, pesos(c.spent)],
      ["Usually by now", c.usual ? pesos(c.usual) : "Nothing"],
      ...mostly.map((i) => [short(i.item, 24), `${i.count > 1 ? `${i.count} times, ` : ""}${pesos(i.total)}`] as [string, string]),
    ],
  }
}

const bigDay: Rule = (f) => {
  if (f.complete.share < 0.6) return null
  const yesterday = shiftDay(f.today, -1)
  const everyday = between(f.book.spends, shiftDay(f.today, -29), yesterday).filter((s) => s.base !== "bills")
  if (!f.book.first || f.book.first > shiftDay(f.today, -28)) return null
  const then = everyday.filter((s) => s.date === yesterday)
  const spent = total(then)
  const byDay = new Map<string, number>()
  for (const s of everyday) if (s.date !== yesterday) byDay.set(s.date, (byDay.get(s.date) ?? 0) + s.amount)
  const usual = byDay.size ? median([...byDay.values()]) : 0
  if (!usual || spent < usual * 2 || spent - usual < 50000) return null
  return {
    id: `big-day:${yesterday}`,
    group: "look",
    headline: `Yesterday came to ${pesos(spent)}`,
    reason: `Mostly ${list(topItems(then, 2).map((i) => short(i.item)))}. A usual day is ${pesos(usual)}, so an easy day today evens it out.`,
    action: { label: "See yesterday", do: { type: "search", text: "yesterday" } },
    why: [["Usual day", `${pesos(usual)}, the middle of your last 28 days without bills`]],
  }
}

const habit: Rule = (f) => {
  const from = shiftDay(f.today, -27)
  if (!f.book.first || f.book.first > from) return null
  const top = topItems(
    between(f.book.spends, from, f.today).filter((s) => isChoice(f, s.category) && !NEEDS.has(s.item) && s.amount > 0),
    20
  ).find((i) => i.count >= 6 && i.total >= 60000)
  if (!top) return null
  return {
    id: `habit:${top.item}:${f.month}`,
    group: "look",
    headline: `${short(top.item)}: ${top.count} times in 4 weeks`,
    reason: `About ${pesos(top.total / top.count)} each. Skipping one in four keeps ${pesos((top.total / 4) * 13)} a year.`,
    action: { label: "See them", do: { type: "search", text: top.item } },
    why: [
      ["In all", pesos(top.total)],
      ["Counted", `${shortDate(from)} to ${shortDate(f.today)}`],
    ],
  }
}

const gaps: Rule = (f) => {
  const missing = f.complete.days - f.complete.logged
  if (f.complete.days < 14 || f.complete.share >= 0.6) return null
  return {
    id: `gaps:${f.month}`,
    group: "look",
    headline: `${days(missing)} have no entries`,
    reason: "A free day and a forgotten one look the same, so the forecast waits. Fill in what you remember.",
    action: { label: "Open the calendar", do: { type: "calendar" } },
    why: [["Days with something logged", `${f.complete.logged} of the last ${f.complete.days}`]],
  }
}

// ---- Going well ---------------------------------------------------------------------------------------------------

/** What you put aside in a month, as it has gone since you started (half a year at most). */
export function savingPace(f: Facts): number {
  const first = f.book.savings[0]
  if (!first) return 0
  const from = [first.date, shiftDay(f.today, -179)].sort()[1]
  return (Math.max(0, total(between(f.book.savings, from, f.today))) / Math.max(30, daysBetween(from, f.today) + 1)) * 30
}

const goalPace: Rule = (f) => {
  const goal = f.data.goal
  if (!goal) return null
  const saved = Math.max(0, f.savings.amount)
  if (saved >= goal.amount)
    return {
      id: `goal-done:${goal.name}`,
      group: "good",
      headline: `You reached ${short(goal.name)}`,
      reason: `${pesos(saved)} saved of ${pesos(goal.amount)}. Well done.`,
      action: { label: "Set the next goal", do: { type: "goal" } },
      why: [],
    }
  const pace = savingPace(f)
  if (pace < 5000 || saved === 0) return null
  const months = Math.ceil((goal.amount - saved) / pace)
  if (months > 60) return null
  return {
    id: `goal-pace:${goal.name}:${f.month}`,
    group: "good",
    headline: `${short(goal.name)}: ${pesos(goal.amount - saved)} to go`,
    reason: `At your pace, about ${pesos(pace)} a month, you're there by ${monthName(shiftMonth(f.month, months))} ${shiftMonth(f.month, months).slice(0, 4)}.`,
    action: null,
    why: [["Saved", `${pesos(saved)} of ${pesos(goal.amount)}`]],
  }
}

/** An installment that just ended: the one moment its money is easy to keep. */
const paidOff: Rule = (f) => {
  const bill = f.bills.find((b) => b.times && b.left === 0 && b.last)
  if (!bill) return null
  return {
    id: `paid-off:${bill.key}`,
    group: "good",
    headline: `${short(bill.name)} is paid off`,
    reason: `That frees ${pesos(bill.amount)} every ${CADENCES[bill.every]}.${f.data.goal ? ` Some of it could go to ${short(f.data.goal.name)}.` : ""}`,
    action: { label: f.data.goal ? "Edit your goal" : "Set a savings goal", do: { type: "goal" } },
    why: [
      ["Payments", String(bill.times)],
      ["In all", pesos(bill.amount * bill.times!)],
    ],
  }
}

const calmer: Rule = (f) => {
  if (f.complete.share < 0.8 || dayOf(f.today) < 10) return null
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
        why: [
          ["Usually by now", pesos(c.usual)],
          ["This month", pesos(c.spent)],
        ],
      }
    : null
}

const RULES: [kind: string, rule: Rule][] = [
  // Wrong facts first: every other card is worked out from them.
  ["lent-before", lentBefore],
  ["cash-short", cashShort],
  ["bill-due", billDue],
  ["budget-over", budgetOver],
  ["budget-heading", budgetHeading],
  ["no-budget", noBudget],
  ["money-arrived", moneyArrived],
  ["thirteenth", thirteenth],
  ["budget-too-low", budgetTooLow],
  ["price-rise", priceRise],
  ["owed", owedToYou],
  ["big-day", bigDay],
  ["above-usual", aboveUsual],
  ["gaps", gaps],
  ["cushion", cushion],
  ["subscriptions", subscriptions],
  ["habit", habit],
  ["paid-off", paidOff],
  ["goal", goalPace],
  ["calmer", calmer],
]

/** Warnings about running out, bills and the budget always show; your answers only quiet the rest. */
const SAFETY = new Set(["cash-short", "bill-due", "budget-over", "budget-heading"])
const DAY = 86_400_000

/**
 * The cards for today, most important first. A card marked Not helpful goes away, and after two such answers its kind
 * rests for two months. The first three are what Insights shows: at most one warning, and one good thing when it's true.
 */
export function advise(f: Facts, votes: readonly TipVote[] = [], now = 0): Card[] {
  if (!f.book.size) return []
  const against = votes.filter((v) => v.vote < 0)
  const resting = (kind: string) => against.filter((v) => v.kind === kind && now - v.at < 60 * DAY).length >= 2
  const cards: Card[] = []
  for (const [kind, rule] of RULES) {
    // The budget card already names the category that's running ahead.
    if (kind === "above-usual" && cards.some((c) => c.kind === "budget-over" || c.kind === "budget-heading")) continue
    const card = rule(f)
    // Two rules can reach the same conclusion: the more important one says it.
    if (!card || cards.some((c) => c.id === card.id)) continue
    if (SAFETY.has(kind) || !(against.some((v) => v.id === card.id) || resting(kind))) cards.push({ ...card, kind })
  }
  return cards
}

/** The three to show, and the rest for "More". */
export function shortlist(cards: readonly Card[]): { top: Card[]; more: Card[] } {
  const warning = cards.find((c) => c.group === "now")
  const good = cards.find((c) => c.group === "good")
  const looks = cards.filter((c) => c.group === "look")
  const top = [warning, ...looks.slice(0, 3 - (warning ? 1 : 0) - (good ? 1 : 0)), good].filter((c): c is Card => !!c)
  return { top, more: cards.filter((c) => !top.includes(c)) }
}

/** The month in one sentence, for the top of Insights. */
export function verdict(f: Facts): { headline: string; detail: string; tone: "over" | "good" | "plain" } {
  const name = monthName(f.month)
  if (!f.now.spends.length) return { headline: `Nothing spent in ${name} yet`, detail: "Entries you type on Today show up here.", tone: "plain" }
  if (!f.plan) return { headline: `${pesos(f.now.spent)} spent in ${name}`, detail: `About ${pesos(f.now.spent / Math.max(1, dayOf(f.today)))} a day so far.`, tone: "plain" }
  if (f.plan.left < 0)
    return { headline: `${pesos(-f.plan.left)} over budget`, detail: `${pesos(f.plan.spent)} spent of ${pesos(f.plan.available)}, with ${days(f.plan.daysLeft)} to go.`, tone: "over" }
  if (f.forecast.trust === "none") return { headline: `${pesos(f.plan.left)} left for ${days(f.plan.daysLeft)}`, detail: "A forecast shows up once there's enough to go on.", tone: "plain" }
  const { trust, low, high, total } = f.forecast
  const under = Math.round((f.plan.available - total) / 10000) * 10000
  return {
    headline: under ? `Heading for ${pesos(Math.abs(under))} ${under > 0 ? "under" : "over"}` : "Heading for right on budget",
    detail: `${trust === "range" ? `Anywhere from ${pesos(up(low, 500))} to ${pesos(up(high, 500))}` : `About ${pesos(total)} in all`}. The budget is ${pesos(f.plan.available)}.`,
    // Coral is for what's really over: here, when even the low end is.
    tone: (trust === "range" ? low : total) > f.plan.available ? "over" : under >= 0 ? "good" : "plain",
  }
}
