// The part of the line reader that knows about other people: lent, borrowed, paid back, and bills split with friends.
import type { Entry, Share } from "./model.ts"
import { capitalize } from "./format.ts"
import { shareEvenly, shareWith } from "./people.ts"
import { fold } from "./words.ts"

export type Known = readonly { name: string; balance: number }[]
type Moved = Pick<Entry, "amount" | "income" | "note" | "category" | "people">

const JOIN = new Set("to kay si ni from for with me i ako ko sa back by of".split(" "))
const LENT = new Set("lent lend pahiram pinahiram pautang pinautang".split(" "))
const BORROW = new Set("borrowed borrow hiram nanghiram humiram utang nangutang umutang".split(" "))
const PAID = new Set("paid pays returned return payment bayad nagbayad binayaran repaid".split(" "))

const nameOf = (words: string[]) =>
  words
    .map((w) => capitalize(w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")))
    .join(" ")
    .trim()

/** Money that only passes through: the whole amount belongs to that person's balance. */
const loan = (amount: number, income: boolean, name: string, note: string): Moved => ({ amount, income, note, category: income ? "income" : "other", people: [{ name, amount }] })

/**
 * Reads lending, borrowing and paying back from the words left once the amount is taken out. Null when the line is about
 * something else: paying someone you owe nothing is ordinary spending, and money from someone who owes you nothing is income.
 */
export function readPeople({ amount, rest, plus }: { amount: number; rest: string[]; plus: boolean }, note: string, people: Known): Moved | null {
  const plain = rest.map((w) => fold(w).replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}/]+$/gu, ""))
  const known = (words: string[]) => {
    const text = words.join(" ")
    return people.find((p) => p.name && (fold(p.name) === text || text.startsWith(`${fold(p.name)} `)))
  }
  const named = (from: number) => {
    let i = from
    while (i < plain.length && JOIN.has(plain[i])) i++
    return i < plain.length ? nameOf([rest[i]]) : null
  }

  const lent = plain.findIndex((w) => LENT.has(w))
  if (lent >= 0) {
    const name = known(plain.slice(lent + 1).filter((w) => !JOIN.has(w)))?.name ?? named(lent + 1)
    return name ? loan(amount, false, name, note) : null
  }

  const borrowed = plain.findIndex((w) => BORROW.has(w))
  if (borrowed >= 0 && !plain.some((w) => PAID.has(w))) {
    // "from mama", "kay mama": you borrowed. "ana borrowed", "utang ni ana": she did.
    const source = plain.findIndex((w, i) => i > borrowed && (w === "from" || w === "kay"))
    if (source >= 0) {
      const name = named(source + 1)
      return name ? loan(amount, true, name, note) : null
    }
    const before = rest.slice(0, borrowed).filter((_, i) => !JOIN.has(plain[i]))
    const owner = plain.findIndex((w, i) => i > borrowed && (w === "ni" || w === "si"))
    const name = before.length ? nameOf(before.slice(0, 2)) : owner >= 0 ? named(owner + 1) : null
    return name ? loan(amount, false, name, note) : null
  }

  const paid = plain.findIndex((w) => PAID.has(w))
  if (paid < 0 && !plus) return null
  const back = plain.includes("back") || plain.some((w) => BORROW.has(w))
  const later = known(plain.slice(paid + 1).filter((w) => !JOIN.has(w)))
  // "ana paid 500", "bayad ni ana", "+500 ana": theirs. "paid back mama", "bayad kay mama": yours.
  const theirs = plus || (paid > 0 && !JOIN.has(plain[0])) || plain[paid + 1] === "ni" || plain[paid + 1] === "si"
  if (theirs) {
    const who = known(plain) ?? later
    if (who && who.balance > 0) return { amount, income: true, note, category: "income", people: [{ name: who.name, amount: Math.min(amount, who.balance) }] }
    return back && paid > 0 ? loan(amount, true, nameOf(rest.slice(0, paid).slice(0, 2)), note) : null
  }
  if (later && later.balance < 0) return { amount, income: false, note, category: "other", people: [{ name: later.name, amount: Math.min(amount, -later.balance) }] }
  const name = back ? named(paid + 1) : null
  return name ? loan(amount, false, name, note) : null
}

export type Split = { rest: string; share: (amount: number) => Share[] }

/** "dinner 1200 split 3", "dinner 1200 split with ana, ben", "dinner 1200 ana owes 400". Null when it isn't one. */
export function takeSplit(text: string, people: Known, parseAmount: (word: string) => number | null): Split | null {
  const count = /(?:^|\s)(?:split|hati|kkb)\s+(?:by\s+|sa\s+)?(\d{1,2})(?=\s|$)/i.exec(text)
  if (count && Number(count[1]) >= 2 && Number(count[1]) <= 20) return { rest: text.replace(count[0], " ").trim(), share: (n) => shareWith(n, Number(count[1])) }

  const owes = /(?:^|[\s,])(\p{L}+)\s+owes?(?:\s+me)?\s+(\S+)\s*$/iu.exec(text)
  const owed = owes && parseAmount(owes[2])
  if (owes && owed) return { rest: text.slice(0, owes.index).trim(), share: () => [{ name: nameOf([owes[1]]), amount: owed }] }

  const names = /(?:^|\s)(?:split|hati|kkb)\s+((?:with|w\/|kay|ni|kina)\s+)?(\p{L}[\p{L}\s,&/+.-]*)$/iu.exec(text)
  if (!names) return null
  const listed = names[2].split(/\s*(?:,|&|\+|\/|\s(?:and|at|tsaka)\s)\s*/i).filter(Boolean)
  const who = listed.length === 1 ? listed[0].split(/\s+/) : listed
  // Bare names need to be people Tally has met, so "25000 split type aircon" stays an air conditioner.
  if (!names[1] && !who.every((w) => people.some((p) => fold(p.name) === fold(w)))) return null
  return {
    rest: text.slice(0, names.index).trim(),
    share: (n) =>
      shareEvenly(
        n,
        who.map((w) => nameOf(w.split(/\s+/)))
      ),
  }
}
