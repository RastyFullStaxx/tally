// Who paid, when it wasn't you: "dinner 1200 split 3 ana paid", "abono ni ana sa lunch 150", "i owe ana 400 for dinner". What
// you had is yours all the same, so the line without the payer is read like any other. Where "ana paid" could as well mean
// that she gave you her part, it's hers.
import { ACCOUNTS, KNOWN, canonical, fold } from "../words.ts"
import { ABONO, ADVERBS, AND, type Known, ME, NOT_NAME, PAID, PAYERS, PERSONS, SOFTENERS, TITLES, isNobody, mentionsLoan, nameOf, readPeople, words } from "./people-line.ts"
import { isMonthName } from "./when.ts"

/** `sure` is false when it could mean something else: that she paid you, or a word that isn't a name. */
export type Payer = { name: string; rest: string[]; sure: boolean }

/** Verbs for whoever paid a bill. */
const PAYS = words("paid covered nagbayad bumayad")
/** Between who paid and what for: "ana paid for my lunch", "si ana muna nagbayad ng dinner". */
const FOR_IT = words("for ng sa para my our the ang yung muna first ko natin namin")
/** What may still follow "ana paid" at the end of a line: "first", "all of it", "via gcash". */
const AFTER = words("muna first now it all of lahat everything samin amin the bill via thru through using with in by cash card credit debit")
/** With these it was you she paid, or only her own part: "ana paid me", "ana paid her share", "ana nagbayad na". */
const SETTLED = /^(?:me|us|ako|kami|back|her|his|their|hers|niya|nila|na|sakin|saken|akin)\b/
/** Said of a payment, and never who made it: "rent 5000 already paid". */
const NOT_WHO = new Set([...ADVERBS, ...PAYERS, ...words("all half partly partially late cash online auto everyone everybody each company employer work balance total amount dues we who")])

/** A line, and what can be asked of it. */
function lineOf(typed: string[], people: Known, isAmount: (word: string) => boolean) {
  const plain = typed.map((w) => fold(w).replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}/]+$/gu, ""))
  const met = (i: number) => people.find((p) => p.name && ` ${plain.slice(i).join(" ")} `.startsWith(` ${fold(p.name)} `))
  /** How many words the name at `i` takes, or 0, and whether it's surely somebody. */
  const nameAt = (i: number): [size: number, sure: boolean] => {
    const [w, next] = [plain[i] ?? "", plain[i + 1] ?? ""]
    if (!w || NOT_NAME.has(w) || NOT_WHO.has(w) || PAYS.has(w)) return [0, false]
    const known = met(i)
    if (known) return [known.name.trim().split(/\s+/).length, true]
    if (TITLES.has(w) && /^\p{L}+$/u.test(next) && !NOT_NAME.has(next) && !PAYS.has(next)) return [2, true]
    if (PERSONS.has(w)) return [1, true]
    return [/^\p{L}{2,}$/u.test(w) && !isNobody(w) && !isMonthName(w) ? 1 : 0, false]
  }
  /** The line with these words in place of what was typed, when something in them was bought. */
  const without = (rest: string[], from: number, size: number, sure = true): Payer | null => {
    // "Lunch ko" and "yung lunch" are lunch.
    const kept = rest.filter((w) => !/^(?:ko|natin|namin|ang|yung|my|our|the)$/.test(fold(w)))
    const said = kept.filter((w) => !isAmount(w)).join(" ")
    return said && kept.some(isAmount) && !mentionsLoan(said) ? { name: met(from)?.name ?? nameOf(typed.slice(from, from + size)), rest: kept, sure } : null
  }
  return {
    typed,
    plain,
    people,
    isAmount,
    nameAt,
    without,
    splits: plain.some((w) => /^(?:split|hati|kkb)$/.test(w)),
    skip: (i: number, set: ReadonlySet<string>) => {
      while (set.has(plain[i])) i++
      return i
    },
    /** Whether these words name something that can be bought, and not only an amount or a debt. */
    buys: (rest: string[]) => {
      const folded = rest.map(fold)
      return !folded.some((w) => PAID.has(w)) && folded.some((_, i) => [1, 2, 3].some((n) => KNOWN.has(canonical(folded.slice(i, i + n).join(" ")))))
    },
  }
}
type Line = ReturnType<typeof lineOf>

/** "paid by ana", "paid by my kuya", "binayaran ni ana lunch ko", "sagot muna ni ana". */
function byThem({ typed, plain, splits, nameAt, without, skip }: Line) {
  const text = (i: number) => plain.slice(i, i + 3).join(" ")
  const at = plain.findIndex((_, i) => /^(?:paid by|covered by|(?:binayaran|nabayaran) ni|sagot muna ni)\b/.test(text(i)) || (splits && /^bayad ni\b/.test(text(i))))
  if (at < 0) return undefined
  const from = at + (text(at).startsWith("sagot") ? 3 : 2) + (/^(?:my|our)$/.test(plain[at + 2]) ? 1 : 0)
  const [size] = nameAt(from)
  return size ? without([...typed.slice(0, at), ...typed.slice(skip(from + size, words("muna first na")))], from, size) : undefined
}

/** "i owe ana 400 for dinner", "dinner 400 utang kay ana". "Utang kay mama 500 pang lunch" is money she lent. */
function owed({ typed, plain, isAmount, nameAt, without, buys }: Line) {
  const at = plain.findIndex((w) => w === "utang" || w === "owe")
  if (at < 0 || plain.some((w) => /^(?:pang|pambayad|pambili|pangbayad)$/.test(w))) return undefined
  const kay = at + (plain[at + 1] === "ko" ? 2 : 1)
  const from = plain[at] === "owe" ? at + 1 : /^(?:kay|kina)$/.test(plain[kay]) ? kay + 1 : -1
  const [size] = from < 0 ? [0] : nameAt(from)
  const before = typed.slice(0, at).filter((_, i) => !/^(?:i|may)$/.test(plain[i]))
  const rest = [...before, ...typed.slice(from + size).filter((w, i) => isAmount(w) || !FOR_IT.has(plain[from + size + i]))]
  return size && buys(rest) ? without(rest, from, size) : undefined
}

/** "ana paid for my lunch 150", "si ana ang nagbayad ng dinner 400", "nagbayad si ana ng dinner 400", "ana muna dinner 400". */
function opening({ typed, plain, splits, nameAt, without, skip, buys }: Line) {
  const verbFirst = PAYS.has(plain[0]) && plain[1] === "si"
  const at = verbFirst ? 2 : plain[0] === "si" ? 1 : 0
  const [size, known] = nameAt(at)
  if (!size) return undefined
  const after = at + size
  const verb = verbFirst ? after - 1 : skip(after, words("ang muna na"))
  const paid = verbFirst || PAYS.has(plain[verb]) ? verb + 1 : plain[after] === "muna" && known ? after + 1 : 0
  if (!paid) return undefined
  const forMe = plain[paid] === "for" && ME.has(plain[paid + 1])
  if (!forMe && SETTLED.test(plain.slice(paid, paid + 1).join(" "))) return null
  const from = forMe ? paid + 2 : skip(paid, FOR_IT)
  const mine = forMe || plain.slice(paid, from).some((w) => /^(?:my|our|ko)$/.test(w))
  if (ME.has(plain[from]) || !(splits || buys(typed.slice(from)))) return undefined
  return without(typed.slice(from), at, size, splits || mine || at > 0 || plain[after] === "muna")
}

/** "dinner 1200 split 3 ana paid", "lunch 150 si ana muna", "dinner ana paid 400", "dinner 400 nagbayad si ana". */
function closing({ typed, plain, isAmount, splits, nameAt, without }: Line) {
  const verb = plain.findLastIndex((w, i) => PAYS.has(w) || (w === "muna" && i > 1))
  if (verb < 1) return undefined
  const named = plain[verb + 1] === "si" ? nameAt(verb + 2)[0] : 0
  if (named && verb + 2 + named === plain.length) return without(typed.slice(0, verb), verb + 2, named)
  const priced = typed.slice(0, verb).some(isAmount)
  const tail = plain.slice(verb + 1).join(" ")
  const more = tail.replace(/\bfor (?:me|us|everyone|now)\b/g, "").split(" ")
  if (verb < 2 || !more.every((w) => !w || AFTER.has(w) || ACCOUNTS.has(w) || (isAmount(w) && !priced))) return SETTLED.test(tail) ? null : undefined
  let end = verb
  while (end > 1 && /^(?:ang|muna|na)$/.test(plain[end - 1])) end--
  for (const n of [3, 2, 1]) {
    const from = end - n
    const [size, known] = from < 1 ? [0, false] : nameAt(from)
    const si = plain[from - 1] === "si"
    if (size !== n || (plain[verb] === "muna" && !si && !known)) continue
    if (AND.has(plain[from - 1])) return null // "ana and ben paid": two people, and nothing says how much each
    return without([...typed.slice(0, si ? from - 1 : from), ...typed.slice(verb + 1).filter(isAmount)], from, size, splits || si || /\bfor (?:me|us)\b/.test(tail))
  }
  return undefined
}

/** "abono ni ana sa lunch 150", "inabonohan ako sa lunch ni ana 150": she advanced it. "Abono ko lunch ni ana" is the other way. */
function advanced({ typed, plain, people, isAmount, without, buys }: Line) {
  if (!plain.some((w) => ABONO.has(w))) return undefined
  const moved = readPeople({ amount: 100, rest: typed.filter((w) => !isAmount(w)), gap: typed.findIndex(isAmount), plus: false }, "", people)
  const name = moved && moved !== "maybe" && "people" in moved && moved.income && moved.people?.length === 1 ? fold(moved.people[0].name).split(" ") : []
  const said = new Set([...ABONO, ...FOR_IT, ...ME, ...SOFTENERS, ...words("ni nina by si sina nag"), ...name])
  const rest = typed.filter((_, i) => !said.has(plain[i]))
  return name.length && buys(rest) ? without(rest, plain.indexOf(name[0]), name.length) : undefined
}

/** In this order. Undefined is "not said this way, ask the next one", and null is "she did pay, and not for you". */
const READERS = [byThem, owed, opening, closing, advanced]

/** Who paid for something of yours, and the line without that. Null when nobody did, or when nothing says what was bought. */
export function paidBy(typed: string[], people: Known, isAmount: (word: string) => boolean): Payer | null {
  const line = lineOf(typed, people, isAmount)
  for (const read of READERS) {
    const found = read(line)
    if (found !== undefined) return found
  }
  return null
}
