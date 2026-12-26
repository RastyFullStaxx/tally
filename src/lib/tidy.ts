// Entries written before Tally knew about lending: "ana borrowed 500" filed as spending. Reading the same words today
// says what they were, so they can be put right in one go.
import { changedAt, stamp } from "./ledger.ts"
import { isExpense, isLoan, type Data, type Entry } from "./model.ts"
import { readLine } from "./parse.ts"
import { mentionsLoan } from "./line/people-line.ts"
import { wordSet, wordsOf } from "./words.ts"

/** Plain expenses in Other whose own words say the money was lent, as they should have been saved. */
export function oldLoans(entries: readonly Entry[]): Entry[] {
  return entries.flatMap((e) => {
    if (!isExpense(e) || e.category !== "other" || e.people || e.parts || !mentionsLoan(e.note)) return []
    const read = readLine(`${e.note} ${e.amount / 100}`, { today: e.date })
    const people = read.kind === "entry" && read.draft.amount === e.amount && !read.draft.income ? read.draft.people : undefined
    return people?.length === 1 && people[0].amount === e.amount ? [{ ...e, people }] : []
  })
}

export function markLoans(data: Data, now: number): Data {
  const fixed = new Map(oldLoans(data.entries).map((e) => [e.id, e]))
  return fixed.size ? { ...data, entries: data.entries.map((e) => (fixed.has(e.id) ? { ...fixed.get(e.id)!, updatedAt: stamp(now, changedAt(e)) } : e)) } : data
}

/** Words in a category's name that say too little to go looking with. */
const VAGUE = new Set("the and my our for stuff things other misc care fund money expenses".split(" "))
const stem = (w: string) => w.replace(/(?<=..)s$/, "")

const FAMILY = wordSet("family pamilya parents magulang")
/** What's sent home names a person or the act, and seldom the family: "padala mama", "ambag kuryente", "allowance kapatid". */
const SENT = wordSet("padala padalhan sustento ambag remittance mama papa mommy daddy mom dad nanay tatay inay itay anak bunso panganay kapatid ate kuya lola lolo pamangkin")

/**
 * Past spending whose note says the name of a new category, all of it: "coffee" and "iced coffee" for Coffee, "pet food" for
 * Pets. One for your family also takes what Other has for a parent, a sister or a child.
 */
export function alikeIn(entries: readonly Entry[], name: string): Entry[] {
  const home = wordsOf(name).some((w) => FAMILY.has(w))
  const wanted = wordsOf(name)
    .filter((w) => w.length > 2 && !VAGUE.has(w))
    .map(stem)
  if (!wanted.length) return []
  return entries.filter((e) => {
    if (!isExpense(e) || e.own || e.parts || isLoan(e)) return false
    const words = wordsOf(e.note)
    if (home && e.category === "other" && words.some((w) => SENT.has(w))) return true
    const said = new Set(words.map(stem))
    return wanted.every((w) => said.has(w))
  })
}
