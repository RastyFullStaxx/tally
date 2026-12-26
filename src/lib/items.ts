// What an entry is about, without the details: "grab to office" and "Grab home" are both "grab". Totals by place, bill
// detection, odd-amount checks and suggestions all group by this.
import { capitalize } from "./format.ts"
import { MERCHANTS, canonical, wordsOf } from "./words.ts"
import type { Entry } from "./model.ts"

const hasLetter = (w: string) => /\p{L}/u.test(w)
/** The place these words name, in the list's spelling: "mcdo" is "mcdonalds", "7/11" is "7-eleven". */
const placeOf = (words: string) => {
  const name = canonical(words)
  return MERCHANTS.has(name) ? name : undefined
}
/** An item as it's shown. A place Tally knows has a capital on each word: "mang inasal" is Mang Inasal. */
export const itemName = (item: string) => (MERCHANTS.has(item) ? item.split(" ").map(capitalize).join(" ") : capitalize(item))
/** The words of a note that name something: no bare numbers ("burger 150"), no quantities ("2x", "1pc"). */
export const nameWords = (note: string) => wordsOf(note).filter((w) => (hasLetter(w) && !/^\d+(x|pc|pcs|kg|g|ml|l)?$/.test(w)) || placeOf(w))
/** The first of these that gives something. */
const first = <T>(xs: readonly string[], of: (x: string) => T | undefined) => {
  for (const x of xs) {
    const found = of(x)
    if (found !== undefined) return found
  }
}

type Named = { words: string[]; pairs: string[]; whole: string; place: string | undefined }
/** Every note read so far. Notes repeat, and what a note names never changes, so it's kept for as long as the app runs. */
const read = new Map<string, Named>()
function namesIn(note: string): Named {
  let seen = read.get(note)
  if (!seen) {
    const words = nameWords(note)
    const pairs = words.slice(1).map((w, k) => `${words[k]} ${w}`)
    read.set(note, (seen = { words, pairs, whole: words.join(" "), place: first(pairs, placeOf) ?? first(words, placeOf) }))
  }
  return seen
}

/**
 * One item per entry. A place Tally knows wins ("puregold" in "noche buena puregold"). After that, a word you've used as
 * a whole note in the same category: once "grab" has been a note, "grab home" is Grab too, while "dog food" in Groceries
 * stays apart from "food". Then a two-word note of your own ("corner store"). With none of those the whole note is the
 * item, so "wooden picture frame" isn't filed under "wooden".
 */
export function itemKeys(entries: readonly Pick<Entry, "note" | "category">[]): string[] {
  const names = entries.map((e) => namesIn(e.note))
  // The one and two word notes in each category.
  const alone = new Map<string, Set<string>>()
  names.forEach(({ words, whole }, i) => {
    if (words.length !== 1 && words.length !== 2) return
    const { category } = entries[i]
    if (!alone.has(category)) alone.set(category, new Set())
    alone.get(category)!.add(whole)
  })
  return names.map(({ words, pairs, whole, place }, i) => {
    const { category } = entries[i]
    const yours = (key: string) => !!alone.get(category)?.has(key)
    return place ?? words.find(yours) ?? pairs.find(yours) ?? (whole || category)
  })
}
