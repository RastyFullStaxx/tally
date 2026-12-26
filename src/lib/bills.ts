// Bills: the ones you added, and the ones Tally finds in your entries. A bill keeps to a calendar, so it's found by its
// dates: one due date is fitted per cadence, and every payment has to sit close to it. Measured with
// `npm run eval:bills`.
import { between, bookOf, total, type Book, type Spend } from "./book.ts"
import { keyOf } from "./categories.ts"
import { dayInMonth, dayNumber, dayOf, daysBetween, daysIn, fromDayNumber, monthOf, shiftDay, shiftMonth } from "./dates.ts"
import { goalNamed, savingsOf } from "./goals.ts"
import { PER_YEAR, type Cadence, type Data, type Entry, type ExpenseId, type PlannedBill, type SavingGoal } from "./model.ts"
import { itemKeys, itemName, nameWords } from "./items.ts"
import { isMonthName } from "./line/when.ts"
import { MARKETS, alsoCalled, fold, wordsOf } from "./words.ts"

/** A goal as a bill sees it: what's in it, and what the budget still keeps back for it up to its date. */
export type Pot = { goal: SavingGoal; holds: number; kept: number; by: string | null }

export type Bill = {
  key: string // the item for a found bill, the folded name for a planned one
  name: string
  amount: number // your share of it
  whole?: number // what leaves your hand for it, when others pay a part of it back
  category: string // its key
  base: ExpenseId
  every: Cadence
  last: string | null // the day of the latest payment
  due: string // the first date that isn't paid yet
  late: boolean
  paid: boolean // nothing more to pay for the current period: this month, or this week for a weekly bill
  source: "planned" | "found"
  sure: boolean
  fixed: boolean // the same price every time, unlike electricity
  change: { from: number; to: number } | null // a new price, from its first payment
  times: number | null // how many payments there are, for one that ends
  left: number | null // how many of those are still to come, `due` included. 0 once it's over
  item?: string // entries about this pay it too, whatever the bill is called (see PlannedBill)
  since?: number // for a single payment: when it was written down. What was bought before that isn't it
  pot?: Pot // the goal it's paid from (see `comingBills`)
  plan?: PlannedBill // the one you added
}

/** Days from one payment to the next, how far a payment may sit from its due date, and how many make a pattern. */
const TIMING: Record<Cadence, { days: number; off: number; least: number }> = {
  week: { days: 7, off: 1, least: 4 },
  fortnight: { days: 14, off: 2, least: 4 },
  halfmonth: { days: 15.22, off: 3, least: 5 },
  month: { days: 30.44, off: 4, least: 3 },
  quarter: { days: 91.31, off: 7, least: 3 },
  year: { days: 365.25, off: 14, least: 2 },
}
const MONTHS = { month: 1, quarter: 3, year: 12 }
const isLong = (every: Cadence): every is keyof typeof MONTHS => every in MONTHS

/** Months aren't all equally long, so a date kept to the day still drifts this much from an even step. */
const DRIFT = 0.8

/** Bought so often that a steady rhythm is only a habit: a Saturday grocery run keeps better time than most bills. */
const EVERYDAY: ReadonlySet<ExpenseId> = new Set<ExpenseId>(["food", "groceries", "transport"])

/** Names that are bills by nature, so one payment is enough to ask about. */
const BILLERS: ReadonlySet<string> = new Set(
  [
    "netflix, spotify, youtube, disney, hbo, prime video, amazon prime, viu, vivamax, crunchyroll, apple music, apple tv",
    "pldt, converge, globe, smart, dito, gomo, starlink, cignal, sky cable, postpaid, internet, wifi",
    "meralco, maynilad, manila water, veco, electricity, electric bill, water bill, association dues, condo dues",
    "rent, mortgage, amortization, insurance, hmo, sun life, axa, manulife, maxicare, philhealth, pag-ibig, sss",
    "icloud, google one, microsoft 365, adobe, canva, figma, chatgpt, capcut, grammarly, dropbox, notion, subscription, membership",
  ].flatMap((line) => line.split(", "))
)
/** Of those, the ones paid once or a few times a year as often as every month. */
const SELDOM: ReadonlySet<string> = new Set("insurance, hmo, sun life, axa, manulife, maxicare".split(", "))
const isOneOf = (names: ReadonlySet<string>, item: string) => {
  const words = item.split(" ")
  return words.some((w, i) => names.has(w) || names.has(`${w} ${words[i + 1]}`))
}

/** The middle value, always one of the values themselves: a price somebody really paid, never the average of two. */
export const middle = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[(xs.length - 1) >> 1]
/** How far the values stray from their middle one, as a part of it. */
const spread = (xs: readonly number[]) => Math.max(...xs.map((x) => Math.abs(x - middle(xs)))) / middle(xs)

/**
 * The date `k` turns after (or before) a due date. Bills by the month keep their day, or take the last day of a shorter
 * month. Twice a month is 15 days apart: the 5th and the 20th, the 15th and the 30th.
 */
export function dateAt(every: Cadence, from: string, k: number): string {
  if (every === "week" || every === "fortnight") return shiftDay(from, k * TIMING[every].days)
  const month = monthOf(from)
  const day = dayOf(from)
  if (isLong(every)) return dayInMonth(shiftMonth(month, k * MONTHS[every]), day)
  const early = day <= 15
  const other = early ? day + 15 : day === daysIn(month) ? 15 : day - 15
  return dayInMonth(shiftMonth(month, early ? Math.floor(k / 2) : Math.ceil(k / 2)), k % 2 ? other : day)
}

/** The date nearest to a day number that falls on that day of the month. */
export function nearest(at: number, day: number): string {
  const month = monthOf(fromDayNumber(at))
  return [-1, 0, 1].map((k) => dayInMonth(shiftMonth(month, k), day)).reduce((a, b) => (Math.abs(dayNumber(b) - at) < Math.abs(dayNumber(a) - at) ? b : a))
}

/** The day of the month these payments keep: the one they sit closest to, so the 31st is still the 31st after a June. */
export function usualDay(days: readonly number[]): number {
  const miss = (day: number) => days.reduce((n, d) => n + Math.abs(dayNumber(nearest(d, day)) - d), 0)
  return days
    .map((d) => dayOf(fromDayNumber(d)))
    .reverse()
    .reduce((a, b) => (miss(b) < miss(a) ? b : a))
}

type Fit = { every: Cadence; due: string; miss: number }

/**
 * Fits one due date to the payments, or null when they don't keep this cadence. `days` is oldest first. One payment of a bill
 * by its name (`named`) may be days early or late when the others keep the date: rent paid before the holidays is still rent.
 */
function fit(days: readonly number[], every: Cadence, named = false): Fit | null {
  const { days: step, off, least } = TIMING[every]
  const turns = [0]
  for (let i = 1; i < days.length; i++) {
    const gap = days[i] - days[i - 1]
    if (gap < step / 2) return null
    // Halfway between two dates a bill is late for the first one, not early for the next.
    turns.push(turns[i - 1] + Math.max(1, Math.round(gap / step - (named && isLong(every) ? 0.15 : 0))))
  }
  // One payment in four may be missing: forgotten, or paid by someone else that time.
  const last = turns[turns.length - 1]
  const skipped = last - (days.length - 1)
  if (skipped > (days.length - 1) >> 2) return null
  // Where each payment says the first one belonged. The middle of those is the due date they share, so the 30th and the
  // 2nd are two days apart and not twenty-eight.
  const starts = days.map((d, i) => d - turns[i] * step)
  const start = (middle(starts) - middle(starts.map((s) => -s))) / 2
  const misses = starts.map((s) => Math.abs(s - start))
  if (misses.filter((m) => m > off + DRIFT).length > (named && isLong(every) && days.length > least ? 1 : 0)) return null
  const next = Math.round(start + (last + 1) * step)
  // Of a bill paid twice a month, only every other payment shares the next one's date.
  const alike = every === "halfmonth" ? days.filter((_, i) => (last - turns[i]) % 2) : days
  const due = every === "week" || every === "fortnight" ? fromDayNumber(next) : nearest(next, usualDay(alike))
  return { every, due, miss: misses.reduce((a, b) => a + b) }
}

/**
 * For an item you called a bill whose payments keep no cadence: the closest one, counted from the last payment. A single
 * payment comes back in a month, or in a year when it's the kind that's seldom paid by the month: no money is kept for
 * another insurance payment until a second one shows how often they come.
 */
function guess(days: readonly number[], item: string): Fit {
  const last = days[days.length - 1]
  const gap = days.length > 1 ? middle(days.slice(1).map((d, i) => d - days[i])) : TIMING[isOneOf(SELDOM, item) ? "year" : "month"].days
  const far = (every: Cadence) => Math.abs(Math.log(TIMING[every].days / gap))
  const every = (["week", "fortnight", "month", "quarter", "year"] as const).reduce<Cadence>((a, b) => (far(b) < far(a) ? b : a), "month")
  return { every, due: dateAt(every, fromDayNumber(last), 1), miss: 0 }
}

const same = (a: number, b: number) => Math.abs(a - b) <= a * 0.01

/**
 * A price change: at least two payments of one price, then one or two of another. Electricity never keeps a price, so it
 * never has a new one. Twice the price is two months at once, and half of it is half.
 */
function changeIn(amounts: readonly number[]): Bill["change"] {
  const to = amounts[amounts.length - 1]
  let start = amounts.length - 1
  while (start > 0 && same(to, amounts[start - 1])) start--
  const before = amounts.slice(Math.max(0, start - 3), start)
  if (amounts.length - start > 2 || before.length < 2 || !before.every((x) => same(before[0], x))) return null
  const from = middle(before)
  if (same(from * 2, to) || same(from, to * 2)) return null
  return Math.abs(to - from) > from * 0.02 && Math.abs(to - from) >= 1000 ? { from, to } : null
}

const begins = (text: string, name: string) => text === name || text.startsWith(`${name} `)

/** A note as a planned bill's name is compared: its words, or the whole of it when it has none ("🏠"). */
const nameKey = (text: string) => wordsOf(text).join(" ") || fold(text).trim()

/** Words around a bill's name that don't change which bill it is, like the names of months: "bayad sa renta", "december rent". */
const AROUND = new Set("bayad nagbayad binayaran nabayaran paid pay payment bill bills monthly month this last for the my our sa ng na ko para".split(" "))
/** What a bill or a note is about: its words without the ones around them, each by the first of its names, in no order. */
const about = (text: string) => new Set(text.split(" ").flatMap((w) => (AROUND.has(w) || isMonthName(w) || /^\d+$/.test(w) ? [] : alsoCalled(w)[0].split(" "))))

/** Less than this part of a planned bill isn't a payment of it: "globe load 50" doesn't settle a ₱1,699 plan. */
const ENOUGH = 0.4
/** With other words in the note, the amount has to be this close: "renta kay aling nena" is the rent, "van rent" isn't. */
const CLOSE = 0.2

/** How a note names a bill: nothing else is in it, and it's in the bill's own words. */
type Match = { whole: boolean; named: boolean }
type Payable = Pick<Bill, "source" | "key" | "amount" | "base" | "item" | "since"> & Partial<Pick<Bill, "due" | "last" | "left">>
/** How far from its date a payment may be, as a part of the time between two. */
const nearDays = (every: Cadence) => Math.floor(TIMING[every].days / 3)
/** How long a planned bill waits for a payment that never came. A yearly one isn't due again every month until next year. */
const LATE_DAYS = 31

/**
 * Tells whether a spend is a payment of this bill, by all that was paid: a bill you split is paid by the whole of it. Money
 * put aside has no category, so only the bill's own name says so.
 */
export function paymentOf(bill: Payable): (spend: Pick<Spend, "item" | "note" | "amount" | "date" | "at"> & Partial<Pick<Spend, "base">> & { moved?: number }) => boolean {
  const { key, base, since, due = "", last } = bill
  if (bill.source === "found") return (s) => s.item === key
  // How much of the bill a note has to be for: none of it when the note has nothing to do with it. A notebook repeats its
  // notes, so each different one is compared once.
  const known = new Map<string, Match | null>()
  const wanted = about(key)
  const compare = (note: string, item: string): Match | null => {
    const text = nameKey(note)
    // "netflix" pays "Netflix Premium" too.
    if (key && (begins(text, key) || begins(item, key) || (BILLERS.has(text) && begins(key, text)))) return { whole: true, named: true }
    const said = about(text)
    if (!wanted.size || ![...wanted].every((w) => said.has(w))) return null
    const words = new Set(text.split(" "))
    return { whole: said.size === wanted.size, named: key.split(" ").every((w) => words.has(w)) }
  }
  return ({ item, note, amount, moved = amount, date, at, base: filed }) => {
    // Once an installment is over, what's bought by its name is something new.
    if (bill.left === 0 && since === undefined && date > shiftDay(due, LATE_DAYS)) return false
    const same = !!bill.item && item === bill.item
    // Something kept for one day is paid once: from that day on, or early if it was already written down. The same thing
    // bought last week, or again next week, isn't it.
    if (since !== undefined && (last ? date !== last : date < due ? at < since && !same : daysBetween(due, date) > LATE_DAYS)) return false
    if (same) return true
    if (moved < bill.amount * ENOUGH) return false
    if (!known.has(note)) known.set(note, compare(note, item))
    const is = known.get(note)
    // By another name it's only the bill in the bill's own category: "water" as a drink doesn't pay the "Water bill", nor
    // "electric fan" the "Electric bill". What you added can be the whole bill or only your share.
    return !!is && (is.named || filed === base) && (is.whole || [amount, moved].some((n) => Math.abs(n - bill.amount) <= bill.amount * CLOSE))
  }
}

const monthEnd = (today: string) => dayInMonth(monthOf(today), 31)
/** Whether the current period is paid for, given that the next payment is due on `due`. */
const isPaid = (every: Cadence, last: string | null, due: string, today: string) => !!last && daysBetween(last, due) < TIMING[every].days * 1.5 && due > (isLong(every) ? monthEnd(today) : today)

/**
 * A bill you added. Its date stays late until it's paid, the next one comes, or a month has gone by. An installment stops
 * after its last payment. `used` holds the entries that paid for something kept for one day, so one visit to the dentist
 * doesn't settle two.
 */
function planned(plan: PlannedBill, book: Pick<Book, "payments" | "savings">, today: string, used: Set<string>): Bill {
  const { days } = TIMING[plan.every]
  const key = nameKey(plan.name)
  const own = { ...(plan.item ? { item: plan.item } : {}), ...(plan.times === 1 ? { since: plan.at } : {}) }
  const pays = paymentOf({ source: "planned", key, amount: plan.amount, base: plan.category, due: plan.from, ...own })
  const at = (k: number) => dateAt(plan.every, plan.from, k)
  let now = Math.floor(daysBetween(plan.from, today) / days)
  while (at(now + 1) <= today) now++
  while (at(now) > today) now--
  const times = plan.times ?? Infinity
  now = Math.min(now, times - 1)

  // A single payment may come as early as you like.
  const near = plan.times === 1 ? 400 : nearDays(plan.every)
  const during = <T extends { date: string }>(list: readonly T[]) => between(list, shiftDay(at(now - 1), -near), monthEnd(today))
  // Money put aside pays one that comes every month: a paluwagan, a fund you add to. For a yearly bill, or something kept
  // for one day, it's only saving up for it.
  const putAside = isLong(plan.every) || plan.times === 1 ? [] : during(book.savings)
  const payments = [...during(book.payments), ...putAside]
    .filter((s) => s.amount > 0 && pays(s) && !(plan.times === 1 && used.has(s.id)))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  // A payment is for the date it comes at most `near` days before, however late it is: until as long before the next one.
  const paidOn = (k: number) => payments.findLast((s) => plan.times === 1 || (s.date >= shiftDay(at(k), -near) && s.date < shiftDay(at(k + 1), -near)))?.date
  let last = paidOn(now) ?? paidOn(now - 1) ?? null
  let next = Math.max(now, 0) // never before the date you gave
  // One left open isn't waited for once the one after it is paid.
  if (next < times - 1 && !paidOn(next) && paidOn(next + 1)) next++
  for (let paid = paidOn(next); paid && next < times; paid = paidOn(++next)) last = paid
  const once = plan.times === 1 && last ? payments.find((s) => s.date === last) : undefined
  if (once) used.add(once.id)
  if (next < times && daysBetween(at(next), today) > LATE_DAYS) next++
  const over = next >= times
  const due = at(over ? times - 1 : next)
  // Added at your share of it: what leaves your hand is what the last ones took, with the shares of the others in it.
  const shared = payments.slice(-3).flatMap((s) => ("moved" in s && s.moved > s.amount ? [s.moved] : []))
  const whole = shared.length ? middle(shared) : 0
  return {
    key,
    name: plan.name,
    amount: plan.amount,
    ...(whole > plan.amount ? { whole } : {}),
    category: keyOf(plan),
    base: plan.category,
    every: plan.every,
    last,
    due,
    late: !over && due < today,
    paid: over || isPaid(plan.every, last, due, today),
    source: "planned",
    sure: true,
    fixed: true,
    change: null,
    times: plan.times ?? null,
    left: plan.times ? times - Math.min(next, times) : null,
    plan,
    ...own,
  }
}

type Payment = { date: string; amount: number; moved: number; spend: Spend }

/** Two payments a few days apart that come to the usual price are one: rent paid 3,000 on the 3rd and the rest on the 7th. */
function joined(all: readonly Payment[]): Payment[] {
  const price = middle(all.map((p) => p.amount))
  const out: Payment[] = []
  for (const p of all) {
    const before = out.at(-1)
    const halves = before && Math.max(before.amount, p.amount) < price * 0.8 && Math.abs(before.amount + p.amount - price) <= price * 0.05 && daysBetween(before.date, p.date) <= 10
    if (halves) out[out.length - 1] = { ...p, amount: before.amount + p.amount, moved: before.moved + p.moved }
    else out.push(p)
  }
  return out
}

/** Payments by item, oldest first, one a day. An entry dated later this month counts: its money is in the month's total. */
function paymentsByItem(spends: readonly Spend[], end: string): Map<string, Payment[]> {
  const items = new Map<string, Payment[]>()
  for (const spend of spends) {
    if (spend.date > end) break
    if (spend.amount <= 0 || MARKETS.has(spend.item)) continue
    const list = items.get(spend.item)
    const last = list?.[list.length - 1]
    if (last?.date === spend.date) {
      last.amount += spend.amount
      last.moved += spend.moved
      last.spend = spend
    } else {
      const payment = { date: spend.date, amount: spend.amount, moved: spend.moved, spend }
      if (list) list.push(payment)
      else items.set(spend.item, [payment])
    }
  }
  return items
}

/**
 * One item's payments as a bill: a sure one, one worth asking about (`sure: false`), or null.
 *
 * Dates alone can't tell a bill from a habit, so what it is decides how much they prove:
 * - **Filed under Bills, or a known biller:** any cadence, as soon as there are enough payments.
 * - **Food, groceries, transport:** never a bill by itself. A fixed price once a month or rarer is worth a question.
 * - **Anything else** (a gym, a haircut): a bill when it comes once a month or rarer. Twice a month or more is a question.
 */
function readBill(item: string, paid: readonly Payment[], today: string, answered: boolean): { bill: Bill; strength: number } | null {
  const all = joined(paid)
  const latest = all[all.length - 1]
  const { category, base } = latest.spend
  const everyday = EVERYDAY.has(base)
  const biller = isOneOf(BILLERS, item)
  const named = base === "bills" || biller
  if (all.length === 1 && !answered && (!biller || everyday)) return null

  const days = all.slice(-8).map((p) => dayNumber(p.date))
  const recent = (every: Cadence) => (every === "week" ? days : days.slice(-6))
  let best: Fit | null = null
  for (const every of Object.keys(TIMING) as Cadence[]) {
    // A bill at one price can move to another day for good: then its last three say when it comes.
    const moved = named && every === "month" && days.length > 3 && spread(all.slice(-4).map((p) => p.amount)) <= 0.075
    const found = days.length > 1 ? (fit(recent(every), every, named) ?? (moved ? fit(days.slice(-3), every) : null)) : null
    if (found && (!best || found.miss < best.miss)) best = found
  }
  // One by its name whose dates moved about isn't dropped without a word: it becomes a question, and its money stays counted.
  const lost = !best && !answered && all.length > 1
  if (lost && (!named || everyday || all.length < 4)) return null
  const { every, due } = best ?? guess(days, item)
  const { days: step, off, least } = TIMING[every]
  if (lost && !isLong(every)) return null
  if (daysBetween(latest.date, today) > step * 1.5 + off) return null

  const amounts = all.slice(-6).map((p) => p.amount)
  const prices = amounts.slice(-3)
  const [a, b] = prices.slice(-2)
  const fixed = all.length > 1 && (spread(prices) <= 0.075 || (prices.length === 3 && Math.abs(b - a) <= a * 0.01))
  // Two equal payments before the last one make a price, whatever was paid this time.
  const priced = prices.length === 3 && same(prices[0], prices[1])
  if (!answered && !fixed && !priced && spread(prices) > (every === "week" || every === "fortnight" ? 0.25 : 0.4)) return null

  const change = changeIn(amounts)
  const price = change ? change.to : middle(prices)
  const whole = change ? latest.moved : middle(all.slice(-3).map((p) => p.moved))
  const count = recent(every).length
  const long = isLong(every)
  // Without a bill's name, two buys a year apart are chance, and a price that moves needs one payment more.
  const enough = named ? count >= least : long && !everyday && count >= Math.max(3, least + (fixed ? 0 : 1))
  const sure = answered || (enough && !lost)
  if (!sure && all.length > 1) {
    const ask = named ? count >= (long ? 2 : least - 1) : fixed && (long || !everyday) && count >= (long && !everyday ? 2 : least)
    if (!ask) return null
  }
  const bill: Bill = {
    key: item,
    name: itemName(item),
    // After a new price the last payment says more than the ones before it.
    amount: price,
    ...(whole > price ? { whole } : {}),
    category,
    base,
    every,
    last: latest.date,
    due,
    late: due < today,
    paid: isPaid(every, latest.date, due, today),
    source: "found",
    sure,
    fixed,
    change,
    times: null,
    left: null,
  }
  return { bill, strength: (named ? 10 : 0) + count + (fixed ? 0.5 : 0) }
}

/**
 * Your answer about an item. It's kept under the name the item had then, and one new short note can rename an item for
 * every entry ("gym monthly fee" becomes "gym"), so the payments' own notes are looked up too.
 */
function answerFor(data: Data, item: string, payments: readonly Payment[]) {
  const answers = data.bills
  if (!answers) return null
  const name = [item, ...payments.map((p) => nameWords(p.spend.note).join(" "))].find((n) => Object.hasOwn(answers, n))
  return name === undefined ? null : answers[name]
}

const looked = new WeakMap<Data, { today: string; bills: Bill[] }>()

/** Every item that looks like a bill and isn't one you added or turned down, strongest first. Remembered for the day. */
function look(data: Data, plans: readonly Bill[], today: string): Bill[] {
  const known = looked.get(data)
  if (known?.today === today) return known.bills
  const paysPlan = plans.map(paymentOf)
  const found: { bill: Bill; strength: number }[] = []
  for (const [item, payments] of paymentsByItem(bookOf(data.entries).payments, monthEnd(today))) {
    const answer = answerFor(data, item, payments)
    const read = answer === "not" ? null : readBill(item, payments, today, answer === "bill")
    if (read && !paysPlan.some((pays) => pays(payments[payments.length - 1].spend))) found.push(read)
  }
  const bills = found.sort((a, b) => b.strength - a.strength || b.bill.amount - a.bill.amount).map((f) => f.bill)
  looked.set(data, { today, bills })
  return bills
}

function plansOf(data: Data, today: string): Bill[] {
  const used = new Set<string>()
  return [...(data.planned ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).map((p) => planned(p, bookOf(data.entries), today, used))
}

/** What you added that has been paid to its end. Its payments were owed in their months, whoever looks back at those. */
export const endedBills = (data: Data, today: string): Bill[] => plansOf(data, today).filter((b) => b.left === 0)

/**
 * Tells a payment of an installment you added, also of one that's over. There are as many as dates have been settled, and
 * they're the ones closest to its price: whatever else you buy from the same shop isn't owed to anyone.
 */
export function installmentPaid(data: Data, today: string): (spend: Spend) => boolean {
  const book = bookOf(data.entries)
  const key = (s: Spend) => `${s.id} ${s.note}`
  const paid = new Set<string>()
  for (const plan of data.planned ?? []) {
    if (!plan.times || plan.times === 1) continue
    const bill = planned(plan, book, today, new Set())
    const pays = paymentOf(bill)
    const first = shiftDay(plan.from, -nearDays(plan.every))
    const off = (s: Spend) => Math.min(...[s.amount, s.moved].map((n) => Math.abs(n - plan.amount)))
    const theirs = book.payments.filter((s) => s.date >= first && pays(s)).sort((a, b) => off(a) - off(b))
    for (const s of theirs.slice(0, plan.times - bill.left!)) paid.add(key(s))
  }
  return (s) => paid.has(key(s))
}

/** Something typed for a day that hasn't come: a bill with one payment, named after its note. */
export function keptFor(data: Data, draft: Pick<Entry, "note" | "amount" | "category" | "own">, date: string, id: string, at: number): PlannedBill {
  const taken = new Set((data.planned ?? []).map((p) => fold(p.name.trim())))
  let name = draft.note
  for (let n = 2; taken.has(fold(name)); n++) name = `${draft.note} ${n}`
  return { id, name, amount: draft.amount, category: draft.category as ExpenseId, ...(draft.own ? { own: draft.own } : {}), every: "month", from: date, times: 1, at }
}

/** The bill you already have that something typed for a day ahead would count a second time. */
export function alreadyDue(data: Data, { note, amount, category }: Pick<Entry, "note" | "amount" | "category">, date: string, today: string): Bill | undefined {
  // The item it would get as an entry, which is what a found bill goes by: "meralco bill" is Meralco.
  const spend = { item: itemKeys([...data.entries, { note, category }]).at(-1)!, note, amount, date, at: Infinity, base: category as ExpenseId }
  // Two things kept for two days are two things, however alike.
  return billsOf(data, today).find((b) => b.left !== 0 && Math.abs(daysBetween(b.due, date)) <= (b.since === undefined ? nearDays(b.every) : 0) && paymentOf(b)(spend))
}

/**
 * A planned bill that an entry of exactly its amount may have paid under a name Tally doesn't connect with it. Worth
 * asking about: until it's settled, the money is set aside a second time.
 */
export function mayHavePaid(data: Data, entry: Entry, today: string): { plan: PlannedBill; item: string } | undefined {
  const spend = bookOf(data.entries).payments.find((s) => s.id === entry.id)
  if (!spend || spend.base !== "bills" || !spend.whole) return
  const bills = billsOf(data, today)
  if (bills.some((b) => paymentOf(b)(spend))) return
  const bill = bills.find((b) => b.source === "planned" && !b.paid && b.amount === spend.amount && Math.abs(daysBetween(b.due, spend.date)) <= nearDays(b.every))
  return bill?.plan && { plan: bill.plan, item: spend.item }
}

/** Your bills, soonest due first: the ones you added, and the ones the entries are sure about. A finished one stays for its last month. */
export function billsOf(data: Data, today: string): Bill[] {
  const plans = plansOf(data, today)
  const here = plans.filter((b) => b.left !== 0 || monthOf(b.last && b.last > b.due ? b.last : b.due) >= monthOf(today))
  return [...here, ...look(data, plans, today).filter((b) => b.sure)].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : b.amount - a.amount))
}

/** Tells one bill from another: two you added can share a name. */
export const billId = (b: Bill) => b.plan?.id ?? b.key

/** What each takes in a month, a weekly one four times and a third. One with a single payment isn't something a month costs. */
export const aMonth = (bills: readonly Bill[]) => bills.filter((b) => b.left !== 0 && b.times !== 1).map((bill) => ({ bill, amount: (bill.amount * PER_YEAR[bill.every]) / 12 }))

/** What Tally found by itself, sure or not. */
export const foundBills = (data: Data, today: string): Bill[] => look(data, plansOf(data, today), today)

/** Up to three items worth asking about, strongest first. Your answer goes in `data.bills`, and it's never asked again. */
export const maybeBills = (data: Data, today: string): Bill[] =>
  foundBills(data, today)
    .filter((b) => !b.sure)
    .slice(0, 3)

/**
 * Bills Tally has only seen once or twice, filed under Bills and expected about now. They're counted in what a month will
 * come to, because leaving out the rent is worse than guessing it. Five days after its date one is dropped: whoever forgot
 * to log it paid it.
 */
export const likelyBills = (data: Data, today: string): Bill[] => look(data, plansOf(data, today), today).filter((b) => !b.sure && b.base === "bills" && b.due >= shiftDay(today, -5))

/**
 * One payment to come. `amount` is your share of it and `hand` is what leaves your hand, both less what the bill's own goal
 * pays (`held`). The bill's whole price is `bill.amount`.
 */
export type Due = { bill: Bill; date: string; amount: number; hand: number; held: number }

/** Payments soonest first, with what goals hold for them taken off, each peso once. */
function payable(list: readonly { bill: Bill; date: string }[]): Due[] {
  const left = new Map<string, number>()
  return [...list]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.bill.amount - a.bill.amount))
    .map(({ bill, date }) => {
      const { amount, whole = amount, pot } = bill
      const held = pot ? Math.min(left.get(pot.goal.id) ?? pot.holds, whole) : 0
      if (pot) left.set(pot.goal.id, (left.get(pot.goal.id) ?? pot.holds) - held)
      const kept = pot?.by && monthOf(pot.by) <= monthOf(date) ? pot.kept : 0
      // Savings pay for the shares of others first, as in the Book.
      return { bill, date, amount: Math.max(0, Math.min(amount, whole - held - kept)), hand: whole - held, held }
    })
}

/** Every payment from today to `end`. A date that has passed unpaid is due today, once. */
export function dueBetween(bills: readonly Bill[], today: string, end: string): Due[] {
  const list: { bill: Bill; date: string }[] = []
  for (const bill of bills) {
    let left = bill.left ?? Infinity
    const owe = (date: string) => left-- > 0 && list.push({ bill, date })
    if (bill.due <= today) owe(today)
    for (let k = 0, date = bill.due; date <= end; date = dateAt(bill.every, bill.due, ++k)) if (date > today) owe(date)
  }
  return payable(list)
}

/**
 * The goal a bill is paid from: the one its last two payments came out of, or its only one, and else the one with its name.
 * Out of an emergency fund once doesn't make it that fund's bill. The last word says what a bill is: "Car" isn't the goal
 * for "Car insurance", and "Insurance" is.
 */
function goalFor(bill: Bill, data: Data, open: readonly SavingGoal[]): SavingGoal | undefined {
  const { payments, savings } = bookOf(data.entries)
  const from = new Map(savings.flatMap((m) => (m.paid && m.goal ? [[m.id, m.goal]] : [])))
  if (from.size) {
    const paid = [...new Set(payments.filter(paymentOf(bill)).map((s) => s.id))].slice(-2)
    const own = paid.length && paid.every((id) => from.get(id) === from.get(paid[0])) && open.find((g) => g.id === from.get(paid[0]))
    if (own) return own
  }
  const kind = wordsOf(bill.name).at(-1)
  const id = goalNamed(bill.name, open.filter((g) => wordsOf(g.name).some((w) => w === kind))) // prettier-ignore
  return open.find((g) => g.id === id)
}

/**
 * The bills money has to be kept for: yours, and the likely ones (those aren't `sure`), each with the goal it's paid from.
 * Today, the budget, the forecast and every answer about money lasting go by these, so they can't disagree.
 */
export function comingBills(data: Data, today: string): Bill[] {
  const bills = [...billsOf(data, today), ...likelyBills(data, today)]
  const open = (data.goals ?? []).filter((g) => !g.done)
  if (!open.length || !bills.length) return bills
  const { goals, total: all } = savingsOf(data, today)
  return bills.map((bill) => {
    const goal = goalFor(bill, data, open)
    if (!goal) return bill
    const { saved, by, left } = goals.find((g) => g.goal.id === goal.id)!
    // Goals can say they hold more than there is. A date that has passed keeps nothing back any more.
    const kept = goal.first && by && by >= `${monthOf(today)}-01` ? left : 0
    return { ...bill, pot: { goal, holds: Math.max(0, Math.min(all, saved)), kept, by } }
  })
}

/** What to call bills that take `due` in all: "likely bills" while Tally isn't sure of any of them. */
export const billWord = (due: number, likely: number) => (due === likely ? "likely bills" : "bills")

/** Every payment still to come this month. */
export const dueThisMonth = (bills: readonly Bill[], today: string): Due[] => dueBetween(bills, today, monthEnd(today))

/** Every payment that falls in a later month. Payments due before it count as made, so an installment stops when it should. */
export function dueIn(bills: readonly Bill[], month: string): Due[] {
  const list: { bill: Bill; date: string }[] = []
  for (const bill of bills) {
    let left = bill.left ?? Infinity
    for (let k = 0, date = bill.due; left > 0 && monthOf(date) <= month; date = dateAt(bill.every, bill.due, ++k), left--) list.push({ bill, date })
  }
  return payable(list).filter((d) => monthOf(d.date) === month)
}

export const dueTotal = (bills: readonly Bill[], today: string): number => total(dueThisMonth(bills, today))
