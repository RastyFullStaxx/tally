// The part of the line reader that knows about other people: lent, borrowed, paid back, and bills split with friends.
import type { Entry, Share } from "./model.ts"
import { capitalize } from "./format.ts"
import { shareEvenly, shareWith } from "./people.ts"
import { fold } from "./words.ts"

export type Known = readonly { name: string; balance: number }[]
type Moved = Pick<Entry, "amount" | "income" | "note" | "category" | "people">

const words = (text: string) => new Set(text.split(" "))
const LENT = words("lent lend pahiram pinahiram nagpahiram pautang pinautang nagpautang")
const BORROW = words("borrowed borrow hiram nanghiram humiram utang nangutang umutang")
const PAID = words("paid pays returned return payment bayad nagbayad binayaran repaid")
const OWES = words("owes owe")
const ME = words("me i ako akin")
const AND = words("and at tsaka")
/** The words a name comes right after. */
const BEFORE_NAME = words("to kay kina si sina ni nina from")
/** Never a name. */
const NOT_NAME = new Set([...ME, ...AND, ...BEFORE_NAME, ...words("ko sa for with back by of on noong my ng na muna lang pa money cash pera utang the")])

const clean = (word: string) => word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")
const nameOf = (parts: string[]) =>
  parts
    .map((w) => capitalize(clean(w)))
    .join(" ")
    .trim()

/** Money that only passes through: all of it belongs to the balances of these people, in equal parts. */
const loan = (amount: number, income: boolean, names: string[], note: string): Moved => ({
  amount,
  income,
  note,
  category: income ? "income" : "other",
  // A centavo can't be split: whoever it doesn't reach isn't part of it.
  people: names.map((name, i) => ({ name, amount: Math.floor(amount / names.length) + (i < amount % names.length ? 1 : 0) })).filter((p) => p.amount > 0),
})

/**
 * Reads lending, borrowing and paying back from the words left once the amount is taken out. Null when the line is about
 * something else: paying someone you owe nothing is ordinary spending, and money from someone who owes you nothing is income.
 */
export function readPeople({ amount, rest, plus }: { amount: number; rest: string[]; plus: boolean }, note: string, people: Known): Moved | null {
  const plain = rest.map((w) => fold(w).replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}/]+$/gu, ""))
  const find = (set: ReadonlySet<string>, from = 0) => plain.findIndex((w, i) => i >= from && set.has(w))

  /** Someone Tally has met whose name starts at this word. */
  const known = (from: number) => {
    const text = plain.slice(from).join(" ")
    return people.find((p) => p.name && (fold(p.name) === text || text.startsWith(`${fold(p.name)} `)))
  }
  /** Where a name starts: after "to", "kay" or "ni" when there is one, else at the first word that could be one. */
  const start = (from: number) => {
    const lead = plain.findIndex((w, i) => i >= from && BEFORE_NAME.has(w) && plain[i + 1] !== undefined && !NOT_NAME.has(plain[i + 1]))
    return lead >= 0 ? lead + 1 : plain.findIndex((w, i) => i >= from && !!clean(w) && !NOT_NAME.has(w))
  }
  /** The people named from this word on: one, or several joined by "and" or a comma. */
  const named = (from: number): string[] => {
    const names: string[] = []
    for (let i = start(from); i >= 0 && i < plain.length;) {
      const met = known(i)
      names.push(met?.name ?? nameOf([rest[i]]))
      const next = i + (met ? met.name.trim().split(/\s+/).length : 1)
      const joined = AND.has(plain[next]) || /^[&+]$/.test(rest[next] ?? "")
      if (!joined && !rest[next - 1].endsWith(",")) break
      i = joined ? next + 1 : next
    }
    return names.filter(Boolean)
  }
  /** Who a line starts with, up to its verb: "ana", "tita baby", "ana and ben". */
  const before = (verb: number): string[] => {
    // "may utang" is "has a debt". Anywhere else May is a person.
    const end = plain[verb] === "utang" && plain[verb - 1] === "may" ? verb - 1 : verb
    const names: string[][] = [[]]
    for (let i = 0; i < end; i++) {
      if (AND.has(plain[i]) || /^[&+]$/.test(rest[i])) names.push([])
      else if (!NOT_NAME.has(plain[i])) names[names.length - 1].push(rest[i])
      if (rest[i].endsWith(",")) names.push([])
    }
    return names.map((n) => nameOf(n.slice(0, 2))).filter(Boolean)
  }
  const move = (income: boolean, names: string[]) => (names.length ? loan(amount, income, names, note) : null)

  const lent = find(LENT)
  if (lent >= 0) {
    // "ana lent me", "pinahiram ako ni ana": you borrowed. "nagpahiram ako kay ana": you lent.
    const toMe = plain[lent + 1] === "me" || (plain[lent + 1] === "ako" && !plain.includes("kay"))
    if (!toMe) return move(false, named(lent + 1))
    const from = before(lent)
    return move(true, from.length ? from : named(lent + 1))
  }

  const owes = find(OWES)
  if (owes >= 0) return ME.has(plain[0]) && owes === 1 ? move(true, named(owes + 1)) : ME.has(plain[owes + 1]) ? move(false, before(owes)) : null

  const borrowed = find(BORROW)
  if (borrowed >= 0 && find(PAID) < 0) {
    // "from mama", "kay mama": you borrowed. "ana borrowed", "utang ni ana": she did.
    const source = plain.findIndex((w, i) => i > borrowed && (w === "from" || w === "kay") && !ME.has(plain[i + 1]))
    if (source >= 0) return move(true, named(source))
    const who = before(borrowed)
    return move(false, who.length ? who : find(words("ni si nina sina"), borrowed) >= 0 ? named(borrowed + 1) : [])
  }

  const paid = find(PAID)
  if (paid < 0 && !plus) return null
  const back = plain.includes("back") || borrowed >= 0
  const later = known(start(paid + 1))
  // "ana paid 500", "bayad ni ana", "binayaran ako ni ana", "+500 ana": theirs. "paid back mama", "binayaran ko si mama": yours.
  const byThem = find(words("ni nina"), paid + 1) >= 0 || (find(words("si sina"), paid + 1) >= 0 && !plain.includes("ko"))
  if (plus || byThem || (paid > 0 && !NOT_NAME.has(plain[0]))) {
    const who = known(0) ?? later
    if (who && who.balance > 0) return { amount, income: true, note, category: "income", people: [{ name: who.name, amount: Math.min(amount, who.balance) }] }
    return back && paid > 0 ? move(true, before(paid)) : null
  }
  if (later && later.balance < 0) return { amount, income: false, note, category: "other", people: [{ name: later.name, amount: Math.min(amount, -later.balance) }] }
  return back ? move(false, named(paid + 1).slice(0, 1)) : null
}

export type Split = { rest: string; share: (amount: number) => Share[] }

/** "dinner 1200 split 3", "dinner 1200 split with ana, ben", "dinner 1200 ana owes 400". Null when it isn't one. */
export function takeSplit(text: string, people: Known, parseAmount: (word: string) => number | null): Split | null {
  const count = /(?:^|\s)(?:split|hati|kkb)\s+(?:by\s+|sa\s+)?(\d{1,2})(?:\s+ways?)?(?=\s|$)/i.exec(text)
  if (count && Number(count[1]) >= 2 && Number(count[1]) <= 20) return { rest: text.replace(count[0], " ").trim(), share: (n) => shareWith(n, Number(count[1])) }

  // From the end, one person at a time: "ana owes 400, ben owes 400".
  const owed: Share[] = []
  let rest = text
  for (;;) {
    const m = /(?:^|[\s,])(\p{L}+)\s+owes?(?:\s+me)?\s+(\S+)\s*$/iu.exec(rest)
    const amount = m && !ME.has(fold(m[1])) && parseAmount(m[2])
    if (!m || !amount) break
    owed.unshift({ name: nameOf([m[1]]), amount })
    rest = rest
      .slice(0, m.index)
      .trim()
      .replace(/(\s+and|\s*[,&])$/i, "")
  }
  if (owed.length) return { rest, share: () => owed }

  const names = /(?:^|\s)(?:split|hati|kkb)\s+((?:with|w\/|kay|ni|kina)\s+)?(\p{L}[\p{L}\s,&/+.-]*)$/iu.exec(text)
  if (!names) return null
  const met = (name: string) => people.some((p) => fold(p.name) === fold(name))
  const listed = names[2].split(/\s*(?:,|&|\+|\/|\s(?:and|at|tsaka)\s)\s*/i).filter(Boolean)
  const who = (listed.length === 1 && !met(listed[0]) ? listed[0].split(/\s+/) : listed).filter((w) => !NOT_NAME.has(fold(w)))
  // Bare names need to be people Tally has met, so "25000 split type aircon" stays an air conditioner.
  if (!who.length || (!names[1] && !who.every(met))) return null
  return {
    rest: text.slice(0, names.index).trim(),
    share: (n) =>
      shareEvenly(
        n,
        who.map((w) => nameOf(w.split(/\s+/)))
      ),
  }
}
