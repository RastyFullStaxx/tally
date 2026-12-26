// The part of the line reader that knows about other people: lent, borrowed, paid back, given, and bills split with
// friends. In Tagalog the small words say which way the money went: "bayad ni ana" came from her, "bayad kay ana" went to
// her. When they don't, the reading is a "maybe" and the line asks instead of guessing.
import type { Entry, Share } from "../model.ts"
import { capitalize } from "../format.ts"
import { shareEvenly } from "../people.ts"
import { ACCOUNTS, KNOWN, canonical, fold } from "../words.ts"
import { isMonthName } from "./when.ts"

export type Known = readonly { name: string; balance: number }[]
type Moved = Pick<Entry, "amount" | "income" | "note" | "category" | "people">
/** What the line says, a hint on what to type instead, or "maybe": it reads as spending and could as well have come in. */
type Passed = Moved | { hint: string } | "maybe" | null

const words = (text: string): ReadonlySet<string> => new Set(text.split(" "))
const LENT = words("lent lend pahiram pinahiram nagpahiram pautang pinautang nagpautang")
/** Paid now for someone else, who pays it back. "Abono" is also fertilizer, so these only count beside a name. */
const ABONO = words("abono inabono inabonohan nagabono")
const PASABUY = words("pasabuy pinasabuy nagpasabuy")
const BORROW = words("borrowed borrow hiram hiniram nakahiram nakautang nanghiram humiram utang inutang nangutang umutang")
const RETURNED = words("returned sinoli sinauli isinoli isinauli binalik ibinalik nagsoli nagsauli nagbalik")
export const PAID: ReadonlySet<string> = new Set([...RETURNED, ...words("paid pays return payment downpayment bayad binayad nagbayad bumayad binayaran nabayaran repaid sent gave ambag inambag")])
/** Money given or sent. It never settles what you owe: a gift to someone isn't a payment. */
const GIVEN = words("bigay binigay ibinigay nagbigay binigyan nabigyan padala pinadala ipinadala nagpadala pinadalhan napadalhan nagdeposit nagtransfer")
/** Verbs about whoever got the money: "binayaran ako" is money to you, "binayaran si ana" is money to her. */
const RECEIVER = words("binayaran nabayaran binigyan nabigyan pinadalhan napadalhan")
/** Verbs about whoever did it: "nagpahiram si ana" is money from her. */
const DOER = words("nagpahiram nagpautang nagabono abono")
const OWES = words("owes owe")
const ME = words("me i ako akin sakin saken")
const AND = words("and at tsaka saka pati")
const BY = words("ni nina by")
const SUBJECT = words("si sina")
/** The words a name comes right after. */
const BEFORE_NAME = words("to kay kina si sina ni nina from")
/** Never a name. */
const NOT_NAME = new Set([
  ...ME,
  ...AND,
  ...BEFORE_NAME,
  ...words(
    "a ko sa for with back by of on noong my ng na muna lang pa money cash pera utang the kami tayo namin natin pang pambili pambayad pangbayad bawas kaltas less minus partial half last kanina pay"
  ),
])
/** They take a name after them: "tita baby" is one person. */
const TITLES = words("ate kuya tita tito aling mang lola lolo ninong ninang manang manong")
/** People even when Tally hasn't met them. */
export const PERSONS: ReadonlySet<string> = new Set([
  ...TITLES,
  ...words(
    "mama papa mommy daddy mom dad nanay tatay inay itay anak bunso panganay pamangkin inaanak kapatid pinsan kapitbahay asawa wife husband misis mister friend tropa jowa client customer boss amo he she they siya sila"
  ),
])
const PAYERS = words("client customer boss amo")
/** What money that came in is called: "gift from mama", "baon galing kay papa". Anything else from someone may have been bought. */
const MONEY = words(
  "gift regalo pamasko aguinaldo baon allowance remittance sustento support tulong help ayuda received natanggap nakuha hingi nanghingi humingi hiningi transfer deposit tip christmas xmas pasko birthday bday in gcash maya bpi bdo bank"
)
const GIFTS = words("gift regalo pamasko aguinaldo sustento remittance")
/** On their own these are given as often as they're got. */
const EITHER_WAY = words("pamasko aguinaldo sustento padala remittance")
const ASKED = words("hingi nanghingi humingi hiningi")
/** The act as a thing, which says nothing of whose it was. */
const NOUNS = words("payment downpayment bayad padala bigay return ambag")
const ADVERBS = words("fully already just finally not hindi di")
/** Small words that may follow a verb: "nagbayad na si ana", "abono ulit ni ana". */
const SOFTENERS = words("na muna pala lang daw ng sa ulit uli din rin nga kasi naman kanina")
const BETWEEN = new Set([...SOFTENERS, ...ME, ...words("utang back pera money cash")])
/** Your own money, which nobody gave you: "paid from savings", "bayad galing sa sahod". */
const OWN = new Set([...ACCOUNTS, ...words("savings saving save ipon salary sweldo suweldo sahod bonus")])
/** Known for something else, and as often a person: somebody's name, or somebody you pay. */
const ALSO_PEOPLE = words("apple candy cookie mami maya shell zara yaya kasambahay katulong")
/** They lend for a living, so a "loan to coop" is paid back to them. */
const LENDERS = words("coop cooperative lending tala cashalo juanhand atome maya")

const isThing = (word: string) => KNOWN.has(canonical(word))
/** Whether a word can't be who a loan is with: "rent utang", "bayad utang sss". */
const isNobody = (word = "") => !ALSO_PEOPLE.has(word) && (OWN.has(word) || isThing(word))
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

const LOAN_WORDS = new Set([...LENT, ...ABONO, ...PASABUY, ...BORROW, ...OWES, ...RETURNED, "back"])
/** Whether a note could be about a loan at all, without reading it. */
export const mentionsLoan = (note: string) =>
  fold(note)
    .replace(/\bnag[\s-]/g, "nag")
    .split(/[^\p{L}]+/u)
    .some((w) => LOAN_WORDS.has(w))

/**
 * Reads lending, borrowing, paying back and money given to you from the words left once the amount is taken out. Null when
 * the line is about something else: paying someone you owe nothing is ordinary spending. Money from someone who owes you
 * nothing is income.
 */
export function readPeople({ amount, rest: typed, gap, plus }: { amount: number; rest: string[]; gap: number; plus: boolean }, note: string, people: Known): Passed {
  // "Nag bayad" and "nag-bayad" are one word.
  const joinNag = (words: string[]) =>
    words
      .join(" ")
      .replace(/(^|\s)(nag|mag)[\s-](?=\p{L})/giu, "$1$2")
      .split(" ")
  const rest = joinNag(typed)
  const plain = rest.map((w) => fold(w).replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}/]+$/gu, ""))
  const find = (set: ReadonlySet<string>, from = 0) => plain.findIndex((w, i) => i >= from && set.has(w))

  /** Someone Tally has met whose name starts at this word. */
  const known = (from: number) => {
    const text = plain.slice(from).join(" ")
    return people.find((p) => p.name && (fold(p.name) === text || text.startsWith(`${fold(p.name)} `)))
  }
  /** Where a name starts: after "to", "kay" or "ni" when there is one, else at the first word that could be one. */
  const start = (from: number, giving = false) => {
    // "Lent ana 500 from gcash" says where it was, not who has it.
    const lead = plain.findIndex((w, i) => i >= from && BEFORE_NAME.has(w) && !(giving && w === "from") && plain[i + 1] !== undefined && !NOT_NAME.has(plain[i + 1]))
    return lead >= 0 ? lead + 1 : plain.findIndex((w, i) => i >= from && !!clean(w) && !NOT_NAME.has(w))
  }
  /** How many words the name at `i` takes: a met one whole, and a title with the word after it. */
  const length = (i: number) => known(i)?.name.trim().split(/\s+/).length ?? (TITLES.has(plain[i]) && plain[i + 1] && !NOT_NAME.has(plain[i + 1]) && !isThing(plain[i + 1]) ? 2 : 1)
  /** The people named from this word on: one, or several joined by "and" or a comma. */
  const named = (from: number, giving = false): string[] => {
    const names: string[] = []
    for (let i = start(from, giving); i >= 0 && i < plain.length;) {
      const next = i + length(i)
      names.push(known(i)?.name ?? nameOf(rest.slice(i, next)))
      const joined = AND.has(plain[next]) || /^[&+]$/.test(rest[next] ?? "")
      // In "lent ana 500 and ben 300" his amount is another one.
      const apart = next === joinNag(typed.slice(0, gap)).length && plain.slice(next).some((w) => /\d/.test(w))
      if (apart || (!joined && !rest[next - 1].endsWith(","))) break
      i = joined ? next + 1 : next
    }
    return names.filter(Boolean)
  }
  /** Who a line starts with, up to its verb: "ana", "tita baby", "ana and ben". A thing or your own pay is nobody: "rent utang". */
  const before = (verb: number): string[] => {
    // Things don't borrow or pay you, so in "charity borrowed 500" and "charity paid me back 500" Charity is a person.
    const acts = (/^(?:borrowed|lent|owe|nang|nagpa)/.test(plain[verb]) || plain[verb + 1] === "me") && !OWN.has(plain[0])
    // "may utang" is "has a debt". Anywhere else May is a person.
    const end = plain[verb] === "utang" && plain[verb - 1] === "may" ? verb - 1 : verb
    const names: string[][] = [[]]
    for (let i = 0; i < end; i++) {
      if (!known(0) && !(acts && (!i || TITLES.has(plain[i - 1]))) && isNobody(plain[i])) break
      if (AND.has(plain[i]) || /^[&+]$/.test(rest[i])) names.push([])
      else if (!NOT_NAME.has(plain[i])) names[names.length - 1].push(rest[i])
      if (rest[i].endsWith(",")) names.push([])
    }
    return names.map((n) => nameOf(n.slice(0, 2))).filter(Boolean)
  }
  const move = (income: boolean, names: string[]): Moved | null => (names.length ? loan(amount, income, names, note) : null)
  /** Whether nothing but the loan itself is said: "lent 500", "nangutang ako". */
  const bare = () => plain.every((w) => !w || LENT.has(w) || BORROW.has(w) || NOT_NAME.has(w) || w === "may")

  const lent = find(LENT)
  if (lent >= 0) {
    const next = plain.find((w, i) => i > lent && !SOFTENERS.has(w)) ?? ""
    // "ana lent me", "pinahiram ako ni ana", "pahiram ni ana", "nagpahiram si ana": you borrowed. "nagpahiram ako kay ana",
    // "pinahiram ko si ana": you lent.
    const toMe = (ME.has(next) && !(next === "ako" && plain.includes("kay"))) || BY.has(next) || (SUBJECT.has(next) && DOER.has(plain[lent])) || /\bto me by\b/.test(plain.join(" "))
    const from = before(lent)
    const names = toMe && from.length ? from : named(lent + 1, !toMe)
    return move(toMe, names) ?? (!bare() && !from.length ? null : { hint: from.length ? `Lent to you? Like ${from[0].toLowerCase()} lent me 500` : "To whom? Like lent 500 to ana" })
  }

  const abono = find(ABONO)
  if (abono >= 0) {
    const verb = plain[abono]
    const who = plain.findIndex((w, i) => i > abono && (BEFORE_NAME.has(w) || BY.has(w) || !!known(i)))
    // "nag abono si ana", "abono ni ana", "inabonohan ako sa lunch ni ana": she paid for you. The rest you paid for them, and
    // so is "abono ko lunch ni ana", where the lunch is hers. In "inabonohan yung lunch ko ni ana" it's yours.
    const between = plain.slice(abono + 1, who)
    const forMe = plain[who - 1] === "ko" || between.some((w) => (ME.has(w) && w !== "ako") || (/^(?:ako|kami|tayo)$/.test(w) && verb.startsWith("inabono")))
    if (who >= 0)
      return move(
        (BY.has(plain[who]) && (forMe || plain[who] === "by" || between.every((w) => SOFTENERS.has(w) && w !== "sa"))) || (SUBJECT.has(plain[who]) && DOER.has(verb) && !plain.includes("ko")),
        named(who)
      )
    if (verb === "nagabono" && abono > 0) return move(true, before(abono))
  }
  // "Pasabuy ni ana" is what she asked you to buy. "Pasabuy kay ana" is what she bought for you: your own spending.
  const errand = find(PASABUY)
  if (errand >= 0) {
    const who = plain.findIndex((w, i) => i > errand && (BY.has(w) || SUBJECT.has(w) || (w === "kay" && plain[i - 1] === "para") || (!!known(i) && plain[i - 1] === "for")))
    if (who >= 0) return move(false, named(who))
  }

  const owes = find(OWES)
  // "ana owes me 500", "ana owes 500 for lunch". "Ana owes ben 500" is between them.
  const mine = ME.has(plain[owes + 1]) || !plain[owes + 1] || /^(?:for|para|pa|sa)$/.test(plain[owes + 1])
  if (owes >= 0) return ME.has(plain[0]) && owes === 1 ? move(true, named(owes + 1)) : mine ? move(false, before(owes)) : null

  const paid = plain.findIndex((w) => PAID.has(w) || GIVEN.has(w))
  /** Whether what stands at `i` isn't a person, by itself or with the next word: "sss", "home credit", "sari sari". */
  const isPlace = (i: number) => isNobody(plain[i]) || /^(?:bills|groceries|other)$/.test(KNOWN.get(canonical(`${plain[i]} ${plain[i + 1]}`)) ?? "")
  /** Whether nothing follows the name at `i` but small words. In "loan to buy phone", Buy is nobody. */
  const endsAt = (i: number) => !!known(i) || PERSONS.has(plain[i]) || (!LENDERS.has(plain[i]) && (!plain[i + 1] || NOT_NAME.has(plain[i + 1])))
  // "Loan from ana" is borrowed and "loan to ana" is lent. A loan from the bank is a bill, and so is paying it.
  const loaned = plain.findIndex((w, i) => w === "loan" && /^(?:from|kay|galing|to)$/.test(plain[i + 1]) && !isPlace(start(i + 1)) && (plain[i + 1] !== "to" || endsAt(start(i + 1))))
  const borrowed = loaned >= 0 ? loaned : find(BORROW)
  if (borrowed >= 0 && paid < 0) {
    if (loaned >= 0 && plain[loaned + 1] === "to") return move(false, named(loaned + 1))
    // "from mama", "kay mama": you borrowed. "ana borrowed", "utang ni ana": she did.
    const source = plain.findIndex((w, i) => i > borrowed && (w === "from" || w === "kay") && !ME.has(plain[i + 1]))
    if (source >= 0) return OWN.has(plain[start(source)] ?? "") ? null : move(true, named(source))
    const who = before(borrowed)
    const by = plain.some((w, i) => i > borrowed && (BY.has(w) || SUBJECT.has(w) || (w === "ng" && PERSONS.has(plain[i + 1]))))
    // "sahod 15000 utang ni ana 500": the amount is the pay's, and the loan has its own.
    if (!who.length && by && gap <= borrowed && plain.some((w, i) => i > borrowed && /^\d{2,}$/.test(w))) return null
    const theirs = move(false, who.length ? who : by ? named(borrowed + 1) : [])
    // "Utang ana 500" is about her, and doesn't say which way.
    const either = plain[borrowed] === "utang" && (!!known(borrowed + 1) || PERSONS.has(plain[borrowed + 1]))
    return theirs ?? (bare() || either ? { hint: plain[borrowed] === "utang" ? "Whose? Like utang ni ana 500, or utang kay mama 500" : "From whom? Like borrowed 500 from mama" } : null)
  }

  /** Money that came in from someone: it settles what they owe, and anything above that, or all of it, is income. */
  const cameIn = (who?: Known[number]): Moved => ({
    amount,
    income: true,
    note,
    category: "income",
    ...(who && who.balance > 0 ? { people: [{ name: who.name, amount: Math.min(amount, who.balance) }] } : {}),
  })
  /** Whether the line also names something money is spent on, outside these words. */
  const thingApart = (from: number, to: number) => plain.some((w, i) => i !== paid && (i < from || i >= to) && !NOT_NAME.has(w) && !PERSONS.has(w) && isThing(w))
  const back = plain.includes("back") || borrowed >= 0
  if (plain.length === 1 && EITHER_WAY.has(plain[0])) return "maybe"

  let next = paid + 1
  while (paid >= 0 && BETWEEN.has(plain[next])) next++
  // "from ana", "gift from mama", "payment from ben", "padala galing kay ate", "nanghingi ako kay mama".
  const asked = SUBJECT.has(plain[1]) ? -1 : find(ASKED)
  const from = plain.findIndex((w, i) => w === "from" || (w === "galing" && (plain[i + 1] === "kay" || plain[i + 1] === "sa")) || (asked >= 0 && i > asked && w === "kay"))
  if (from >= 0 && (paid < 0 || (from === next && NOUNS.has(plain[paid])))) {
    let at = from + 1
    while (BEFORE_NAME.has(plain[at]) || plain[at] === "sa" || plain[at] === "my") at++
    const who = known(at)
    if (!plain[at] || NOT_NAME.has(plain[at]) || OWN.has(plain[at]) || (!who && isThing(plain[at]))) return null
    const more = plain.some((w, i) => i !== from && i !== paid && (i < at || i >= at + length(at)) && w && !NOT_NAME.has(w) && !MONEY.has(w))
    // "shoes from ana" were bought. "From ana for lunch" could be either.
    if (more && from > 0) return null
    // "Galing sa" is a place as often, and "gift from landmark" was bought there. Only "kay" comes before a person alone.
    const unsure = (plain[from] === "galing" && plain[from + 1] === "sa") || (plain[from + 1] !== "kay" && /^(?:my )?(?:gift|regalo|christmas|xmas|pasko|birthday|bday)\b/.test(plain.join(" ")))
    return who && who.balance > 0 ? cameIn(who) : more || (!who && !PERSONS.has(plain[at]) && unsure) ? "maybe" : cameIn()
  }

  if (paid < 0) {
    const who = plus ? (known(0) ?? known(start(0))) : undefined
    if (who && who.balance > 0) return cameIn(who)
    return GIFTS.has(plain[0]) && BY.has(plain[1]) ? "maybe" : null
  }

  const verb = plain[paid]
  if (plain[next] === "kami" || plain[next] === "tayo") {
    // "nagbayad kami ni ana" is something you both paid. "binayaran kami ni ana" is hers.
    if (!RECEIVER.has(verb)) return null
    next++
  }
  const toMe = plain.slice(paid + 1, next).some((w) => (ME.has(w) && w !== "ako") || ((w === "ako" || w === "kami") && RECEIVER.has(verb)))
  // "bayad ni ana", "nagbayad na si ana", "binayaran ako ni ana", "bigay ng tita".
  const byThem = BY.has(plain[next]) || (SUBJECT.has(plain[next]) && !RECEIVER.has(verb)) || (plain[next - 1] === "ng" && PERSONS.has(plain[next]))
  if (toMe || byThem) {
    const at = BEFORE_NAME.has(plain[next]) || BY.has(plain[next]) ? next + 1 : next
    const who = (paid > 0 && known(0)) || known(at)
    if (who && who.balance > 0) return cameIn(who)
    // "bayad ni mama sa meralco" could be her money or her bill. A customer's is yours, whatever it's for.
    if (!toMe && !PAYERS.has(plain[at]) && thingApart(at, at + length(at))) return "maybe"
    // "ana paid me back" and "bayad utang ni ana", with nothing written down: what she owed was never logged, so it isn't
    // income either.
    return (back && move(true, paid > 0 && !byThem ? before(paid) : named(at))) || cameIn()
  }

  const later = known(start(paid + 1))
  if (plus) {
    const who = known(0) ?? later
    return who && who.balance > 0 ? cameIn(who) : back && paid > 0 ? move(true, before(paid)) : null
  }
  // "ana paid", "mama sent", "client payment": who did it stands before the verb.
  if (paid > 0 && !NOT_NAME.has(plain[0])) {
    const who = known(0)
    if (who && who.balance > 0) return cameIn(who)
    const subject = plain.slice(0, paid)
    if (GIVEN.has(verb) || subject.some((w) => isThing(w) || ADVERBS.has(w))) return null
    if (back) return move(true, before(paid))
    if (subject.length > 2) return null
    // "boss paid lunch", "customer returned": not what they owe you. "Client paid for website" is.
    if (PAYERS.has(plain[0])) return RETURNED.has(verb) || (thingApart(0, paid) && !plain.includes("for")) ? "maybe" : cameIn()
    const sure = !!who || PERSONS.has(plain[0])
    // "ana payment" may be hers or for her, and "mama paid rent" may be a gift or a note about whose rent it was.
    if (/payment$/.test(verb) && !sure) return null
    if (NOUNS.has(verb)) return "maybe"
    return sure && !plain.includes("for") && !thingApart(0, paid) ? cameIn() : "maybe"
  }
  if (GIVEN.has(verb)) return null
  if (later && later.balance < 0) return { amount, income: false, note, category: "other", people: [{ name: later.name, amount: Math.min(amount, -later.balance) }] }
  // "paid back mama", "bayad utang kay ana", "binalik ko kay ben": a debt that was never written down. "Bayad utang credit card"
  // and "bayad utang sa tindahan" are bills and shops, unless a word like "kay" says it's a person.
  const owed = start(paid + 1)
  if (isPlace(owed) && !later && !/^(?:kay|kina|si|sina|ni|nina)$/.test(plain[owed - 1])) return null
  return back || (RETURNED.has(verb) && plain.includes("kay")) ? move(false, named(paid + 1).slice(0, 1)) : null
}

/** Verbs for whoever paid a bill. "Ana muna" is Ana for now. */
const PAYS = words("paid nagbayad bumayad")
/** Small words around who paid and what for: "ana paid for my lunch", "si ana muna nagbayad ng dinner". */
const FOR_IT = words("for ng sa para my our the ang yung na muna first ko natin namin")
const AFTER_IT = new Set([...FOR_IT, ...ME, ...words("us it bill all lahat everything everyone samin amin now kami tayo back")])
/** Said of a payment, and never who made it: "rent 5000 already paid". */
const NOT_WHO = new Set([...ADVERBS, ...PAYERS, ...words("all half partly partially late cash online auto everyone everybody each company employer work balance total amount dues we who")])

/**
 * Who paid for something of yours, and the line without that: "dinner 1200 split 3 ana paid", "lunch 150 paid by ana", "ana
 * paid for my lunch 150", "abono ni ana sa lunch 150", "i owe ana 400 for dinner". Not `sure` when it could mean something
 * else: that she paid you, or a word that isn't a name. Null when nobody did, or when nothing says what was bought.
 */
export function paidBy(typed: string[], people: Known, isAmount: (word: string) => boolean): { name: string; rest: string[]; sure: boolean } | null {
  const plain = typed.map((w) => fold(w).replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}/]+$/gu, ""))
  const splits = plain.some((w) => /^(?:split|hati|kkb)$/.test(w))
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
  const skip = (i: number, set: ReadonlySet<string>) => {
    while (set.has(plain[i])) i++
    return i
  }
  const whole = (rest: string[], name: string, sure: boolean) => {
    // "Lunch ko" and "yung lunch" are lunch.
    const kept = rest.filter((w) => !/^(?:ko|natin|namin|ang|yung|my|our|the)$/.test(fold(w)))
    const said = kept.filter((w) => !isAmount(w)).join(" ")
    return said && kept.some(isAmount) && !mentionsLoan(said) ? { name, rest: kept, sure } : null
  }
  const nameFrom = (i: number, size: number) => met(i)?.name ?? nameOf(typed.slice(i, i + size))
  /** Whether these words name something that can be bought, and not only an amount or a debt. */
  const buys = (rest: string[]) =>
    rest.some((_, i) =>
      [1, 2, 3].some((n) =>
        KNOWN.has(
          canonical(
            rest
              .slice(i, i + n)
              .map(fold)
              .join(" ")
          )
        )
      )
    )

  // "paid by ana", "binayaran ni ana lunch ko".
  const by = plain.findIndex((w, i) => (/^(?:paid|covered)$/.test(w) && plain[i + 1] === "by") || ((/^(?:binayaran|nabayaran)$/.test(w) || (splits && w === "bayad")) && plain[i + 1] === "ni"))
  if (by >= 0) {
    const [size] = nameAt(by + 2)
    if (size) return whole([...typed.slice(0, by), ...typed.slice(skip(by + 2 + size, words("muna first na")))], nameFrom(by + 2, size), true)
  }

  // "i owe ana 400 for dinner", "utang ko kay ana lunch 150". "Pang lunch" is what borrowed money was for.
  const owe = /^(?:i )?owe (?!me\b)/.exec(plain.join(" ")) ? plain.indexOf("owe") + 1 : /^(?:may )?utang ko (?:kay|kina) /.test(plain.join(" ")) ? plain.indexOf("ko") + 2 : -1
  if (owe > 0 && !plain.some((w) => /^(?:pang|pambayad|pambili|pangbayad)$/.test(w))) {
    const [size] = nameAt(owe)
    const rest = typed.slice(owe + size).filter((w, i) => isAmount(w) || !FOR_IT.has(plain[owe + size + i]))
    if (size && buys(rest)) return whole(rest, nameFrom(owe, size), true)
  }

  // "ana paid for my lunch 150", "si ana ang nagbayad ng dinner 400", "nagbayad si ana ng dinner 400", "ana muna dinner 400".
  const verbFirst = PAYS.has(plain[0]) && plain[1] === "si"
  const at = verbFirst ? 2 : plain[0] === "si" ? 1 : 0
  const [size, known] = nameAt(at)
  if (size) {
    const after = at + size
    const verb = verbFirst ? after - 1 : skip(after, words("ang muna na"))
    const paid = verbFirst || PAYS.has(plain[verb]) ? verb + 1 : plain[after] === "muna" && known ? after + 1 : -1
    const forMe = plain[paid] === "for" && ME.has(plain[paid + 1])
    const from = paid < 0 ? -1 : forMe ? paid + 2 : skip(paid, FOR_IT)
    const mine = forMe || plain.slice(paid, from).some((w) => /^(?:my|our|ko)$/.test(w))
    if (from > 0 && !ME.has(plain[from]) && plain[from] !== "back" && (splits || buys(typed.slice(from)))) {
      return whole(typed.slice(from), nameFrom(at, size), splits || mine || at > 0 || plain[after] === "muna")
    }
  }

  // "dinner 1200 split 3 ana paid", "lunch 150 si ana muna", "dinner ana paid 400".
  const verb = plain.findLastIndex((w, i) => PAYS.has(w) || (w === "muna" && i > 1))
  if (verb > 1 && typed.slice(verb + 1).every((w, i) => AFTER_IT.has(plain[verb + 1 + i]) || (isAmount(w) && !typed.slice(0, verb).some(isAmount)))) {
    let end = verb
    while (end > 1 && /^(?:ang|muna|na)$/.test(plain[end - 1])) end--
    for (const n of [3, 2, 1]) {
      const from = end - n
      const [size, known] = from < 1 ? [0, false] : nameAt(from)
      const si = plain[from - 1] === "si"
      if (size !== n || (plain[verb] === "muna" && !si && !known)) continue
      if (AND.has(plain[from - 1])) return null // "ana and ben paid": two people, and nothing says how much each
      const forMe = plain.slice(verb + 1).some((w) => ME.has(w) || w === "us")
      return whole([...typed.slice(0, si ? from - 1 : from), ...typed.slice(verb + 1).filter(isAmount)], nameFrom(from, size), splits || si || forMe)
    }
  }

  // "abono ni ana sa lunch 150", "inabonohan ako sa lunch ni ana 150": she advanced it. "Abono ko lunch ni ana" is the other way.
  if (plain.some((w) => ABONO.has(w))) {
    const moved = readPeople({ amount: 100, rest: typed.filter((w) => !isAmount(w)), gap: typed.findIndex(isAmount), plus: false }, "", people)
    const name = moved && moved !== "maybe" && "people" in moved && moved.income && moved.people?.length === 1 ? moved.people[0].name : ""
    const said = new Set([...ABONO, ...BY, ...SUBJECT, ...FOR_IT, ...AFTER_IT, ...SOFTENERS, ...fold(name).split(" "), "nag"])
    const rest = typed.filter((_, i) => !said.has(plain[i]))
    if (name && buys(rest)) return whole(rest, name, true)
  }
  return null
}

const COUNTS: Record<string, number> = { dalawa: 2, tatlo: 3, apat: 4, lima: 5, anim: 6, two: 2, three: 3, four: 4, five: 5, six: 6 }
const SPLIT = "(?:^|\\s)(?:split|hati|kkb)(?: the| ang)?( bill)?( kami(?:ng)?| tayo(?:ng)?)?"
const BY_COUNT = new RegExp(`${SPLIT}(?: by| sa| in| into)? (\\d{1,2}|${Object.keys(COUNTS).join("|")})(?: ways?)?(?=\\s|$)`, "i")
/** What a split phrase says comes next is names. */
const LEAD = "(?:with|w\\/|between|kay|nina|kina|ni|kasama(?: sina| si)?)"
const BY_NAME = new RegExp(`${SPLIT}(?: (${LEAD}))?(?=\\s|$)`, "iu")

export type Split = { rest: string; share: (amount: number) => Share[] }

/** The names at the start of a text and what's left after them. Without `led` nothing says they're names, so a known thing ends them. */
function takeNames(text: string, people: Known, led: boolean): { names: string[]; rest: string } {
  const found = [...text.matchAll(/[,&+/]|[^\s,&+/]+/g)]
  const list = found.map((m) => m[0])
  const names: string[] = []
  let joined = led
  let i = 0
  while (i < list.length) {
    const word = fold(list[i])
    if (/^[,&+/]$/.test(word) || AND.has(word)) joined = true
    else if (!ME.has(word)) {
      const met = people.find((p) => p.name && ` ${fold(list.slice(i).join(" "))} `.startsWith(` ${fold(p.name)} `))
      if (!met && (!/^\p{L}[\p{L}.'’-]*$/u.test(word) || NOT_NAME.has(word) || PAID.has(word) || word === "w" || (!joined && isThing(word)))) break
      const many = met ? met.name.trim().split(/\s+/).length : TITLES.has(word) && list[i + 1] && /^\p{L}/u.test(list[i + 1]) && !NOT_NAME.has(fold(list[i + 1])) ? 2 : 1
      names.push(met?.name ?? nameOf(list.slice(i, i + many)))
      joined = false
      i += many - 1
    }
    i++
  }
  // "with ana sa dinner": the "sa" only joined the two.
  return { names: names.filter(Boolean), rest: text.slice(found[i]?.index ?? text.length).replace(/^(?:sa|for|on)\s+/i, "") }
}

/**
 * "dinner 1200 split 3", "split 3 ana ben", "dinner 1200 split with ana, ben", "hati kami ni ana sa dinner 1200", "dinner
 * 1200 ana owes 400". Null when it isn't one.
 */
export function takeSplit(typed: string, people: Known, parseAmount: (word: string) => number | null): Split | { hint: string } | null {
  const text = typed.replace(/\s+/g, " ").trim()
  const cut = (m: RegExpExecArray) => [text.slice(0, m.index).trim(), text.slice(m.index + m[0].length).trim()]
  /** The line without its split. "Split bill with ana 1200" is a bill, when nothing else says what it was. */
  const join = (m: RegExpExecArray, head: string, tail: string) => `${head} ${m[1] && !/\p{L}/u.test(head + tail) ? "bill" : ""} ${tail}`.replace(/\s+/g, " ").trim()
  const count = BY_COUNT.exec(text)
  const of = count ? (COUNTS[count[3].toLowerCase()] ?? Number(count[3])) : 0
  if (count && of >= 2 && of <= 20) {
    const [head, tail] = cut(count)
    const lead = new RegExp(`^${LEAD} `, "i").exec(tail)
    const found = takeNames(tail.slice(lead?.[0].length ?? 0), people, !!lead)
    if (lead && found.names.length >= of) return { hint: `That's ${found.names.length + 1} people with you, not ${of}` }
    // Bare words are names only when they're exactly as many as the split needs: "split 3 jollibee" is a place.
    const names = lead || found.names.length === of - 1 ? found.names : []
    return {
      rest: join(count, head, names.length ? found.rest : tail),
      share: (n) => {
        const each = Math.floor(n / of)
        const unnamed = each * (of - 1 - names.length)
        return each > 0 ? [...names.map((name) => ({ name, amount: each })), ...(unnamed ? [{ name: "", amount: unnamed }] : [])] : []
      },
    }
  }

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

  const said = BY_NAME.exec(text)
  if (!said) return null
  const [head, tail] = cut(said)
  const led = !!said[3]
  const { names, rest: after } = takeNames(tail, people, led)
  // Bare names need to be people Tally has met, so "25000 split type aircon" stays an air conditioner.
  const met = names.every((name) => people.some((p) => fold(p.name) === fold(name)))
  if (names.length && (led || met)) return { rest: join(said, head, after), share: (n) => shareEvenly(n, names) }
  return said[2] ? { hint: "Split with whom? Like dinner 1200 split with ana" } : null
}
