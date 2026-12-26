// Finding an entry again: "grab last month", "over 500", "medicine". The typed text is read into words, amounts, dates
// and categories, and all of them have to match. Everything slow is done once per notebook, in the index, so a keystroke
// only walks short lists.
import { between, bookOf } from "./book.ts"
import { BUILT_IN, keyOf, type Categories } from "./categories.ts"
import { dayInMonth, dayOf, daysBetween, isRealDay, monthName, monthOf, shiftDay, shiftMonth, shortDate, weekday } from "./dates.ts"
import { capitalize, count, formatPeso } from "./format.ts"
import { itemName } from "./items.ts"
import { fromSavings, isLoan, isRefund, isSaving, mine, paidOfMine, spending, type Entry, type SavingGoal } from "./model.ts"
import { parseAmount } from "./line/amounts.ts"
import { isShared, peopleOf } from "./people.ts"
import { DAY_NAMES, dayOfWeek, isMonthName, readDate } from "./line/when.ts"
import { KNOWN, alsoCalled, canonical, fold, wordSet, wordsOf } from "./words.ts"

/** One filter. Amounts are centavos and dates are days, both ends included. */
export type Token =
  | { kind: "category"; category: string }
  | { kind: "amount"; min: number; max: number; label: string }
  | { kind: "date"; from: string; to: string; label: string }
  | { kind: "person"; name: string }
  | { kind: "weekday"; days: readonly number[]; label: string }
  | { kind: "type"; type: "refund" | "shared" | "split" | "drawn" }

/**
 * An entry that was found, and what of it counts: your own share, or only the part of a split receipt that matched.
 * Below zero for a refund and for money taken out of savings, as in the Book. For a loan or a payback it's the amount
 * that moved. `part` names the category when a single part matched.
 */
export type Hit = { entry: Entry; amount: number; part: string | null }

/**
 * `corrected` is the text that was really searched, when a misspelt word had to be replaced. `ignored` are the words left
 * out of it, because nothing in the notebook has them and the rest was enough to go on. `paid` is what savings covered of
 * `spent`: bought all the same, and not out of any month's budget.
 */
export type Result = Totals & { hits: Hit[]; paid: number; corrected: string | null; ignored: string[]; order: Order | null; owed: Owed[] }
/** Someone asked about by "ana owes": above zero they owe you, below zero you owe them. */
export type Owed = { key: string; name: string; balance: number }
/** What hits come to. `average` is for one purchase, so money back stays out of it. */
export type Totals = { spent: number; income: number; saved: number; average: number }
/** By amount, when that's what was asked: "biggest", "cheapest lunch". */
export type Order = "big" | "small"

/** Picking one adds `token` to the filters, when it has one, and leaves `text` in the box (nothing when it's missing). */
export type Suggestion = { id: string; label: string; detail?: string; token?: Token; text?: string }

// What a row is, one bit each.
const INCOME = 1 << 0
const SAVED = 1 << 1
const REFUND = 1 << 2
const SHARED = 1 << 3
const SPLIT = 1 << 4
const LENT = 1 << 5
const BORROWED = 1 << 6
const LOAN = 1 << 7
const DRAWN = 1 << 8
const BACK = 1 << 9 // money that was owed

const TYPES = {
  drawn: { flag: DRAWN, label: "From savings" },
  refund: { flag: REFUND, label: "Money back" },
  shared: { flag: SHARED, label: "Shared" },
  split: { flag: SPLIT, label: "Split" },
} as const

/** Words that all say the same, separated by commas. */
const each = <T>(said: string, means: T) => said.split(/,\s+/).map((word): [string, T] => [word, means])

/** Who owes, when that's asked: the others, you, or either of you. */
type Owes = "them" | "you" | "either"
type Said = { flags: number; type?: keyof typeof TYPES; owes?: Owes }
/** The same said in a search. A bill split with friends is a split too, and lent and borrowed have no filter of their own. */
const TYPE_WORDS = new Map<string, Said>([
  ...each<Said>("refund, refunds, refunded, money back, cashback, cash back, returned, binalik", { flags: REFUND, type: "refund" }),
  ...each<Said>("shared, share, hati, kahati", { flags: SHARED, type: "shared" }),
  ["split", { flags: SPLIT | SHARED, type: "split" }],
  ...each<Said>("lent, lend, lending, loaned, pautang, nagpautang, pinautang, pinahiram, nagpahiram", { flags: LENT }),
  ...each<Said>("borrowed, borrow, hiniram, nanghiram, umutang, nangutang, inutang", { flags: BORROWED }),
  ...each<Said>("loan, loans", { flags: LENT | BORROWED }),
  ...each<Said>("paid back, paid me back, pay back, pay me back, repaid", { flags: BACK, owes: "either" }),
  ...each<Said>("owe, owes, owed, owing, utang, debt, debts, may utang", { flags: 0, owes: "either" }),
  ...each<Said>("owes me, owe me, owed me, who owes, owed to me, sino may utang, sino ang may utang, utang sakin, utang sa akin, may utang sakin, may utang sa akin", { flags: 0, owes: "them" }),
  ...each<Said>("i owe, i still owe, utang ko, kanino ako may utang, my debt, my debts, may utang ako, may utang ba ako", { flags: 0, owes: "you" }),
  ...each<Said>("from savings, from my savings, paid from savings, used savings, kuha sa ipon, galing sa ipon", { flags: DRAWN, type: "drawn" }),
])
/** What puts the list in another order than the newest first. */
const ORDER_WORDS = new Map<string, Order>([
  ...each<Order>("biggest, largest, highest, priciest, most expensive, the most, most, top expenses, top spending, pinakamahal, pinakamalaki, pinakamalaking", "big"),
  ...each<Order>("smallest, lowest, cheapest, least expensive, the least, pinakamura, pinakamurang, pinakamaliit", "small"),
])
/** Other names for a category than the start of its own. */
const CATEGORY_WORDS = new Map([
  ...each("save, saved, ipon, naipon, inipon", "savings"),
  ...each("earn, earned, earning, earnings, kita, kinita, did i make, i made", "income"),
  ...each("foods, pagkain", "food"),
  ...each("transportation, commute, ride, rides", "transport"),
  ...each("utilities, bayarin", "bills"),
  ...each("medical", "health"),
  ...each("entertainment", "leisure"),
])

const DAY_NAME = new RegExp(`^(?:${DAY_NAMES})s?$`)
/** The days of the week a word means, as a filter. "Linggo" is left out: it's a week as often. */
function readWeekday(word: string): { days: readonly number[]; label: string } | null {
  if (/^weekends?$/.test(word)) return { days: [0, 6], label: "Weekends" }
  if (/^weekdays?$/.test(word)) return { days: [1, 2, 3, 4, 5], label: "Weekdays" }
  return DAY_NAME.test(word) ? { days: [dayOfWeek(word)], label: capitalize(word.replace(/days?$/, "days")) } : null
}

/** What a small word says when nothing else in the question does: "what did i eat yesterday" is food, "what did i buy" isn't pay. */
type Hint = "food" | "spent"
/**
 * The small words of a question: "how much did I spend on grab", "kailan ako huling nag jollibee". Beside a word that says
 * more, or a date, they aren't looked for. "Last" and "what" were taken for a misspelt laptop and Watsons before.
 */
const SMALL = new Map<string, Hint | "nothing">([
  ...each(
    `how, much, many, often, long, did, do, does, done, have, has, had, am, is, are, was, were, been, i, im, ive, we, our, us, my, me, mine, you, your, the, a, an, this, that, these, those, it, its, there, of, on,
in, at, to, for, from, with, by, out, as, and, or, so, any, anything, something, some, all, every, everything, each, total, sum, overall, altogether, average, per, monthly, weekly, daily, usually, about, around, only, just,
ever, even, still, yet, again, please, pls, show, list, find, see, look, give, tell, get, got, getting, make, made, use, used, take, took, taken, visit, visited, what, whats, when, where, which, who, whose, why, time, times,
last, latest, recent, recently, previous, first, thing, things, stuff, item, items, money, price, due, left, happened, magkano, ilan, ilang, beses, ang, yung, ung, iyong, iyon, yun, yon, ito, nito, ng, nang, sa, mga, ko, ako, akin, kong,
akong, aking, sakin, natin, namin, kami, tayo, mo, ni, nina, si, sina, kay, kina, ba, na, pa, po, lang, lamang, din, rin, daw, raw, pala, nga, o, saka, tsaka, pati, para, kasama, lahat, kailan, kelan, kanino, ano, anong, saan,
san, nasaan, nasan, sino, alin, paano, huling, huli, pinakahuling, nung, noong, nitong, tuwing, kada, nag, sumakay, pera`,
    "nothing" as const
  ),
  ...each("eat, ate, eaten, eating, kumain, kinain", "food" as const),
  ...each(
    `spend, spends, spent, spending, expense, expenses, purchase, purchases, purchased, buy, buys, buying, bought, cost, costs, pay, pays, paid, paying, go, goes, going, gone, went, gastos, ginastos, nagastos, gumastos, naubos,
binili, nabili, bumili, bayad, nagbayad, binayaran, nabayaran, punta, pumunta, napunta, nagpunta`,
    "spent" as const
  ),
])
/** Small in a question of its own, and about what's owed beside a name: "did ana pay", "nagbayad na ba si carlo". */
const PAYS = wordSet("pay pays paid bayad nagbayad")
/** The same in more than one word. */
const SMALL_PHRASE = /^(?:most recent(?:ly)?|so far|(?:per|every|each|a|kada) (?:day|week|month|year|araw|linggo|buwan|taon))$/
/** Small beside a word that says more, but not beside only a date: "that shopee order". */
const ASIDE = wordSet("order orders receipt receipts")
/** Between two things, either is meant when nothing is both: "grab and jeep". */
const LINKS = new Map([...each("and, saka, tsaka, pati", "and" as const), ...each("or, o", "or" as const)])

const PERIODS = ["today", "yesterday", "this week", "last week", "this weekend", "last weekend", "this month", "last month", "last 30 days"]

/** What an amount can have before or after it, and what that makes of it. */
type Way = "over" | "least" | "under" | "most" | "around" | "exact"
const WAYS = new Map<string, Way>([
  ...each<Way>(">, over, above, more than, bigger than, higher than, greater than, larger than, lampas, lampas sa, mahigit, mahigit sa, higit, higit sa", "over"),
  ...each<Way>(">=, +, at least, no less than, not less than, min, minimum, or more, or over, or above, and up, and over, and above, pataas", "least"),
  ...each<Way>("<, under, below, less than, fewer than, smaller than, lower than, cheaper than, wala pang, mas mababa sa", "under"),
  ...each<Way>("<=, at most, up to, no more than, not more than, max, maximum, hanggang, hindi lalampas ng, hindi lalampas sa, or less, or under, or below, and below, and under, pababa", "most"),
  ...each<Way>("~, around, about, approx, approximately, roughly, nearly, almost, close to, somewhere around, something like, more or less, mga, nasa, halos, ish, or so, something", "around"),
  ...each<Way>("exactly, exact, worth", "exact"),
])

/** What a phrase starts with. Half typed at the end of the text, it isn't a word to look for yet. */
const OPENINGS = [
  ...PERIODS,
  ...ORDER_WORDS.keys(),
  ...TYPE_WORDS.keys(),
  ...WAYS.keys(),
  "before",
  "since",
  "after",
  "until",
  "between",
  ...["linggo", "buwan", "taon"].flatMap((t) => [`ngayong ${t}`, `nakaraang ${t}`]),
]
const MONTHS_IN_TAGALOG = "enero pebrero marso abril mayo hunyo hulyo agosto setyembre oktubre nobyembre disyembre".split(" ")
/** Alone, "mayo" is the start of mayonnaise. */
const TAGALOG_MONTH = new RegExp(`(?!^mayo$)\\b(?:${MONTHS_IN_TAGALOG.join("|")})\\b`)
/** Other ways to say a date, in the words the patterns below know. "Ngayong taon" is this year, and "noong isang buwan" is last month. */
const CALLED: [RegExp, string][] = [
  [/^(?:month of|buwan ng) /, ""],
  [/^(?:(?:ngayong|itong|nitong|buong|whole) (?!nakaraang)|(?:for|of) the (?=week|month|year))/, "this "],
  [/^(?:(?:n(?:oo|u)ng |nitong )?(?:nakaraang|huling) |n(?:oo|u)ng isang |(?:n(?:oo|u)ng|past|over the) (?=weekend))/, "last "],
  // "Nung linggo" is last Sunday.
  [/(?<!^n(?:oo|u)ng) linggo$/, " week"],
  [/ buwan$/, " month"],
  [/ taon$/, " year"],
  [/ araw$/, " day"],
  [/^(yesterday|kahapon) (?:ng )?(?:morning|afternoon|evening|night|umaga|tanghali|hapon|gabi)$/, "$1"],
  [/^(?:tonight|kanina(?:ng \w+)?|this (?:day|morning|afternoon|evening|umaga|hapon|gabi))$/, "today"],
]
const NUMBERS = new Map([...each("a, an, one, isang", 1), ...each("two, dalawang, couple, couple of", 2), ...each("three, few, tatlong", 3), ["four", 4], ["five", 5], ["six", 6]])
const NUMBER = `[1-9]\\d{0,2}|${[...NUMBERS.keys()].reverse().join("|")}`
/** "2 weeks ago", and "last 2 weeks", which are the days up to today. */
const AGO = new RegExp(`^(${NUMBER}) (day|week|weekend|month|year)s? ago$`)
const PAST = new RegExp(`^(?:last|past) (?:(${NUMBER}) )?(day|week|month|year)s?$`)
/** A part of a month, from one day to another: "early november", "first week of december". */
const PARTS: [said: RegExp, from: number, to: number][] = [
  [/^(?:early|(?:start|beginning) of) /, 1, 10],
  [/^(?:mid|middle of) /, 11, 20],
  [/^(?:late|end of|katapusan ng) /, 21, 31],
  [/^(?:first|1st|unang) (?:week of|linggo ng) /, 1, 7],
  [/^(?:second|2nd) week of /, 8, 14],
  [/^(?:third|3rd) week of /, 15, 21],
  [/^(?:fourth|4th) week of /, 22, 28],
  [/^(?:last|huling) (?:week of|linggo ng) /, 24, 31],
]

/** The words of a text, with each emoji as a word of its own. */
const terms = (text: string) => [...wordsOf(text), ...(text.match(/\p{Extended_Pictographic}/gu) ?? [])]

// ---- Reading what was typed

type Period = { from: string; to: string; label: string }

const wholeMonth = (month: string): Period => ({ from: `${month}-01`, to: dayInMonth(month, 31), label: `${monthName(month)} ${month.slice(0, 4)}` })
const wholeYear = (year: number): Period => ({ from: `${year}-01-01`, to: `${year}-12-31`, label: `${year}` })
/** "3 Oct", with the year when it isn't this one. */
const dayText = (date: string, today: string) => (date.slice(0, 4) === today.slice(0, 4) ? shortDate(date) : `${shortDate(date)} ${date.slice(0, 4)}`)
const oneDay = (date: string, today: string): Period => ({ from: date, to: date, label: date === today ? "Today" : date === shiftDay(today, -1) ? "Yesterday" : dayText(date, today) })

/** The day, week, weekend, month or year that was `back` ago: 0 is the one it is now, and -1 the next. */
function unitAgo(unit: string, back: number, today: string): { from: string; to: string; label?: string } {
  if (unit === "month") return wholeMonth(shiftMonth(monthOf(today), -back))
  if (unit === "year") return wholeYear(Number(today.slice(0, 4)) - back)
  if (unit === "day") return oneDay(shiftDay(today, -back), today)
  // "This weekend" and "last weekend" are the same one from Monday to Friday: the last there was.
  const isNow = unit === "week" || weekday(today) % 6 === 0 || back < 1
  const sunday = shiftDay(today, -weekday(today) - 7 * (isNow ? back : back - 1))
  if (unit === "week") return { from: sunday, to: shiftDay(sunday, 6) }
  const saturday = shiftDay(sunday, weekday(today) === 6 ? 6 : -1)
  return { from: saturday, to: shiftDay(saturday, 1) }
}

/** "last week", "october", "oct 2026", "oct 3", "2026", "last 30 days", "2 weeks ago", "kahapon". A month or a day is the latest one that isn't ahead. */
function readPeriod(phrase: string, today: string): Period | null {
  const thisYear = Number(today.slice(0, 4))
  const text = CALLED.reduce(
    (t, [said, means]) => t.replace(said, means),
    phrase.replace(TAGALOG_MONTH, (name) => monthName(shiftMonth("2000-01", MONTHS_IN_TAGALOG.indexOf(name))).toLowerCase())
  ).replace(/(?<=\S )(last|this) year$|^(last|this) year(?= \S)/, (which) => `${thisYear - Number(which === "last year")}`) // "november last year"
  if (isRealDay(text)) return oneDay(text, today)
  const label = () => capitalize(text)
  if (text === "day before yesterday") return oneDay(shiftDay(today, -2), today)
  // "Noong isang araw" is the other day, and nobody means that to the day.
  if (text === "other day" || text === "last day") return { from: shiftDay(today, -6), to: today, label: "Last 7 days" }
  const [, dayOnly] = /^(?:on the|n(?:oo|u)ng) (\d\d?)(?:st|nd|rd|th)?$/.exec(text) ?? []
  if (dayOnly) {
    const days = [0, 1, 2].map((back) => `${shiftMonth(monthOf(today), -back)}-${dayOnly.padStart(2, "0")}`)
    const day = days.find((d) => isRealDay(d) && d <= today)
    return day ? oneDay(day, today) : null
  }
  const near = /^(next|this|last) (week|weekend|month|year)$/.exec(text)
  if (near) return { ...unitAgo(near[2], ["next", "this", "last"].indexOf(near[1]) - 1, today), label: label() }
  const countOf = (said = "a") => NUMBERS.get(said) ?? Number(said)
  const ago = AGO.exec(text)
  if (ago) return { label: label(), ...unitAgo(ago[2], countOf(ago[1]), today) }
  const past = PAST.exec(text)
  if (past) {
    const n = countOf(past[1])
    const months = past[2] === "month" ? n : past[2] === "year" ? 12 * n : 0
    const before = months ? dayInMonth(shiftMonth(monthOf(today), -months), dayOf(today)) : shiftDay(today, past[2] === "week" ? -7 * n : -n)
    return { from: shiftDay(before, 1), to: today, label: label() }
  }
  const part = PARTS.find(([said]) => said.test(text))
  if (part) {
    const whole = readPeriod(text.replace(part[0], ""), today)
    const month = whole && monthIn(whole)
    return month ? { from: dayInMonth(month, part[1]), to: dayInMonth(month, part[2]), label: `${capitalize(part[0].exec(text)![0])}${monthName(month)}` } : null
  }
  const named = /^(this|last) ([a-z]+)$/.exec(text)
  if (named && isMonthName(named[2])) {
    const month = monthOf(readDate(`${named[2]} 1`, today)!)
    // In December, "last december" is the one a year ago.
    return wholeMonth(named[1] === "last" && month === monthOf(today) ? shiftMonth(month, -12) : month)
  }
  // Only a year the notebook could be about: 2000 is far more often an amount.
  if (/^20\d\d$/.test(text)) return Number(text) >= thisYear - 10 && Number(text) <= thisYear + 1 ? wholeYear(Number(text)) : null
  // With a year, a month or a day is read as if it were that year's last day.
  const dated = /^(?:(.+) (20\d\d)|(20\d\d) (.+))$/.exec(text)
  const [said, year] = dated ? [dated[1] ?? dated[4], dated[2] ?? dated[3]] : [text, ""]
  const asOf = year ? `${year}-12-31` : today
  if (/^[a-z]+$/.test(said)) {
    const first = readDate(`${said} 1`, asOf)
    if (first) return wholeMonth(monthOf(first))
  }
  if (year && !/^(?=.*\d)\S+(?: \S+)?$/.test(said)) return null
  const day = readDate(said, asOf)
  return day?.startsWith(year) ? oneDay(day, today) : null
}
/** The month a filter is for, when it's a whole one. */
export const monthIn = ({ from, to }: Pick<Period, "from" | "to">): string | null => (from.endsWith("-01") && to === dayInMonth(monthOf(from), 31) ? monthOf(from) : null)

/** "before december", "since dec 10", "after dec 20", "dec 20 onwards": a period with one end open. */
const OPEN = /^(before|bago|until|up to|hanggang|since|mula|simula|after) (.+)$/
const [EARLIEST, LATEST] = ["1970-01-01", "2999-12-31"]
function openPeriod(phrase: string, today: string): Period | null {
  const [, way, said] = OPEN.exec(phrase.replace(/^(?:from )?(.+) (?:onwards?|pataas|(?:and )?up)$/, "since $1")) ?? []
  // "Since monday" is since the last one.
  const p = said ? (readPeriod(said, today) ?? readPeriod(`last ${said}`, today)) : null
  if (!p) return null
  if (/^(?:before|bago)$/.test(way)) return { from: EARLIEST, to: shiftDay(p.from, -1), label: `Before ${dayText(p.from, today)}` }
  if (/^(?:until|up to|hanggang)$/.test(way)) return { from: EARLIEST, to: p.to, label: `Until ${dayText(p.to, today)}` }
  return way === "after" ? { from: shiftDay(p.to, 1), to: LATEST, label: `After ${dayText(p.to, today)}` } : { from: p.from, to: LATEST, label: `Since ${dayText(p.from, today)}` }
}
/** "Between 100 and 200" and "from dec 10 to now", as a range is written. */
const asRange = (phrase: string) => phrase.replace(/^between (.+) (?:and|to|at) (.+)$/, "$1 to $2").replace(/^from /, "").replace(/ (?:now|present)$/, " today") // prettier-ignore

const RANGE = /^(.+?)(?: (?:to|until|till|-|hanggang) |(?<=\w)-(?=\w))(.+)$/

/** A period, or two with everything between them: "oct 3 to oct 10", "oct 3-10", "october to december". */
function readDates(phrase: string, today: string): Period | null {
  const open = openPeriod(phrase, today)
  if (open) return open
  const text = asRange(phrase)
  const range = isRealDay(text) ? null : RANGE.exec(text)
  if (!range) return readPeriod(text, today)
  // The month may be said once: "oct 3 to 10", "3 to 10 oct".
  const borrow = (side: string, other: string) => (/^\d{1,2}$/.test(side) ? other.replace(/\d{1,2}/, side) : side)
  const first = readPeriod(borrow(range[1], range[2]), today)
  const last = first && readPeriod(borrow(range[2], range[1]), today)
  if (!last) return null
  let { from } = first
  let { to } = last
  if (from > to) {
    // "dec 20 to jan 5" starts the year before. "oct 10 to oct 3" is only the wrong way round. The shorter one is meant.
    const yearBefore = `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`
    if (yearBefore <= to && daysBetween(yearBefore, to) < daysBetween(last.from, first.to)) from = yearBefore
    else [from, to] = [last.from, first.to]
  }
  return { from, to, label: `${dayText(from, today)} to ${dayText(to, today)}` }
}

type AmountToken = Extract<Token, { kind: "amount" }>
const amountToken = (min: number, max: number, label: string): AmountToken => ({ kind: "amount", min, max, label })
const exactly = (n: number) => amountToken(n, n, `Exactly ${formatPeso(n)}`)
const over = (n: number) => amountToken(n + 1, Number.MAX_SAFE_INTEGER, `Over ${formatPeso(n)}`)
const under = (n: number) => amountToken(1, n - 1, `Under ${formatPeso(n)}`)

const AMOUNT = /^(?:(\D+?) ?)??([₱p]?\d[\d.,]*k?)(?:[ -]?(\D+))?$/
/** "245", "over 500", "<200", "500 or more", "around 1500", "1500ish", "500-1000", "500 to 1000". */
function readAmount(phrase: string): AmountToken | null {
  if (!/\d/.test(phrase)) return null
  const text = asRange(phrase.replace(/ (?:pesos?|piso|php)(?= |$)/, ""))
  const [, before, said, after] = AMOUNT.exec(text) ?? []
  const ways = [before, after].flatMap((w) => (w ? [WAYS.get(w)] : []))
  if (said && ways.length && !ways.includes(undefined)) {
    const n = parseAmount(said)
    if (n === null) return null
    if (ways[0] === "over") return over(n)
    if (ways[0] === "under") return under(n)
    if (ways[0] === "least") return amountToken(n, Number.MAX_SAFE_INTEGER, `${formatPeso(n)} or more`)
    if (ways[0] === "most") return amountToken(1, n, `${formatPeso(n)} or less`)
    // Nobody remembers it closer than this: ₱1,382 was "around 1500".
    return ways[0] === "exact" ? exactly(n) : amountToken(Math.round(n * 0.85), Math.round(n * 1.15), `Around ${formatPeso(n)}`)
  }
  const [a, b = a] = (RANGE.exec(text)?.slice(1) ?? [text]).map(parseAmount)
  if (a === null || b === null) return null
  return a === b ? exactly(a) : amountToken(Math.min(a, b), Math.max(a, b), `${formatPeso(Math.min(a, b))} to ${formatPeso(Math.max(a, b))}`)
}

/**
 * One thing the text asks for. With only a `word`, the notes must have it. With only a `token`, it's a filter. With both,
 * `either` says that both kinds of match count, and without it the word wins if the notebook uses it (see `isWord`).
 * `small` is a word that only makes it a question, with what it hints at.
 */
type Clause = { at: number; end: number; word?: string; token?: Token; flags?: number; owes?: Owes; either?: boolean; unfinished?: boolean; order?: Order; small?: Hint | "nothing" }
type Found = Omit<Clause, "at" | "end">

function readPhrase(phrase: string, today: string, names: Names): Found | null {
  const word = phrase.includes(" ") ? undefined : phrase.replace(/^[^\p{L}\p{N}]+/u, "")
  if (SMALL.has(word ?? "") && !names.some((n) => n.name === word)) return { word, small: SMALL.get(word!), ...(PAYS.has(word!) && { owes: "either" }) }
  const dates = readDates(phrase, today)
  if (dates) return { token: { kind: "date", ...dates }, word }
  const order = /^top \d{1,2}$/.test(phrase) ? "big" : ORDER_WORDS.get(phrase.replace(/^pinaka[ -]/, "pinaka"))
  if (order) return { order, word }
  const amount = readAmount(phrase)
  if (amount) return { token: amount, word, either: !!word && amount.min === amount.max }
  const said = TYPE_WORDS.get(phrase)
  const kind = said && { token: said.type && ({ kind: "type", type: said.type } as const), flags: said.flags, owes: said.owes }
  if (!word) {
    const category = names.find((n) => n.name === phrase)?.key ?? CATEGORY_WORDS.get(phrase)
    if (category) return { token: { kind: "category", category } }
    return kind ?? (SMALL_PHRASE.test(phrase) ? { word: phrase, small: "nothing" } : null)
  }
  const day = readWeekday(word)
  if (day) return { token: { kind: "weekday", ...day }, word, either: true }
  const category = CATEGORY_WORDS.get(word) ?? named(names, word)
  if (category) return { token: { kind: "category", category }, word, either: true }
  return kind ? { ...kind, word, either: true } : null
}

/** The categories a search can name, by folded name: yours first, so your own Coffee wins. */
type Names = readonly { key: string; name: string }[]
const NONE = 255
const namesOf = (categories: Categories): Names => [...categories.all, categories.get("income"), categories.get("savings")].map((c) => ({ key: c.key, name: fold(c.name) }))
const BUILT_IN_KEYS: ReadonlySet<string> = new Set(namesOf(BUILT_IN).map((n) => n.key))
/** The category a word names, whole or by at least its first four letters. */
const named = (names: Names, word: string) => names.find((n) => n.name === word || (word.length >= 4 && n.name.startsWith(word)))?.key

/** The typed words. A sign stays with its number: "> 500". */
const split = (text: string) =>
  text
    .replace(/([<>]=?|~)\s+/g, "$1")
    .split(/\s+/)
    .filter(Boolean)

/** "Ana's debt" is about Ana, and "what's" is what. */
const POSSESSIVE = /['’]s(?=[^\p{L}\p{N}]*$)/iu

/** Typed words as they're compared: folded, without the punctuation around them. A dash alone stays, for ranges, and so does the plus of "500+". */
const plainWords = (typed: string[]) =>
  typed.map((w) => {
    const word = fold(w).replace(/[–—]/g, "-").replace(POSSESSIVE, "")
    return word === "-" ? word : word === "&" ? "and" : word.replace(/^[^\p{L}\p{N}<>~₱]+|(?!(?<=\dk?)\+$)[^\p{L}\p{N}]+$/gu, "")
  })

/** The most words a phrase can have: "from oct 3 2026 to oct 10 2026". */
const LONGEST = 8

const readings = new WeakMap<Names, { today: string; phrases: Map<string, Found | null> }>()
/** `readPhrase`, remembered: every letter typed and every suggestion tried reads the same phrases again. */
function readAgain(phrase: string, today: string, names: Names): Found | null {
  let known = readings.get(names)
  if (known?.today !== today || known.phrases.size > 5000) readings.set(names, (known = { today, phrases: new Map() }))
  let found = known.phrases.get(phrase)
  if (found === undefined) known.phrases.set(phrase, (found = readPhrase(phrase, today, names)))
  return found
}

/** Reads the text from the left, the longest phrase first. */
function read(text: string, today: string, names: Names): { typed: string[]; clauses: Clause[] } {
  const typed = split(text)
  const plain = plainWords(typed)
  const clauses: Clause[] = []
  for (let i = 0; i < plain.length;) {
    let next = Math.min(plain.length, i + LONGEST)
    let found: Found | null = null
    for (; next > i; next--) {
      const phrase = plain.slice(i, next).join(" ")
      found = readAgain(phrase, today, names)
      // "grab last m": nothing to look for until the phrase is finished.
      if (!found && next === plain.length && phrase.length >= 4 && OPENINGS.some((o) => o.startsWith(phrase))) found = { word: phrase, unfinished: true }
      if (found) break
    }
    const end = Math.max(next, i + 1)
    if (found) clauses.push({ at: i, end, ...found })
    else for (const word of terms(typed[i].replace(POSSESSIVE, ""))) clauses.push({ at: i, end, word })
    i = end
  }
  return { typed, clauses }
}

/** "may" is also a Tagalog word. */
const isMay = (c: Clause) => c.word === "may"

/**
 * What a text says before looking at the notebook: the filters in it, and the words left to look for. For the tests, which
 * hold how a text is read. `search` also checks the notebook, so there a category's name or a bare number matches notes that
 * have it as well.
 */
export function readQuery(text: string, today: string, categories: Categories = BUILT_IN): { tokens: Token[]; words: string[] } {
  const { clauses: all } = read(text, today, namesOf(categories))
  const asked = all.filter((c) => !c.small)
  const clauses = asked.length ? asked : all
  return { tokens: clauses.flatMap((c) => (c.token && !isMay(c) ? [c.token] : [])), words: clauses.flatMap((c) => (c.word && !c.order && (!c.token || isMay(c)) ? [c.word] : [])) }
}

type DateToken = Extract<Token, { kind: "date" }>
/** What a text says about when, and the text without it: "food december 2026" is food, in December. */
export function datesIn(text: string, today: string, categories: Categories = BUILT_IN): { dates: DateToken[]; rest: string } {
  const { typed, clauses } = read(text, today, namesOf(categories))
  const dated = clauses.filter((c): c is Clause & { token: DateToken } => c.token?.kind === "date" && !isMay(c))
  return { dates: dated.map((c) => c.token), rest: typed.filter((_, i) => !dated.some((c) => i >= c.at && i < c.end)).join(" ") }
}
export const monthToken = (month: string): DateToken => ({ kind: "date", ...wholeMonth(month) })

// ---- The index

/**
 * Words that open the name of something in another category: the "electric" of "electric fan", the "milk" of "milk tea".
 * The last word names the thing, so "bottled water" still is water. So are groceries by their first: "water refill", "coffee beans".
 */
const OPENERS: ReadonlyMap<string, RegExp> = (() => {
  const all = new Map<string, string[]>()
  for (const [phrase, category] of KNOWN) {
    for (const word of phrase.split(" ").slice(0, -1)) {
      const own = KNOWN.get(canonical(word))
      if (own && own !== category && category !== "groceries") all.set(word, [...(all.get(word) ?? []), phrase])
    }
  }
  return new Map([...all].map(([word, phrases]) => [word, new RegExp(` (?:${phrases.join("|")})(?:e?s)?(?= )`, "g")]))
})()

/** Whether a word of a note is only there as part of another thing's name. */
function opensAnother(words: readonly string[], word: string): boolean {
  const names = OPENERS.get(word)
  return !!names && !` ${words.join(" ")} `.replace(names, "").includes(` ${word} `)
}

type Vocabulary = { word: string; rows: number[] }[]

/**
 * One row for each thing that can be found, newest first. A split receipt has a row for the whole of it and then one for
 * each part, so a part is found by its own words, category and amount. What a keystroke reads for every row is in flat
 * arrays: opening 40,000 entries to look inside takes longer than all the rest of a search.
 */
type Index = {
  rows: Hit[]
  flags: Uint16Array
  category: Uint8Array // where in `labels` each row's category is, NONE for a row without one
  labels: Names
  own: Float64Array // the amount of each hit
  moved: Float64Array // all the money that moved, or a part's own amount
  words: Map<string, number[]> // the rows each word is on, in order
  inNames: Map<string, Set<number>> // the rows where a word only opens another thing's name: "electric" in "electric fan"
  vocabulary: Vocabulary
  people: Map<string, Owed & { rows: number[] }> // by folded name, the biggest balance first
  names: Set<string> // the words in people's names
  used: Map<string, number> // entries in each category
  items: [item: string, times: number][] // what entries are about (see items.ts), most used first
}

function build(entries: readonly Entry[], categories: Categories, goals: readonly SavingGoal[]): Index {
  const goalNames = new Map(goals.map((g) => [g.id, g.name]))
  const labels = namesOf(categories)
  const placeOf = new Map(labels.map((n, i) => [n.key, i]))
  const newest = [...entries].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt))
  const everyone = peopleOf(entries)
  // Lending and being paid back look the same on their own. What was owed before tells them apart.
  const lending = new Map<Entry, number>()
  for (const person of everyone) {
    let owed = person.balance
    for (const { entry, amount } of person.lines) {
      owed -= amount
      if (isLoan(entry) && owed * amount >= 0) lending.set(entry, amount > 0 ? LENT : BORROWED)
    }
  }

  const rows: Hit[] = []
  const flags: number[] = []
  const places: number[] = []
  const words = new Map<string, number[]>()
  const inNames: Index["inNames"] = new Map()
  const people: Index["people"] = new Map(everyone.map(({ key, name, balance }) => [key, { key, name, balance, rows: [] }]))
  const used: Index["used"] = new Map()
  const seen = new Map<string, string[]>() // notes repeat
  const termsOf = (note: string) => {
    let list = seen.get(note)
    if (!list) seen.set(note, (list = terms(note)))
    return list
  }
  const add = (hit: Hit, flag: number, key: string | null, texts: string[]) => {
    const row = rows.push(hit) - 1
    flags.push(flag)
    places.push(key === null ? NONE : (placeOf.get(key) ?? placeOf.get("other")!))
    for (const text of texts) {
      const said = termsOf(text)
      for (const word of said) {
        const list = words.get(word)
        if (!list) words.set(word, [row])
        else if (list[list.length - 1] !== row) list.push(row)
        if (opensAnother(said, word)) inNames.set(word, (inNames.get(word) ?? new Set()).add(row))
      }
    }
    for (const share of hit.entry.people ?? []) people.get(fold(share.name.trim()))!.rows.push(row)
  }

  for (const entry of newest) {
    const loan = isLoan(entry)
    const people = (entry.people ?? []).map((p) => p.name)
    const pieces = entry.parts?.length ? spending(entry) : []
    const kind =
      (loan ? LOAN : entry.category === "income" ? INCOME : entry.category === "savings" ? SAVED : 0) |
      (isRefund(entry) ? REFUND : 0) |
      (isShared(entry) && !entry.income ? SHARED : 0) |
      (pieces.length ? SPLIT : 0) |
      (fromSavings(entry) > 0 || (isSaving(entry) && entry.income) ? DRAWN : 0) |
      (lending.get(entry) ?? (loan ? BACK : 0))
    const amount = loan ? entry.amount : entry.income && entry.category !== "income" ? -mine(entry) : mine(entry)
    const whole: Hit = { entry, amount, part: null }
    // What a goal paid for is found by the goal: "baguio trip" finds the bus too.
    const goal = entry.goal ? (goalNames.get(entry.goal) ?? "") : ""
    // Money that only passed through isn't in any category.
    const keys = loan ? [] : pieces.length ? pieces.map(keyOf) : [keyOf(entry)]
    for (const c of new Set(keys)) used.set(c, (used.get(c) ?? 0) + 1)
    if (!pieces.length) {
      add(whole, kind, loan ? null : keys[0], [entry.note, goal, ...people, ...keys.map((c) => categories.get(c).name)])
      continue
    }
    // The whole receipt has the words of every part but no category: "health over 1000" is about the health part.
    add(whole, kind, null, [entry.note, goal, ...people, ...pieces.map((p) => p.note ?? "")])
    for (const p of pieces) add({ entry, amount: p.amount, part: keyOf(p) }, kind, keyOf(p), [entry.note, goal, ...people, p.note ?? "", categories.get(keyOf(p)).name])
  }

  const book = bookOf(entries)
  return {
    rows,
    flags: Uint16Array.from(flags),
    category: Uint8Array.from(places),
    labels,
    own: Float64Array.from(rows, (hit) => hit.amount),
    moved: Float64Array.from(rows, (hit) => (hit.part ? hit.amount : hit.entry.amount)),
    words,
    inNames,
    vocabulary: Array.from(words, ([word, list]) => ({ word, rows: list })),
    people,
    names: new Set(everyone.flatMap((p) => terms(p.name))),
    used,
    items: tally([book.spends, book.incomes, book.savings]),
  }
}

/** How often each item comes up, most first. Parts of one receipt are one time, and a category's own name isn't an item. */
function tally(lists: { id: string; item: string }[][]): Index["items"] {
  const times = new Map<string, number>()
  for (const list of lists) {
    list.forEach(({ id, item }, i) => {
      if (id !== list[i - 1]?.id && !BUILT_IN_KEYS.has(item)) times.set(item, (times.get(item) ?? 0) + 1)
    })
  }
  return [...times].sort((a, b) => b[1] - a[1])
}

const NO_GOALS: readonly SavingGoal[] = []
const indexes = new WeakMap<readonly Entry[], { categories: Categories; goals: readonly SavingGoal[]; index: Index }>()
function indexOf(entries: readonly Entry[], categories: Categories, goals: readonly SavingGoal[]): Index {
  let found = indexes.get(entries)
  if (found?.categories !== categories || found.goals !== goals) indexes.set(entries, (found = { categories, goals, index: build(entries, categories, goals) }))
  return found.index
}

// ---- Matching

/** How well each row matches: 0 not at all, 1 a whole word or a filter, 2 the start of a word, 3 somewhere inside one. */
type Ranks = Uint8Array

const marks = (index: Index, rows: readonly number[] = []): Ranks => {
  const found = new Uint8Array(index.rows.length)
  for (const row of rows) found[row] = 1
  return found
}

function lookUp(index: Index, word: string): Ranks | null {
  let found: Ranks | null = null
  for (const known of index.vocabulary) {
    const at = known.word.indexOf(word)
    if (at < 0) continue
    found ??= new Uint8Array(index.rows.length)
    const rank = at ? 3 : known.word.length === word.length ? 1 : 2
    for (const row of known.rows) if (!found[row] || found[row] > rank) found[row] = rank
  }
  return found
}

/**
 * Adds the rows that have another name for the word: "kape" finds coffee, and "mcdo" finds McDonald's. "Kuryente" doesn't
 * find an electric fan.
 */
function withOtherNames(index: Index, word: string, own: Ranks | null): Ranks | null {
  let found = own
  for (const name of alsoCalled(word)) {
    const rows = name === word ? undefined : index.words.get(name)
    if (!rows) continue
    found ??= new Uint8Array(index.rows.length)
    const other = index.inNames.get(name)
    for (const row of rows) if (!other?.has(row)) found[row] = 1
  }
  return found
}

/**
 * The fewest edits that turn `typed` into the start of `known`, and into all of it. An edit adds, drops or changes a
 * letter, or swaps two neighbours. Null past `most`. The three rows of `table` are written over each time, because this
 * runs for every word of the notebook.
 */
function edits(typed: string, known: string, most: number, table: Uint16Array[]): [start: number, whole: number] | null {
  const width = Math.min(known.length, typed.length + most)
  for (let j = 0; j <= width; j++) table[0][j] = j
  for (let i = 1; i <= typed.length; i++) {
    const row = table[i % 3]
    const last = table[(i + 2) % 3]
    const before = table[(i + 1) % 3]
    let least = (row[0] = i)
    for (let j = 1; j <= width; j++) {
      let n = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (typed[i - 1] === known[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && typed[i - 1] === known[j - 2] && typed[i - 2] === known[j - 1]) n = Math.min(n, before[j - 2] + 1)
      row[j] = n
      if (n < least) least = n
    }
    if (least > most) return null
  }
  const ends = table[typed.length % 3].subarray(0, width + 1)
  return [Math.min(...ends), known.length > width ? most + 1 : ends[width]]
}

/** Short words and ones with digits aren't guessed at. */
const mostEdits = (word: string) => (word.length < 4 || /\d/.test(word) ? 0 : word.length < 8 ? 1 : 2)
const tableFor = (word: string) => [0, 1, 2].map(() => new Uint16Array(word.length + mostEdits(word) + 1))

/** The word of the notebook a misspelt one was most likely meant to be. */
function closest(index: Index, word: string): string | null {
  const most = mostEdits(word)
  if (!most) return null
  const table = tableFor(word)
  let best: { word: string; score: [number, number, number] } | null = null
  for (const known of index.vocabulary) {
    if (known.word.length < word.length - most) continue
    // Four letters are only the misspelt start of a longer word when the last one is off: "meds" is medicine, and "than" isn't transport.
    if (word.length === 4 && known.word.length > 5 && !known.word.startsWith(word.slice(0, 3))) continue
    const found = edits(word, known.word, most, table)
    if (!found) continue
    const score: [number, number, number] = [...found, -known.rows.length]
    const by = best ? score.findIndex((n, i) => n !== best!.score[i]) : 0
    if (!best || (by >= 0 && score[by] < best.score[by])) best = { word: known.word, score }
  }
  return best?.word ?? null
}

/** Words of a date that are misspelt often. Not march, june or july: Marco, Jane and Judy are people. */
const DATE_WORDS = "january february april august september october november december monday tuesday wednesday thursday friday saturday sunday yesterday today week month weekend".split(" ")
/** The text with a misspelt "novemebr" put right, when that makes a date of it. */
function datePutRight(index: Index, typed: string[], at: number, word: string, today: string): string | null {
  const most = mostEdits(word)
  const table = tableFor(word)
  const meant = most && DATE_WORDS.find((known) => (edits(word, known, most, table)?.[1] ?? most + 1) <= most)
  if (!meant) return null
  const text = typed.with(at, meant).join(" ")
  return read(text, today, index.labels).clauses.some((c) => c.token?.kind === "date" && c.at <= at && at < c.end) ? text : null
}

/** Whether one entry has every word of the text, the small ones too. The filters in it don't have to be there. */
function onOneRow(index: Index, clauses: Clause[]): boolean {
  const words = clauses.filter((c) => c.word && !c.token)
  const lists = words.map((c) => index.words.get(c.word!))
  if (words.every((c) => c.small) || lists.includes(undefined)) return false
  const [first, ...others] = lists.map((rows) => new Set(rows))
  return [...first].some((row) => others.every((rows) => rows.has(row)))
}

/** Whoever is named in the text: by their whole name, or else, when `parts` count, by one word of it. */
function peopleIn(index: Index, typed: string[], parts: boolean): (Owed & { rows: number[] })[] {
  const said = new Set(plainWords(typed))
  const everyone = [...index.people.values()].filter((p) => p.key)
  const found = everyone.filter((p) => p.key.split(" ").every((w) => said.has(w)))
  return found.length || !parts ? found : everyone.filter((p) => p.key.split(" ").some((w) => said.has(w) && !SMALL.has(w)))
}

/** Periods that overlap narrow each other ("2026" and "oct"). Ones apart both count ("october november"). */
function joinDates(dates: Period[]): Period[] {
  const out: Period[] = []
  for (const d of dates) {
    const at = out.findIndex((o) => o.from <= d.to && d.from <= o.to)
    if (at < 0) out.push(d)
    else out[at] = { ...d, from: d.from > out[at].from ? d.from : out[at].from, to: d.to < out[at].to ? d.to : out[at].to }
  }
  return out
}

/** The first row on or before a day: rows are newest first. */
function firstUpTo(rows: readonly Hit[], day: string): number {
  let lo = 0
  let hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid].entry.date > day) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Whether a word that could be a date or a range is really a word here: "may" or "7-11" in a note, a friend called Jun. */
const isWord = (index: Index, word: string) => (word === "may" || /[-/]/.test(word) ? index.words.has(word) : index.names.has(word))

/**
 * How well each row matches everything that was asked, from `lo` up to `hi`. Amounts are apart, because a receipt can fit
 * one as a whole.
 */
type Ask = { about: Ranks; amounts: Ranks; lo: number; hi: number; corrected: string | null; ignored: string[]; order: Order | null; owed: Owed[] }

/** Null when nothing was asked, or when nothing in the notebook has any of it. */
function ask(index: Index, text: string, tokens: readonly Token[], today: string): Ask | null {
  const { typed, clauses: all } = read(text, today, index.labels)
  if (!all.length && !tokens.length) return null
  const { rows, flags, own, moved, category, labels } = index
  // A note can have the word too: "cheapest" is an order until something is called that.
  const orders = all.filter((c) => c.order && !(c.word && index.words.has(c.word)))
  const order = orders.at(-1)?.order ?? null
  const said = all.filter((c) => !orders.includes(c))
  // "Paid" is about what's owed only beside a name, and "utang" always is.
  const isOwing = (c: Clause) => !!c.owes && !c.small && !c.flags
  const named = said.some((c) => c.owes) ? peopleIn(index, typed, said.some(isOwing)) : []
  const owing = said.find((c) => (named.length ? c.owes : isOwing(c)))
  const isFilter = ({ token, either, word }: Clause) => !!token && !either && !(word && isWord(index, word))
  // "Take out lunch" isn't a question when a note says just that. Kay is small too, until there's a Kay who owes you.
  const isNote = said.some((c) => c.small) && onOneRow(index, said)
  const isSmall = (c: Clause) => !!c.small && !isNote && !index.names.has(c.word!)
  let clauses = said.filter((c) => c !== owing && !isOwing(c) && !isSmall(c))
  let hint = said.find((c) => isSmall(c) && c.small !== "nothing")?.small
  const filters = [...tokens, ...clauses.filter(isFilter).map((c) => c.token!)]
  // Alone, a small word is what's being looked for: "go" may be the start of goto. "Expenses" and "what did i eat" say enough.
  const isAlone = !clauses.length && !tokens.length && !owing && !order
  if (isAlone && (!hint || (said.length === 1 && (said[0].word!.length < 5 || lookUp(index, said[0].word!))))) [clauses, hint] = [said, undefined]

  // Dates first: nothing outside them is looked at again.
  const periods = joinDates(filters.filter((t) => t.kind === "date"))
  const lo = periods.length ? Math.min(...periods.map((d) => firstUpTo(rows, d.to))) : 0
  const hi = periods.length ? Math.max(...periods.map((d) => firstUpTo(rows, shiftDay(d.from, -1)))) : rows.length

  /** The rows that pass, added to the ones `found` already. */
  const test = (passes: (row: number) => boolean, found: Ranks | null = null): Ranks => {
    const ranks = found ?? new Uint8Array(rows.length)
    for (let row = lo; row < hi; row++) if (passes(row)) ranks[row] = 1
    return ranks
  }
  const fits = ({ min, max }: AmountToken, found?: Ranks | null) =>
    test((row) => {
      const yours = Math.abs(own[row])
      return (yours >= min && yours <= max) || (moved[row] >= min && moved[row] <= max)
    }, found)

  // Rows of one day stand together, so each day is only looked up once.
  const onDays = (days: readonly number[], found: Ranks | null = null) => {
    let [date, is] = ["", false]
    return test((row) => {
      const day = rows[row].entry.date
      if (day !== date) [date, is] = [day, days.includes(weekday(day))]
      return is
    }, found)
  }

  const about: Ranks[] = []
  const amounts: Ranks[] = []
  const wanted = new Set<string>() // categories
  if (periods.length > 1) about.push(test((row) => periods.some((d) => rows[row].entry.date >= d.from && rows[row].entry.date <= d.to)))
  // Whether the text says what it's about, and not only when or how much.
  let subject = !!owing || filters.some((t) => t.kind === "category" || t.kind === "person" || t.kind === "type")
  for (const token of filters) {
    if (token.kind === "category") wanted.add(token.category)
    else if (token.kind === "amount") amounts.push(fits(token))
    else if (token.kind === "weekday") about.push(onDays(token.days))
    else if (token.kind === "type") about.push(test((row) => (flags[row] & TYPES[token.type].flag) > 0))
    else if (token.kind === "person") about.push(marks(index, index.people.get(fold(token.name.trim()))?.rows))
  }

  const picked = new Set(wanted)
  const withName: number[][] = [] // rows with a category's name in the note
  let corrected: string | null = null
  const ignored: string[] = []
  let known = filters.length
  let last = null as { found: Ranks; day: boolean } | null // what the word before this one found
  for (const clause of clauses) {
    if (isFilter(clause)) continue
    const { at, word = "", token, flags: kinds, either, unfinished } = clause
    const link = LINKS.get(said[said.indexOf(clause) - 1]?.word ?? "")
    const day = token?.kind === "weekday"
    const before: typeof last = link || (day && last?.day) ? last : null
    last = null
    /** This has to hold too. Of "grab and jeep", or of two days of the week, one is enough. */
    const add = (found: Ranks) => {
      if (before) about.splice(about.indexOf(before.found), 1)
      last = { found: before ? eitherOf(before.found, found, link === "or" || (day && before.day), lo, hi) : found, day }
      about.push(last.found)
      subject ||= !day
    }
    if (token?.kind === "category") {
      // Already a filter: "food" typed next to Food adds nothing.
      if (picked.has(token.category)) continue
      wanted.add(token.category)
      withName.push(index.words.get(word) ?? [])
      subject = true
    } else if (ASIDE.has(word) && clauses.some((c) => !isFilter(c) && !ASIDE.has(c.word!))) continue
    else if (token?.kind === "weekday") add(onDays(token.days, marks(index, index.words.get(word))))
    else if (kinds) add(test((row) => (flags[row] & kinds) > 0, marks(index, index.words.get(word))))
    else {
      const own = lookUp(index, word)
      const found = withOtherNames(index, word, own)
      if (either && token?.kind === "amount") amounts.push(fits(token, found))
      else if (own) add(found!)
      else {
        if (unfinished && clauses.length + tokens.length > 1) continue
        const guess = !unfinished && !clause.small
        const right = guess && !found && datePutRight(index, typed, at, word, today)
        if (right) {
          const again = ask(index, right, tokens, today)
          return again && { ...again, corrected: again.corrected ?? right }
        }
        const meant = guess ? closest(index, word) : null
        if (meant && (!found || alsoCalled(word).includes(meant))) {
          add(withOtherNames(index, meant, lookUp(index, meant))!)
          typed[at] = meant
          corrected = typed.join(" ")
        } else if (found) add(found)
        else {
          // One word nobody wrote shouldn't hide what the others find. A number is too exact to leave out, and "how much is" is only a beginning.
          if (/\d/.test(word) || clause.small) return null
          ignored.push(typed[at])
          continue
        }
      }
    }
    known++
  }
  // Read again, because a name may have been misspelt.
  let owed: Owed[] = []
  if (owing) {
    const them = corrected ? peopleIn(index, typed, true) : named
    const open = [...index.people.values()].filter(({ balance }) => (owing.owes === "them" ? balance > 0 : owing.owes === "you" ? balance < 0 : balance))
    const who = them.length ? them : open
    about.push(marks(index, [...(index.words.get(owing.word ?? "") ?? []), ...who.flatMap((p) => p.rows)]))
    owed = who.map(({ key, name, balance }) => ({ key, name, balance }))
    known++
  }
  // "Biggest december" and "what did I pay for yesterday" are about what was bought. Pay and savings are only in it when they're asked for.
  if (!subject && (order || hint)) {
    if (hint === "food") wanted.add("food")
    else about.push(test((row) => !(flags[row] & (LOAN | INCOME | SAVED))))
    if (order || !ignored.length) known++
  }
  if (!known) return null
  // Several categories are a choice between them. Everything else has to hold.
  if (wanted.size) {
    const fitting = Uint8Array.from({ length: NONE + 1 }, (_, i) => Number(i < labels.length && wanted.has(labels[i].key)))
    about.push(test((row) => fitting[category[row]] > 0, marks(index, withName.flat())))
  }

  /** The weakest of each row's ranks, or 0 when one of them is missing. */
  const weakest = (list: Ranks[]): Ranks => {
    const out = new Uint8Array(rows.length).fill(1, lo, hi)
    for (const ranks of list) for (let row = lo; row < hi; row++) out[row] = out[row] && ranks[row] && Math.max(out[row], ranks[row])
    return out
  }
  return { about: weakest(about), amounts: weakest(amounts), lo, hi, corrected, ignored, order, owed }
}

/** The rows between `lo` and `hi` that have both of two things. Those with one of them when none has both, or when `any` was asked. */
function eitherOf(a: Ranks, b: Ranks, any: boolean, lo: number, hi: number): Ranks {
  const both = !any && a.subarray(lo, hi).some((rank, i) => rank && b[lo + i])
  return a.map((rank, row) => (rank && b[row] ? Math.max(rank, b[row]) : both ? 0 : rank || b[row]))
}

const rankOf = ({ about, amounts }: Ask, row: number) => about[row] && amounts[row] && Math.max(about[row], amounts[row])

/**
 * How a split receipt was found: as a whole when what was asked is about all of it, else only by the parts that match.
 * `row` is the receipt's own row, and `parts` are the ones after it.
 */
function foundReceipt({ rows }: Index, asked: Ask, row: number, parts: number[]): { hit: Hit; rank: number } | null {
  const near = parts.filter((r) => asked.about[r])
  const amount = near.length === parts.length && asked.amounts[row]
  if (amount) return { hit: rows[row], rank: Math.max(amount, asked.about[near[0]]) }
  const matched = near.filter((r) => rankOf(asked, r))
  if (matched.length) {
    const { entry, part } = rows[matched[0]]
    const one = matched.every((r) => rows[r].part === part)
    return { hit: { entry, amount: matched.reduce((n, r) => n + rows[r].amount, 0), part: one ? part : null }, rank: Math.min(...matched.map((r) => rankOf(asked, r))) }
  }
  const rank = rankOf(asked, row)
  return rank ? { hit: rows[row], rank } : null
}

/** What a hit is counted in. Loans and paybacks are in nothing: that money only passed through. */
const sideOf = ({ entry }: Hit) => (isLoan(entry) ? null : isSaving(entry) ? "saved" : entry.category === "income" ? "income" : "spent")

export function totalsOf(hits: readonly Hit[]): Totals {
  const sums = { spent: 0, income: 0, saved: 0 }
  let [bought, purchases] = [0, 0]
  for (const hit of hits) {
    const side = sideOf(hit)
    if (side) sums[side] += hit.amount
    if (side === "spent" && hit.amount > 0) {
      bought += hit.amount
      purchases++
    }
  }
  return { ...sums, average: purchases ? Math.round(bought / purchases) : 0 }
}

/**
 * What the hits come to month by month, from the first one with any to the last. It's what was spent on them. Only when
 * there's no spending among them is it what came in, or what was put aside.
 */
export function byMonth(hits: readonly Hit[]): { of: "spent" | "income" | "saved"; months: { month: string; amount: number }[] } {
  const sums = { spent: new Map<string, number>(), income: new Map<string, number>(), saved: new Map<string, number>() }
  for (const hit of hits) {
    const side = sideOf(hit)
    if (!side) continue
    const month = monthOf(hit.entry.date)
    sums[side].set(month, (sums[side].get(month) ?? 0) + hit.amount)
  }
  const of = sums.spent.size ? "spent" : sums.income.size ? "income" : "saved"
  const known = [...sums[of].keys()].sort()
  const months: { month: string; amount: number }[] = []
  for (let month = known[0]; month && month <= known.at(-1)!; month = shiftMonth(month, 1)) months.push({ month, amount: sums[of].get(month) ?? 0 })
  return { of, months }
}

/** Hits by amount, the newest first among equals. */
export function inOrder(hits: readonly Hit[], order: Order): Hit[] {
  const size = (h: Hit) => Math.abs(h.amount)
  return hits.map((h, i) => ({ h, i })).sort((a, b) => (order === "big" ? size(b.h) - size(a.h) : size(a.h) - size(b.h)) || a.i - b.i).map(({ h }) => h) // prettier-ignore
}

/**
 * The entries that match the text and the filters already picked. Better matches come first (a whole word, the start of one,
 * inside one), and the newest first among equals. The totals are of everything found.
 */
export function search(entries: readonly Entry[], text: string, tokens: readonly Token[], today: string, categories: Categories = BUILT_IN, goals = NO_GOALS): Result {
  const index = indexOf(entries, categories, goals)
  const asked = ask(index, text, tokens, today)
  const said = { corrected: asked?.corrected ?? null, ignored: asked?.ignored ?? [], order: asked?.order ?? null, owed: asked?.owed ?? [] }
  if (!asked) return { hits: [], paid: 0, ...totalsOf([]), ...said }
  const { rows, flags } = index
  const ranked: Hit[][] = [[], [], []]
  let paid = 0
  for (let row = asked.lo; row < asked.hi; row++) {
    let found: { hit: Hit; rank: number } | null = null
    let rank: number
    if (flags[row] & SPLIT) {
      const receipt = row
      const parts: number[] = []
      while (rows[row + 1]?.part) parts.push(++row)
      found = foundReceipt(index, asked, receipt, parts)
      rank = found?.rank ?? 0
    } else rank = rankOf(asked, row)
    if (!rank) continue
    const hit = found?.hit ?? rows[row]
    ranked[rank - 1].push(hit)
    if (flags[row] & DRAWN) paid += paidOf(entries, hit)
  }
  const hits = ranked[0].concat(ranked[1], ranked[2])
  return { hits: asked.order ? inOrder(hits, asked.order) : hits, paid, ...totalsOf(hits), ...said }
}

/** What savings paid of a hit. Of one part of a receipt, it's what the Book left out of that category. */
function paidOf(entries: readonly Entry[], { entry, part, amount }: Hit): number {
  if (!part) return Math.min(paidOfMine(entry), Math.abs(amount))
  const spent = between(bookOf(entries).spends, entry.date, entry.date).filter((s) => s.id === entry.id && s.category === part)
  return amount - spent.reduce((n, s) => n + s.amount, 0)
}

/** Whether a search would find anything, without collecting it. */
function finds(index: Index, text: string, tokens: readonly Token[], today: string): boolean {
  const asked = ask(index, text, tokens, today)
  if (!asked) return false
  for (let row = asked.lo; row < asked.hi; row++) if (rankOf(asked, row)) return true
  return false
}

// ---- Suggestions

const MOST = 6

function tokenId(t: Token): string {
  if (t.kind === "category") return `category:${t.category}`
  if (t.kind === "amount") return `amount:${t.min}:${t.max}`
  if (t.kind === "date") return `date:${t.from}:${t.to}`
  if (t.kind === "weekday") return `weekday:${t.days.join()}`
  return t.kind === "person" ? `person:${fold(t.name)}` : `type:${t.type}`
}

export const tokenLabel = (t: Token, categories: Categories) =>
  t.kind === "category" ? categories.get(t.category).name : t.kind === "person" ? t.name : t.kind === "type" ? TYPES[t.type].label : t.label

const times = (n: number) => count(n, "time")

/** The filters and items that the end of the text could be turned into, the likeliest first. */
function* offers(index: Index, entries: readonly Entry[], phrase: string, today: string): Generator<{ token?: Token; item?: string; times?: number }> {
  if (!phrase) return
  const read = readPhrase(phrase, today, index.labels)?.token
  if (read?.kind === "amount" && read.min === read.max) {
    yield { token: read }
    yield { token: over(read.min) }
    yield { token: under(read.min) }
  } else if (read && read.kind !== "category") yield { token: read }
  for (const { key: category, name } of index.labels) {
    const n = index.used.get(category)
    if (n && name.startsWith(phrase)) yield { token: { kind: "category", category }, times: n }
  }
  // The start of any word in it: "inasal" offers Mang Inasal.
  const inside = (name: string) => ` ${name}`.includes(` ${phrase}`)
  for (const [key, { name, rows }] of index.people) if (key && inside(key)) yield { token: { kind: "person", name }, times: new Set(rows.map((r) => index.rows[r].entry)).size }
  if (phrase.length >= 2 && /^[a-z]+$/.test(phrase)) {
    const months = [...bookOf(entries).months.keys()].reverse()
    for (let m = 1; m <= 12; m++) {
      const month = months.find((key) => Number(key.slice(5)) === m)
      if (month && fold(monthName(month)).startsWith(phrase)) yield { token: { kind: "date", ...wholeMonth(month) } }
    }
  }
  let items = 0
  for (const [item, n] of index.items) {
    if (!inside(item) || item === phrase) continue
    yield { item, times: n }
    if (++items === 4) break
  }
  if (phrase.length < 3) return
  for (const type of ["refund", "shared", "split", "drawn"] as const) if (fold(TYPES[type].label).startsWith(phrase) || type.startsWith(phrase)) yield { token: { kind: "type", type } }
  for (const p of PERIODS) if (p.startsWith(phrase)) yield { token: { kind: "date", ...readPeriod(p, today)! } }
}

/** Something to tap instead of typing: what you log most, or what the end of the text could mean. Each one finds something. */
export function suggest(entries: readonly Entry[], text: string, today: string, categories: Categories = BUILT_IN, goals = NO_GOALS): Suggestion[] {
  const index = indexOf(entries, categories, goals)
  const typed = split(text)
  const category = (id: string, n: number): Suggestion => ({ id: `category:${id}`, label: categories.get(id).name, detail: times(n), token: { kind: "category", category: id } })

  if (!typed.length) {
    const recent = between(bookOf(entries).spends, shiftDay(today, -89), today).filter((s) => s.amount > 0)
    const items = tally([recent.reverse()]).filter(([item, n]) => n > 1 && finds(index, item, [], today))
    const used = [...index.used].sort((a, b) => b[1] - a[1])
    const most = items.slice(0, MOST).map(([item, n]): Suggestion => ({ id: `item:${item}`, label: itemName(item), detail: times(n), text: item }))
    // A category called like something you log a lot would be there twice.
    const others = used.map(([id, n]) => category(id, n)).filter((c) => !most.some((m) => m.label === c.label))
    return [...most, ...others.slice(0, 4)]
  }

  // The longest end of the text that could be something: "month" in "last month" isn't looked at alone.
  for (let n = Math.min(LONGEST, typed.length); n > 0; n--) {
    const rest = typed.slice(0, -n).join(" ")
    const kept = new Map<string, Suggestion>()
    for (const { token, item, times: uses } of offers(index, entries, plainWords(typed.slice(-n)).join(" "), today)) {
      const id = token ? tokenId(token) : `item:${item}`
      const left = [rest, item].filter(Boolean).join(" ")
      if (kept.has(id) || !finds(index, left, token ? [token] : [], today)) continue
      kept.set(id, { id, label: token ? tokenLabel(token, categories) : itemName(item!), ...(uses && { detail: times(uses) }), ...(token && { token }), ...(left && { text: left }) })
      if (kept.size === MOST) break
    }
    if (kept.size) return [...kept.values()]
  }
  return []
}
