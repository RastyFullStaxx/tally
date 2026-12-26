// Reading a typed line: "jollibee 245" is ₱245 of Food. A plain line stays plain: the largest number is the amount, the
// other words are the note. A few exact patterns mean more (splits, people, savings, dates, a real balance), and a line
// that doesn't fully match one is read as an ordinary line. Pure, so `npm test` runs it under plain Node.
import { BUILT_IN, filedUnder } from "./categories.ts"
import { isRealDay, longDate } from "./dates.ts"
import { capitalize, formatPeso } from "./format.ts"
import { isAmount, misread, missingAmountHint, noteOf, parseAmount, takeAmount, worth } from "./line/amounts.ts"
import { type Hidden, NO_POTS, SAVE_WORDS, TAKING, WITHDRAW_WORDS, after, comesOut, hideGoals, moveIn, onlyOut, paidFrom, putInto, sourceIn } from "./line/goal-line.ts"
import {
  COLLECTED,
  DUE,
  EARNS,
  FEES,
  GOT_FROM,
  HAPPENED,
  NOT_PAY,
  RECEIVED,
  WENT_OUT,
  eitherWay,
  foreignHint,
  isEarned,
  onlyFee,
  readBalance,
  readBudget,
  refundFor,
  refundHint,
  reimbursed,
  saysWhat,
  stopOf,
} from "./line/money-words.ts"
import { PAID, PERSONS, readPeople, takeSplit } from "./line/people-line.ts"
import { paidBy } from "./line/payer.ts"
import { JOINED, PAYING, TOTAL, about, isTotal, runs, split } from "./line/pieces.ts"
import { countOf, eachPrice, isLabel, isShop, prices, pricesIn } from "./line/prices.ts"
import type { Context, Draft, EntryReading, Inside, LaterReading, Reading } from "./line/reading.ts"
import { readParts } from "./line/receipt.ts"
import { readHeading, takeDate } from "./line/when.ts"
import { isExpense, isLoan, mine, othersShare } from "./model.ts"
import { shareEvenly } from "./people.ts"
import { ACCOUNTS, MARKETS, MERCHANTS, canonical, fold, keywordCategory, thingIn, wordSet, wordsOf } from "./words.ts"

const OUT_WORDS = wordSet(`${TAKING} out of ako`)
// Joining words left out of a savings note: "2000 to savings" needs none, "ipon para sa laptop" is "laptop".
const SAVING_FILLER = wordSet("to into in from for my the put move moved transfer transferred add added deposit deposited sa para ng ang yung nag mag ko ako galing hulog naghulog")

/** Reads with the names of goals out of the line, and puts them back in what comes of it. */
function reading<T extends Reading>(text: string, context: Context, read: (text: string, context: Inside) => T[] | null): T[] | null {
  const { today, guess = keywordCategory, people = [], categories = BUILT_IN, savings = NO_POTS } = context
  const hidden = hideGoals(text, savings)
  const { show } = hidden
  const readings = read(hidden.text, { today, guess: (note, amount) => guess(show(note), amount), people, categories, savings, hidden })
  if (!readings || hidden.text === text) return readings
  return readings.map((r) => {
    if (r.kind === "hint") return { ...r, text: show(r.text) }
    if (r.kind === "balance" || r.kind === "budget") return r
    const { note, parts, people: shares } = r.draft
    const named = (name: string) => (show(name) === name ? name : capitalize(show(name)))
    return {
      ...r,
      draft: {
        ...r.draft,
        note: show(note),
        ...(parts ? { parts: parts.map((p) => (p.note ? { ...p, note: show(p.note) } : p)) } : {}),
        ...(shares ? { people: shares.map((p) => ({ ...p, name: named(p.name) })) } : {}),
      },
    }
  })
}

/** Spending with nobody else in it, all of it from what you have now. */
const isPlain = (d: Draft) => isExpense(d) && !d.people && !d.parts && d.goal === undefined

/**
 * Whether money goes on the first of the days its line names: what a trip cost, and plain spending for days ahead. A week's
 * pay, a bill or a loan is only for those days, and moves when it's written down.
 */
const isStay = (d: Draft, date: string, today: string) => (date > today ? isPlain(d) && d.category !== "bills" : isExpense(d) && d.category === "leisure")

/** Reads one typed line. `guess` picks an expense's category: the learned model in the app, the word list by default. */
export const readLine = (text: string, context: Context): Reading => reading(text, context, (line, inside) => [oneLine(line, inside)])![0]

function oneLine(text: string, context: Inside): Reading {
  const { today } = context
  const typed = split(text)
  if (!typed.some(isAmount) && !typed.some((w) => /^(?:@|tig-?)\d/i.test(w))) return readBalance(typed) ?? { kind: "hint", text: missingAmountHint(typed.join(" ")) }
  const { words, date: day, said, period } = takeDate(typed, today, isAmount)
  const read = readWords(eachPrice(words), context)
  if (read.kind === "hint") return read
  const noted = (draft: Draft, by = " "): Draft => ({ ...draft, note: `${draft.note}${by}${said}`.trim() })
  const pieces = day ? readPieces(words, context) : null
  const date = day && (!period || [read, ...(pieces ?? [])].some((r) => r.kind === "entry" && isStay(r.draft, day, today))) ? day : null
  if (!date) return period && read.kind === "entry" ? { ...read, draft: noted(read.draft) } : read
  // Only one thing can be kept for a day ahead, and the others may be for today.
  const later = date > today ? date : pieces?.find((r) => r.kind === "later")?.date
  if (pieces && later) return { kind: "hint", text: `Write each thing for ${longDate(later)} on its own line` }
  if (date <= today) return read.kind === "entry" ? { ...read, draft: period ? noted(read.draft) : read.draft, date } : read
  // "Paid rent dec 15", "lent ana 500 due jan 5": the day ahead is what it was for, or when it comes back. It's part of the note.
  const lower = wordsOf(typed.join(" ")).join(" ")
  if (read.kind === "entry" && (HAPPENED.test(lower) || (isLoan(read.draft) && DUE.test(lower)))) return { ...read, draft: noted(read.draft) }
  // A day ahead. Only plain spending can be kept for it: the rest is written down when it happens, what savings will pay too.
  // The days of a stay are what it's for, so that "hotel for dec 20 to dec 22 6000" pays it on any day.
  if (read.kind === "entry" && isPlain(read.draft))
    return read.draft.note ? { kind: "later", draft: period ? noted(read.draft, " for ") : read.draft, date } : { kind: "hint", text: "Say what it's for, like dentist dec 18 1500" }
  return { kind: "hint", text: `${longDate(date)} hasn't come yet. Write it down when it does` }
}

/** Reads the words of a line once its date is out. */
function readWords(words: string[], context: Inside): Reading {
  const { today, guess, people, categories, hidden } = context
  const spentOn = (note: string, amount: number) => filedUnder(guess(note, amount), categories)
  const line = words.join(" ")
  const entry = (draft: Draft): EntryReading => ({ kind: "entry", draft, date: null })
  const hint = (text: string): Reading => ({ kind: "hint", text })

  const real = readBalance(words) ?? readBudget(words, today, categories)
  if (real) return real
  const abroad = foreignHint(words)
  if (abroad) return hint(abroad)

  const move = moveIn(line, hidden)
  if (move) return hint("That's two entries. Write one that takes it out and one that puts it in")
  const paid = /^\+/.test(line) ? null : readPaid(line, context)
  if (paid) return paid

  const parts = readParts(line, guess, today, categories)
  if (parts) return parts

  const shared = takeSplit(line, people, parseAmount)
  const bill = shared && takeAmount("hint" in shared ? words : shared.rest.split(/\s+/), today)
  if (shared && bill) {
    if ("hint" in shared) return hint(shared.hint)
    const shares = shared.share(bill.amount)
    if (othersShare({ people: shares }) > bill.amount) return hint(`Their share is more than ${formatPeso(bill.amount)}`)
    const note = noteOf(bill.rest)
    return entry({ amount: bill.amount, income: false, note, ...spentOn(note, bill.amount), ...(shares.length ? { people: shares } : {}) })
  }

  const fee = onlyFee(words)
  if (fee) return readWords(fee, context)

  const found = takeAmount(words, today)
  if (!found) return hint(missingAmountHint(line))
  const { amount } = found
  if (misread(words, amount)) return hint(missingAmountHint(line))
  const note = noteOf(found.rest)
  const lower = wordsOf(note)
  const stop = stopOf(found) ?? (found.plus ? null : refundHint(lower))
  if (stop) return hint(stop)

  if (lower.includes("paluwagan")) {
    // "Turn 5" and "sahod ni ana" say whose turn it is, and you still pay in. "My turn" and "nakuha ko kay ana" are yours, and
    // "paluwagan ni aling nena" is only who runs it.
    const yours = lower.some((w) => /^(?:ko|kong|ako|my|me|i|namin|natin)$/.test(w))
    const collected = found.plus || lower.some((w, i) => COLLECTED.has(w) && !/^(?:na )?(?:ni|si)(?:na)? /.test(lower.slice(i + 1).join(" ")) && (yours || w !== "turn"))
    const said = note.split(/\s+/).filter((w) => !(collected && COLLECTED.has(fold(w))) && !SAVING_FILLER.has(fold(w)) && !/^(?:hulog|hulugan|na|kong)$/i.test(w))
    return entry(toSavings(amount, collected, said.join(" "), hidden))
  }

  const into = found.plus ? null : putInto(note, hidden)
  if (into) return entry(toSavings(amount, false, into, hidden))

  const claim = reimbursed(lower)
  if (claim?.owed && !found.plus) return entry({ amount, income: false, note, category: "other", people: [{ name: "Work", amount }] })
  if (claim && !claim.owed) {
    const by = fold(claim.by ?? "work")
    const met = people.find((p) => fold(p.name) === by)
    if (claim.by || (met && met.balance > 0))
      return entry({ amount, income: true, note, category: "income", people: [{ name: met?.name ?? capitalize(by), amount: met && met.balance > 0 ? Math.min(amount, met.balance) : amount }] })
    return entry({ amount, income: true, note, ...(claim.about ? spentOn(claim.about, amount) : { category: "other" as const }) })
  }

  const plus = (found.plus ||= (RECEIVED.has(lower[0]) && !lower.includes("si")) || GOT_FROM.test(lower.join(" ")))
  const passed = found.rest.length ? readPeople(found, note, people) : null
  if (passed && passed !== "maybe") return "hint" in passed ? hint(passed.hint) : entry(passed)

  const moves = (w: string) => SAVE_WORDS.has(w) || (WITHDRAW_WORDS.has(w) && !lower.some((x) => FEES.has(x)))
  // "save more" is SaveMore, the supermarket, and an alkansya has to be bought first: "shopee alkansya", "gift alkansya".
  const shop = thingIn(lower)
  const bought =
    /\bsave more\b|\b(?:bought|bili|bumili|binili|gift|regalo)\b.*\balkansya\b/.test(lower.join(" ")) ||
    (lower.includes("alkansya") && (MARKETS.has(shop) || shop === "divisoria" || MERCHANTS.get(shop) === "shopping"))
  if (lower.some(moves) && !bought) {
    const out = comesOut(lower)
    return entry(toSavings(amount, out || lower.some((w) => WITHDRAW_WORDS.has(w)), savingsNote(note, out), hidden))
  }
  const about = refundFor(lower)
  if (about !== null) {
    return entry({ amount, income: true, note, ...(about ? spentOn(about, amount) : { category: "other" as const }) })
  }
  // The learned guess can say income too, for a note that was income last time.
  const income = plus || isEarned(lower) || guess(note, amount) === "income"
  const read = entry({ amount, income, note, ...(income ? { category: "income" as const } : spentOn(note, amount)) })
  return (passed || eitherWay(lower)) && !income ? { ...read, maybeIn: true } : read
}

/** A savings note without the words that only say it's about savings: "ipon para sa laptop" is "laptop". */
const savingsNote = (note: string, out = false) =>
  note
    .split(/\s+/)
    .filter((w) => {
      const word = wordsOf(w)[0] ?? ""
      return !SAVE_WORDS.has(word) && !WITHDRAW_WORDS.has(word) && !SAVING_FILLER.has(word) && !(out && OUT_WORDS.has(word))
    })
    .join(" ")

/** Money into savings, or out with `income`, for the goal the note names. */
function toSavings(amount: number, income: boolean, note: string, hidden: Hidden): Draft {
  const goal = note ? hidden.goalIn(note) : null
  return { amount, income, note, category: "savings", ...(goal ? { goal } : {}) }
}

/**
 * Something savings paid for: "laptop 45000 from savings", "dinner 1200 split 3 from japan trip". What's left without the words
 * for savings is read as any line is, and what paid is added to it. Null when nothing was bought, or it didn't come from there.
 */
function readPaid(line: string, context: Inside): Reading | null {
  const { savings, hidden, people } = context
  const source = sourceIn(line, hidden)
  if (!source) return null
  const words = wordsOf(line)
  const found = takeAmount(line.split(" "), context.today)
  if (!found) return null
  const named = line.split(" ").find((w) => hidden.show(w) !== w) ?? ""
  const taken = (): Reading | null => (source.goal ? { kind: "entry", date: null, draft: { ...toSavings(found.amount, true, noteOf([named]), hidden), goal: source.goal } } : null)
  // Somebody's name is theirs first, and borrowing is never from a goal.
  const name = fold(hidden.show(named))
  const theirs = !source.said && (PERSONS.has(name) || people.some((p) => fold(p.name) === name) || /\b(?:borrow(?:ed)?|h(?:in)?iram|humiram)\b/.test(words.join(" ")))
  // A goal's name alone could be a person's, or a shop's. Then the line has to say that something was bought.
  const other = (): Reading => oneLine(hidden.show(line), { ...context, hidden: hideGoals("", NO_POTS) })
  if (onlyOut(words)) return words.some((w) => WITHDRAW_WORDS.has(w)) ? null : theirs ? other() : taken()
  const about = wordsOf(source.rest).filter((w) => !isAmount(w))
  if (about.every((w) => ACCOUNTS.has(w) || SAVE_WORDS.has(w) || w === "cash" || w === "to" || w === "sa")) {
    return theirs ? other() : taken()
  }
  if (source.said && EARNS.test(about.join(" "))) return { kind: "entry", date: null, draft: toSavings(found.amount, false, about.join(" "), hidden) }
  if (!source.said) {
    const plain = other()
    if (plain.kind !== "entry" || !isExpense(plain.draft) || plain.maybeIn || (plain.draft.people && isLoan(plain.draft))) return plain
  }
  const bought = readWords(source.rest.split(/\s+/), { ...context, guess: (note, amount) => (context.guess(note, amount) === "income" ? "other" : context.guess(note, amount)) })
  if (bought.kind !== "entry") return bought
  const { draft } = bought
  const part = source.part ? parseAmount(source.part) : null
  if (!isExpense(draft)) return source.said ? null : other()
  // Lending from savings is for whoever has it now, not for a goal that shares the name.
  const goal = source.goal ?? (isLoan(draft) ? null : hidden.goalIn(draft.note))
  return { kind: "entry", date: null, draft: { ...draft, ...paidFrom(draft.amount, goal, savings, !!source.goal), ...(part && part < draft.amount ? { covered: part } : {}) } }
}

/** From this much, money Tally can't place may well be money that came in. */
const WORTH_ASKING = 100_000

/** Whether to offer that a line came in: its words leave it open, or it's a large amount for something Tally doesn't know. */
export const maybeIncome = ({ draft: d, maybeIn }: EntryReading, unknown: boolean) =>
  !!maybeIn || (unknown && isExpense(d) && d.category === "other" && !!d.note && !d.people && !d.parts && d.amount >= WORTH_ASKING && !WENT_OUT.test(fold(d.note)) && !NOT_PAY.test(fold(d.note)))

/** "transfer 500 from savings to japan trip": one entry out and one in, or null. */
function movedBetween(words: string[], { hidden, today, savings }: Inside): EntryReading[] | null {
  const move = moveIn(words.join(" "), hidden)
  const found = move && takeAmount(words, today)
  if (!found) return null
  const name = (id: string | null) => (id ? savings.goals.find((g) => g.goal.id === id)!.goal.name.toLowerCase() : "")
  const entry = (income: boolean, goal: string | null): EntryReading => ({
    kind: "entry",
    date: null,
    draft: { amount: found.amount, income, note: name(goal), category: "savings", ...(goal ? { goal } : {}) },
  })
  return [entry(true, move.from), entry(false, move.to)]
}

/** What of something is yours when `payer` had a share too: "dinner 1200 split with ana, ben paid" is for three. */
function yourPart(draft: Draft, payer: string): number {
  const others = draft.people ?? []
  const each = Math.floor(draft.amount / (others.length + 1))
  const named = others.length > 0 && others.every((p) => p.name && p.name !== payer && Math.abs(p.amount - each) <= 1)
  return named ? draft.amount - shareEvenly(draft.amount, [...others.map((p) => p.name), payer]).reduce((n, p) => n + p.amount, 0) : mine(draft)
}

/**
 * "dinner 1200 split 3 ana paid": what you had is spent, and as much is owed to her. They're entries of their own, so the
 * dinner is in Food, nothing left your hand, and paying her back later settles it. Null when nobody paid for you, and unless
 * it was `asked`, when the words could mean something else.
 */
function paidForYou(words: string[], context: Inside, asked = false): EntryReading[] | null {
  const found = paidBy(words, context.people, isAmount)
  if (!found) return null
  const things = readPieces(found.rest, context) ?? [oneLine(found.rest.join(" "), context)]
  const isBought = (r: Reading): r is EntryReading => r.kind === "entry" && isExpense(r.draft) && !isLoan(r.draft) && r.draft.goal === undefined && !(r.draft.people && r.draft.parts)
  if (!things.every(isBought)) return null
  const { name, sure } = found
  const yours = things.map((r) => yourPart(r.draft, name))
  const amount = yours.reduce((a, b) => a + b, 0)
  if (yours.some((n) => n <= 0)) return null
  if (!sure && !asked) {
    // Somebody who owes you that much and "paid" is as likely to have paid you back, and a name Tally hasn't met may not be one.
    const met = context.people.find((p) => p.name === name)
    if (!met || met.balance >= amount) return null
  }
  const spent = things.map((r, i): EntryReading => {
    const { people: _, ...draft } = r.draft
    return { ...r, draft: { ...draft, amount: yours[i] } }
  })
  const note = `${things.map((r) => r.draft.note).join(" and ")}, ${name} paid`
  return [...spent, { kind: "entry", date: things[0].date, draft: { amount, income: true, note, category: "income", people: [{ name, amount }] } }]
}
/** "ana paid", with nothing about what for: then it's about all of the line. */
const onlyWhoPaid = (piece: string, { people }: Inside) => paidBy(["it", "1", ...piece.split(" ")], people, isAmount)?.rest.join(" ") === "it 1"

/** "save 500 laptop, 300 japan": one saving for each goal. Null unless every piece names its own. */
function forEachGoal(words: string[], context: Inside): EntryReading[] | null {
  if (!context.savings.goals.length || !SAVE_WORDS.has(fold(words[0] ?? ""))) return null
  const pieces = words
    .slice(1)
    .join(" ")
    .split(JOINED)
    .flatMap((p) => runs(p, context.today, () => true))
  const readings = pieces.map((p) => oneLine(`save ${p}`, context)).filter((r): r is EntryReading => r.kind === "entry" && r.draft.category === "savings" && !r.draft.income && !!r.draft.goal)
  return pieces.length > 1 && new Set(readings.map((r) => r.draft.goal)).size === pieces.length ? readings : null
}

/** "sahod 18000, rent 8000, save 2000 laptop": what's put aside from the pay is one more thing, and not all of it. */
function paidAndSaved(words: string[], context: Inside): (EntryReading | LaterReading)[] | null {
  const at = words.findIndex((w, i) => i > 0 && SAVE_WORDS.has(fold(w)))
  if (at < 0 || comesOut(wordsOf(words.join(" ")))) return null
  const [came, kept] = [words.slice(0, at), words.slice(at)].map((part) => {
    const said = part.join(" ").replace(/[,;]$/, "").split(" ")
    return readPieces(said, context) ?? [oneLine(said.join(" "), context)]
  })
  const isRead = (r: Reading): r is EntryReading | LaterReading => r.kind === "entry" || r.kind === "later"
  if (!came.every(isRead) || !kept.every(isRead) || kept[0].draft.category !== "savings") return null
  const [{ draft: pay }] = came
  return pay.income && pay.category === "income" && !pay.people && !pricesIn(`- ${pay.note}`, context.today).length ? [...came, ...kept] : null
}

/**
 * The things a line says when it's several, each read by itself. Null unless every piece is words with a price, all on the
 * same side, so "gifts 500, 10 kids" and "fish and chips 200" stay one.
 */
function readPieces(words: string[], context: Inside, opened = false): (EntryReading | LaterReading)[] | null {
  // "lunch 150, coffee 90 paid by ana": she paid for the coffee. Said by itself at the end, for both. A receipt is one thing.
  const things = words.join(" ").split(/[,;]\s+/)
  const receipt = words.some((w) => w.includes(":"))
  const theirs = things.length < 2 || receipt || onlyWhoPaid(things.at(-1)!, context) ? paidForYou(words, context) : null
  if (receipt) return theirs
  const known = theirs ?? movedBetween(words, context) ?? forEachGoal(words, context) ?? paidAndSaved(words, context)
  if (known) return known
  // Money that came in and loans say what they are in too many ways for a list, so the piece is read. Once: it's asked again.
  const heard = new Map<string, boolean>()
  const says = (p: string) => {
    let known = heard.get(p)
    if (known === undefined) {
      const read = saysWhat(p) || isTotal(p.split(" ")) || oneLine(p, context)
      heard.set(p, (known = read === true || (read.kind === "entry" && (read.draft.income || isLoan(read.draft)))))
    }
    return known
  }
  for (const between of [JOINED, /[,;]\s+/]) {
    const all = words
      .join(" ")
      // "milk 95, eggs 90 = 185" ends in its total.
      .replace(/ = ?(?=\S+$)/, ", total ")
      // "shopee 599, less voucher 50, grab 180": the voucher is part of the first.
      .replace(/[,;] (?=(?:less(?: [a-z]+){0,2}|(?:senior |pwd )?(?:voucher|discount|tawad)) \S*\d)/gi, " ")
      .split(between)
      .flatMap((p) => runs(onlyFee(p.split(" "))?.join(" ") ?? p, context.today, says, opened))
      .map((p) => eachPrice(p.split(" ")))
    const total = all.find(isTotal)
    const priced = all.filter((p) => !isTotal(p))
    // "transfer to bpi 5000, lunch 150": your own money moved, and a lunch.
    const pieces = priced.filter((p) => {
      const found = takeAmount(p, context.today)
      return !found || !stopOf(found)
    })
    // Each piece may name its own day: "lunch 150 kahapon, coffee 90".
    const bare = pieces.map((p) => {
      const { words: dated } = takeDate(p, context.today, isAmount, true)
      const words = paidBy(dated, context.people, isAmount)?.rest ?? dated
      const rest = sourceIn(words.join(" "), context.hidden)?.rest ?? ""
      // Savings paid a part in "laptop 45000, 30000 from savings". In "kuha sa ipon 2000, lunch 150" they paid for nothing here.
      const apart = isAmount(rest) && (onlyOut(words.map(fold)) || pieces.every((q) => q === p || (takeAmount(q, context.today)?.amount ?? 0) < worth(rest)!))
      const paid = rest && !apart ? rest : words.join(" ")
      // "dinner 900 split 3, grab 240": what's left without the split ends in its price.
      const shared = takeSplit(paid, context.people, parseAmount)
      const left = (shared && "rest" in shared ? shared.rest : paid).split(" ")
      return /^(?:each|ea|apiece)$/i.test(left.at(-1) ?? "") ? left.slice(0, -1) : left
    })
    const priceLast = (p: string[]) => p.length > 1 && isAmount(p.at(-1)!) && !isLabel(fold(p.at(-2)!), worth(p.at(-1)!)!)
    const priceFirst = (p: string[]) => p.length > 1 && isAmount(p[0]) && !isAmount(p.at(-1)!)
    // Among prices that come last, one may stand elsewhere: "grab 180 going home, dinner 250", but only between commas, for
    // "grab 180 h and m 500". One that comes first can't be how many, as in "rent 5k, 2k kuryente", and in "save 500 laptop,
    // 300 shoes" it goes on with the saving.
    const isPrice = (p: string[], i: number) => bare.slice(0, i).every(priceLast) && worth(p[0])! > countOf(thingIn(wordsOf(p.slice(1).join(" ")))).most * 100
    const either = (p: string[], i: number) => priceLast(p) || (prices(p, context.today).filter(Boolean).length === 1 && says(p.join(" ")) && (isAmount(p[0]) ? isPrice(p, i) : between !== JOINED))
    if (priced.length < 2 || !pieces.length || !(bare.every(priceFirst) || bare.every(either))) continue
    // "dinner 1200 split 3, ana paid 400" is her part of it, and not another ₱400 spent.
    const herPart = (p: string[]) => /^\p{L}+ (?:already )?paid$/u.test(about(p)) && !!takeSplit(pieces[0].join(" "), context.people, parseAmount)
    if (priced.some((p, i) => i && (PAYING.test(about(p)) || herPart(p)))) return null
    // "dinner 1200, ana 400": a share of the dinner, not something else bought. In "sahod 18000, mama 3000" she was given it.
    const met = (p: string[]) => context.people.some((k) => k.name && fold(k.name) === about(p))
    const [first, ...others] = pieces
    const sum = (list: string[][]) => list.reduce((n, p) => n + (takeAmount(p, context.today)?.amount ?? 0), 0)
    if (others.length && others.every(met) && !met(first) && sum(others) < sum([first]) && !isEarned(wordsOf(about(first)))) return null
    let { savings } = context
    const each = pieces.map((p) => {
      const theirs = paidForYou(p, { ...context, savings })
      if (theirs) return theirs
      const read = oneLine(p.join(" "), { ...context, savings })
      if (read.kind === "entry") savings = after(savings, read.draft)
      return [read]
    })
    const readings = each.flat()
    if (!readings.every((r): r is EntryReading | LaterReading => r.kind === "entry" || r.kind === "later")) continue
    // "palengke 850 baboy 380 gulay 120 isda 350" is one receipt: the shop's total, and what it was for.
    if (others.length > 1 && sum(others) === sum([first]) && wordsOf(about(first)).some((w) => isShop(canonical(w)))) {
      const plain = (p: string[]) => p.join(" ").replace(/[()]/g, "")
      const receipt = oneLine(`${plain(first)}: ${others.map(plain).join(", ")}`, context)
      // All in one category, the line as one entry keeps what was bought in its note.
      return receipt.kind === "entry" && receipt.draft.parts ? [receipt] : null
    }
    // A total only says again what the others come to. One that doesn't add up is for the line to show.
    if (total && !total.some((w) => worth(w) === readings.reduce((n, r) => n + r.draft.amount, 0))) return null
    // "lunch 150, utang ni ana 500" is two things. "Dinner 1200, ana owes me 400" is her share, and the 300 of "lent ana 500,
    // ben 300" is lent as well: a new word after a loan may be a name. After "bayad utang ni ana 500" it's something bought.
    const lends = ({ draft: d }: EntryReading | LaterReading) => isLoan(d) && !(d.income && wordsOf(d.note).some((w) => PAID.has(w)))
    const before = (i: number) => each[i - 1][0] as EntryReading | LaterReading
    if (pieces.every((p, i) => !i || !lends(before(i)) || says(p.join(" ")))) return readings
  }
  return null
}

/**
 * Several entries typed on one line: "lunch 150, coffee 90", "jeep 13 tricycle 20". A date at either end is for all of
 * them, and one inside a piece is for that piece. One entry when the rest is nothing to log, or a receipt's parts. Null when
 * there's only one thing in it, or when any of it is for a day ahead.
 */
export const readMany = (text: string, context: Context): EntryReading[] | null => reading(text, context, several)

/** The same line if somebody else paid, for when its words leave that open: "lunch 150 ana paid". Null when they don't. */
export const readPaidBy = (text: string, context: Context): EntryReading[] | null =>
  reading(text, context, (line, inside) => {
    const { words, date } = takeDate(split(line), inside.today, isAmount, true)
    const pair = date && date > inside.today ? null : paidForYou(words, inside, true)
    return pair && pair.map((r) => ({ ...r, date: r.date ?? date }))
  })

function several(text: string, context: Inside): EntryReading[] | null {
  const { today } = context
  const typed = split(text)
  const { words, date, said, period } = takeDate(typed, today, isAmount, true)
  if (date && date > today && !period) return null
  const pieces = readPieces(words, context, !!date && words[0] !== typed[0])
  if (!pieces?.every((r): r is EntryReading => r.kind === "entry")) return null
  if (!period) return pieces.map((r) => ({ ...r, date: r.date ?? date }))
  // The days of a trip are for all of it: "dec 3 to 5 hotel 6000, food 2000". Others are only about the thing beside them, as in
  // "lunch 150, sahod dec 1 to 7 3500", and when that has to wait for its day, so does the line.
  const beside = period.opens ? 0 : pieces.length - 1
  const stays = pieces.map((r) => !!date && isStay(r.draft, date, today))
  if (date && date > today && stays[beside]) return null
  const trip = date && date <= today && stays.includes(true)
  return pieces.map((r, i) => (trip || i === beside ? { ...r, draft: { ...r.draft, note: `${r.draft.note} ${said}`.trim() }, date: r.date ?? (trip ? date : null) } : r))
}

/** What a chat app puts before each message it copies: "[24/12/2026, 9:41:05 PM] Ana: ", "12/24/26, 21:41 - Ana: ". */
const SENT = /^[\u200e\u200f]*\[?(\d{1,2})[/.-](\d{1,2})[/.-](?:20)?(\d\d),?\s+\d{1,2}[:.]\d\d(?:[:.]\d\d)?\s*(?:[ap]\.?m\.?)?\]?\s*(?:- )?[^:]{1,40}:\s+/iu
/** The day it was sent. Phones write the day or the month first: it's the one that has been, and the later of two. */
const sentOn = ([, a, b, year]: RegExpExecArray, today: string) =>
  [`${b}-${a}`, `${a}-${b}`]
    .map((d) => `20${year}-${d.replace(/\b\d\b/g, "0$&")}`)
    .filter((d) => isRealDay(d) && d <= today)
    .sort()
    .at(-1) ?? null

/**
 * Several lines at once, as pasted from a chat or a note. A line that is only a day or a period says when the ones after it were.
 * Bullets and numbering come off. Totals, and lines that aren't entries, are left out and counted.
 */
export function readLines(text: string, context: Context) {
  const readings: EntryReading[] = []
  let day: string | null = null
  let skipped = 0
  let { savings } = context
  for (const whole of text.split(/\r?\n/)) {
    if (!whole.trim()) continue
    const sent = SENT.exec(whole)
    if (sent) day = sentOn(sent, context.today)
    const line = sent ? whole.slice(sent[0].length) : whole
    const heading = readHeading(line.trim(), context.today)
    if (heading) {
      day = heading
      continue
    }
    const said = line.replace(/^\s*([-•*]|\d{1,2}[.)])\s+/, "")
    for (const read of TOTAL.test(line.trim()) || isTotal(split(line)) ? [null] : (readMany(said, { ...context, savings }) ?? [readLine(said, { ...context, savings })])) {
      // What's under a day still to come hasn't been spent.
      if (read?.kind === "entry" && (read.date ?? day ?? "") <= context.today) {
        readings.push({ ...read, date: read.date ?? day })
        savings = savings && after(savings, read.draft)
      } else skipped++
    }
  }
  return { readings, skipped }
}
