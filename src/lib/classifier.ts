// Tally's category guesser. Two things say what a word means: the word list (words.ts) and your own entries. Each word of
// a note weighs both, the list as if it were a few entries of yours, and the words then vote. The model is rebuilt from the
// entries whenever they change and never stored, so a correction counts from the next line on.
// Pure: no DOM, no storage, no network.
import { BUILT_IN, keyOf, type Categories } from "./categories.ts"
import { CATEGORIES, isExpense, isLoan, isRefund, isSaving, type Entry } from "./model.ts"
import { KNOWN, MARKETS, MERCHANTS, SPELLINGS, canonical, squash, wordsOf } from "./words.ts"

const DAY = 86_400_000
const HALF_LIFE_DAYS = 90 // among your own entries, last week's habit outweighs last year's
/** The list's word is worth this many entries: two odd ones don't move Starbucks out of Food, three do. */
const LIST_WORTH = 2.5
/** What every category starts with for any word, so a single entry is a hint and not a certainty. */
const DOUBT = 0.5
/** A place says less than a thing: "7-eleven load" is a load. Once you've moved the place yourself, it says more. */
const PLACE = 0.7
/** Words after "to", "for", "with" or "sa" are details, and so is where a ride went: "grab to dentist", "trike palengke". */
const DETAIL = 0.5
/** A word that is only spelled like one Tally knows counts half. */
const SPELLED_LIKE = 0.5
/** Paying for something bit by bit is a bill, whatever the thing is: "hulugan cellphone" is no longer about the phone. */
const BY_TURNS = new Set(["hulugan", "hulog", "installment", "home credit"])
/** The last word names the thing: "movie snacks" are snacks, "gym shoes" are shoes. Only enough to settle a tie. */
const LATER = 0.05
/** "grab" already explains why "grab to office" is Transport, so "office" learns this much from it. */
const EXPLAINED = 0.1
/** Under ₱100, water is a bottle; above it, a bill. */
const BOTTLE = 100_00

const LEADS = new Set("to for from with w sa kay ni kina para pang papunta at in on via ng of galing".split(" "))
// Words that say nothing about the category, forms of address among them: "aling" and "kuya" come before any name.
const EMPTY = new Set("the a an my ko ang mga si na and pa lang po muna i tulong bangko aling mang ate kuya tita tito manang manong".split(" "))
const REFUND = new Set("refund refunded cashback".split(" "))

/** What your entries say about one word: how many had it, and how they split between categories, recent ones counting more. */
type Evidence = { entries: number; split: number[] }

export type CategoryModel = {
  keys: readonly string[] // the categories, in the order `split` counts them
  named: ReadonlyMap<string, string> // the names of your own categories, which say what they are
  exact: Map<string, { category: string; at: number }> // the category last given to each exact note
  words: Map<string, Evidence> // also whole notes run together, so "titamel" finds "tita mel store"
}

export type Prediction = { category: string; confidence: number; source: "repeat" | "learned" | "known" | "similar" | "default" }

type Word = { key: string; weight: number }

/** The words of a note that can say what it was, known phrases kept whole: "bottled water" is one, and never "water". */
function meaningful(words: string[]): Word[] {
  const out: Word[] = []
  let detail = false
  for (let i = 0; i < words.length;) {
    let n = Math.min(3, words.length - i)
    let key = canonical(words.slice(i, i + n).join(" "))
    while (n > 1 && !KNOWN.has(key)) key = canonical(words.slice(i, i + --n).join(" "))
    i += n
    const known = KNOWN.get(key)
    if (!known && LEADS.has(key)) detail = out.length > 0
    if (!known && (LEADS.has(key) || EMPTY.has(key) || /^\d+(x|pc|pcs|kg|g|ml|l)?$/.test(key))) continue
    const destination = out.length > 0 && known !== "food" && KNOWN.get(out[0].key) === "transport"
    out.push({ key, weight: BY_TURNS.has(key) ? 2 : detail || destination ? DETAIL : 1 })
  }
  return out
}

type Read = { note: string; words: Word[]; whole: string }
/** Every note taken apart so far. Most notes repeat, and what's in one never changes, so it's kept from one training to the next. */
const read = new Map<string, Read>()
function takeApart(note: string, refund: boolean): Read {
  const key = refund ? `${note} (refund)` : note
  let seen = read.get(key)
  if (!seen) {
    const words = refund ? wordsOf(note).filter((w) => !REFUND.has(w)) : wordsOf(note)
    const text = words.join(" ")
    read.set(key, (seen = { note: text, words: meaningful(words), whole: squash(text) }))
  }
  return seen
}

export function trainCategoryModel(entries: readonly Entry[], categories: Categories = BUILT_IN): CategoryModel {
  const keys = categories.all.map((c) => c.key)
  const place = new Map(keys.map((key, i) => [key, i]))
  const model: CategoryModel = {
    keys,
    named: new Map(categories.all.filter((c) => c.own || c.name !== CATEGORIES[c.base]).flatMap((c) => wordsOf(c.name).map((w) => [canonical(w), c.key]))),
    exact: new Map(),
    words: new Map(),
  }
  const touched = (e: Entry) => e.updatedAt ?? e.createdAt
  const newest = entries.reduce((n, e) => Math.max(n, touched(e)), 0)
  const learn = (key: string, category: number, weight: number, share: number) => {
    let seen = model.words.get(key)
    if (!seen) model.words.set(key, (seen = { entries: 0, split: keys.map(() => 0) }))
    seen.entries += share
    seen.split[category] += weight * share
  }
  for (const e of entries) {
    // Savings say so in their own words, a loan isn't spending, and a receipt in parts has no single category.
    if (isSaving(e) || isLoan(e) || e.parts?.length) continue
    const refund = isRefund(e)
    const { note, words, whole } = takeApart(e.note, refund)
    if (!note) continue
    const at = touched(e)
    // Income is remembered by its exact note only: log "+200 ana payment" once, and the next one needs no plus.
    const last = model.exact.get(note)
    if (!last || last.at <= at) model.exact.set(note, { category: keyOf(e), at })
    if (!isExpense(e) && !refund) continue

    // One of yours that was removed on another phone counts as the built-in one it was like.
    const category = place.get(keyOf(e)) ?? place.get(e.category)!
    const weight = Math.max(1e-6, 0.5 ** ((newest - at) / (HALF_LIFE_DAYS * DAY)))
    const explained = words.some((w) => (model.named.get(w.key) ?? KNOWN.get(w.key)) === keyOf(e))
    for (const { key } of words) learn(key, category, weight, explained && KNOWN.get(key) !== e.category ? EXPLAINED : 1)
    if (words.length > 1) learn(whole, category, weight, 1)
  }
  return model
}

const listed = (model: CategoryModel, key: string, amount: number) => model.named.get(key) ?? ((key === "water" || key === "tubig") && amount < BOTTLE ? "food" : KNOWN.get(key))

/** The words' vote. Each one's evidence is the list's entries plus yours; the surer it is of one category, the louder. */
function vote(model: CategoryModel, words: Word[], amount: number): Omit<Prediction, "source"> | null {
  const { keys } = model
  const score = keys.map(() => 0)
  words.forEach(({ key, weight }, i) => {
    const yours = model.words.get(key)
    const known = listed(model, key, amount)
    if (!yours && !known) return
    const n = yours?.entries ?? 0
    // Time weighs your entries against each other, not against the list: a habit doesn't fade because you stopped a while.
    const all = yours?.split.reduce((a, b) => a + b, 0) ?? 1
    const odds = keys.map((c, k) => (((yours?.split[k] ?? 0) / all) * n + (known === c ? LIST_WORTH : 0) + DOUBT / keys.length) / (n + (known ? LIST_WORTH : 0) + DOUBT))
    const top = Math.max(...odds)
    let say = weight * (top - 1 / keys.length) * (1 + LATER * i)
    // Rice comes with a meal as often as in a sack.
    if (MERCHANTS.has(key) || MARKETS.has(key) || key === "rice") say *= known === keys[odds.indexOf(top)] ? PLACE : 1 / PLACE
    odds.forEach((p, k) => (score[k] += p * say))
  })
  const best = Math.max(...score)
  return best > 0 ? { category: keys[score.indexOf(best)], confidence: best / score.reduce((a, b) => a + b, 0) } : null
}

/** One letter added, dropped, changed or swapped with its neighbour, the first letter apart. */
export function isSlip(a: string, b: string) {
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)]
  return Math.max(x.length, y.length) <= 1 || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0])
}

/**
 * The words a typo or a short form stands for: yours first ("knto" for "kanto", "pureg" for "puregold"), then the list's.
 * They must begin alike, so words that only share an ending ("walking", "parking") never meet.
 */
function alike(model: CategoryModel, typed: string): string[] {
  if (typed.length < 4) return []
  const yours = [...model.words.keys()].filter((w) => w.startsWith(typed) || (w.length > 4 && isSlip(typed, w)))
  if (yours.length || typed.length < 5) return yours
  // A phrase's own first word isn't short for it: "mountain" is not "mountain dew".
  return [...SPELLINGS].filter(([w, name]) => (w.startsWith(typed) && !name.startsWith(`${typed} `)) || (typed.length > 5 && isSlip(typed, w))).map(([, name]) => name)
}

/** The repeat of an exact note first, then its words by your entries and the list, then words spelled nearly alike, then Other. */
export function predictCategory(model: CategoryModel, note: string, amount: number): Prediction {
  const typed = wordsOf(note)
  const repeat = model.exact.get(typed.join(" "))
  if (repeat) return { category: repeat.category, confidence: 1, source: "repeat" }

  const words = meaningful(typed)
  const learned = words.some((w) => model.words.has(w.key))
  const known = words.some((w) => KNOWN.has(w.key) || model.named.has(w.key))
  const near = (w: Word) => alike(model, w.key).map((key) => ({ key, weight: w.weight * SPELLED_LIKE }))
  const voters = words.flatMap((w) => (model.words.has(w.key) || KNOWN.has(w.key) || model.named.has(w.key) ? w : near(w)))
  if (!voters.length && words.length > 1) voters.push(...near({ key: squash(typed.join(" ")), weight: 1 }))
  const found = vote(model, voters, amount)
  if (!found) return { category: "other", confidence: 0, source: "default" }
  if (learned || known) return { ...found, source: learned ? "learned" : "known" }
  // Half as sure: the letters are a guess about the word, before the guess about the category.
  return { category: found.category, confidence: found.confidence / 2, source: "similar" }
}
