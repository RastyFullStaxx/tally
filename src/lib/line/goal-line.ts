// The part of the line reader that knows about savings and what they're for. A goal's name can hold anything ("First 100k",
// "May 15 wedding", "Emergency cash"), so it's taken out of the line before amounts, days and other entries are looked for.
import { goalNamed } from "../goals.ts"
import { isSaving, type Entry, type SavingGoal } from "../model.ts"
import { fold } from "../words.ts"

/** What's put aside, in all and for each goal, so a line can name one and say how much of a price it covers. */
export type Pots = { total: number; goals: readonly { goal: Pick<SavingGoal, "id" | "name" | "done" | "amount" | "rest">; saved: number }[] }
export const NO_POTS: Pots = { total: 0, goals: [] }

const set = (text: string): ReadonlySet<string> => new Set(text.split(" "))
export const SAVE_WORDS = set("save saved savings itabi nagtabi tinabi alkansya ipon nagipon nag-ipon magipon mag-ipon naipon nakaipon")
export const WITHDRAW_WORDS = set("withdraw withdrew withdrawn withdrawal nagwithdraw nag-withdraw")
export const TAKING = "galing kuha kinuha kumuha nakuha binuksan binasag bawas binawas binawasan nabawasan bumawas took take taken used use using spent gamit ginamit gumamit"
/** With one of these the money only came out: what it was for is still to be bought. "Used my savings for" says it was. */
const ONLY_OUT = set(
  "kuha kinuha kumuha nakuha binuksan binasag bawas binawas binawasan nabawasan bumawas took take taken move moved lipat nilipat naglipat borrow borrowed hiram hiniram humiram transfer transferred transfers nagtransfer nag-transfer deposit deposited"
)
const PUTTING = /\b(?:put|puts|add|added|move|moved|transfer|transferred|nagtransfer|nag-transfer|deposit|deposited|lipat|nilipat|naglipat|lagay|nilagay|naglagay|hulog|naghulog|dagdag|dinagdag)\b/

const TAKES = TAKING.replaceAll(" ", "|")
/** Small words, and an amount, that can stand between "from" and the savings: "used 45000 of my savings". */
const SMALL = "(?: (?:my|our|the|some|of|sa|ng|ko|ako|kay|ang|mga|aking|[₱p]?\\d[\\d,.]*k?))*"
const SAVED = "(?:savings?|ipon|alkansya)"
// Letters nobody types stand in for a goal's name, and are read as a word that means nothing.
const MARK = "ᛟ"
const FIRST = 0x16a0
const SHIFT = "(?:move|moved|transfer|transferred|nagtransfer|nag-transfer|lipat|nilipat|naglipat)"
const POT = `(${MARK}.|${SAVED})(?: (?:${SAVED}|account|fund|goal))?`
const END = "(?=$|[\\s,.;:])"
const TOOK = "(?:kuha|kinuha|kumuha|nakuha|bawas|binawas|binawasan|nabawasan|bumawas|took|take|taken)"
const FROM = `(?:from|out of|galing|(?:${TAKES}) (?:from|sa)|${TOOK} [₱p]?\\d[\\d,.]*k? (?:from|sa))`
/** "transfer savings to gcash". */
const LEAVING = new RegExp(`(?<![^\\s])${SHIFT}${SMALL} ${SAVED}(?: (?:account|fund))? (?:to|into|papunta|papuntang|sa) (?!(?:my |the )?${SAVED})`, "u")

const LED = new RegExp(`(?:^| )${FROM}${SMALL}$`, "u")

/** Money leaving the savings: "from savings", "kuha sa ipon", "used my savings". "Save 500 from salary" still goes in. */
const GENERAL = new RegExp(`(?<![^\\s])(?:paid |bayad )?(?:from|out of|with|${TAKES})${SMALL} (?:${MARK}. )?${SAVED}(?: (?:account|fund))?${END}`, "u")
// "Grab from laptop repair" isn't about the laptop: after a goal's name the line ends, or says what for.
const NAMED = new RegExp(`(?<![^\\s])(?:paid |bayad )?${FROM}${SMALL} ${MARK}.(?: (?:${SAVED}|fund|goal)${END}|(?=$|[,.;:]| (?:for|para|pang|[₱p]?\\d)))`, "u")
const MOVES = [
  new RegExp(`(?<![^\\s])(?:from|galing|out of)${SMALL} ${POT}${SMALL} (?:to|into|papunta|papuntang|sa)${SMALL} ${POT}${END}`, "u"),
  new RegExp(`(?<![^\\s])(?:to|into|papunta|papuntang|sa)${SMALL} ${POT}${SMALL} (?:from|galing|out of)${SMALL} ${POT}${END}`, "u"),
]
/** The same with a goal named in part, which only moving words allow: "transfer from laptop to japan", "move laptop to japan". */
const TO = "(?:to|into|papunta(?:ng)?(?: sa)?)"
const PARTLY: [way: RegExp, swapped: boolean][] = [
  [new RegExp(`(?:^| )(?:from|galing(?: sa)?) (.+?) ${TO} (.+)$`), false],
  [new RegExp(`(?:^| )${TO} (.+?) (?:from|galing(?: sa)?) (.+)$`), true],
  [new RegExp(`(?:^| )${SHIFT} (.+?) ${TO} (.+)$`), false],
]
const INTO = new RegExp(`(?<![^\\s])(?:to|into|in|sa|papunta|papuntang)${SMALL} (${MARK}.)${END}`, "u")

const PAID_BY = new RegExp(`(\\d\\S*) ((?:paid |bayad )?(?:from|out of|galing(?: sa)?) (?:(?:my|the|sa) )?(?:${MARK}.|${SAVED})(?: (?:${SAVED}|fund|account|goal))?)(?= |$)`, "giu")
/** What paid for a thing tied to its price with `held`: in "flight 8000 from japan hotel 9000 from japan" each has its own. */
export const holdSources = (line: string, held: string) => line.replace(PAID_BY, (all) => all.replaceAll(" ", held))

/** Whether the words of a line say that savings went down. In "save 500 from alkansya" the coins only go in with the rest. */
export const comesOut = (words: readonly string[]) => {
  const others = words.map((w) => (w === "alkansya" ? "coins" : w))
  const text = (others.some((w) => SAVE_WORDS.has(w)) ? others : words).join(" ")
  return GENERAL.test(text) || LEAVING.test(text) || /\b(?:savings|ipon) out\b/.test(text)
}
/** Whether a line only takes money out, by its own verb: "took", "transfer", "hiram". */
export const onlyOut = (words: readonly string[]) => words.some((w) => ONLY_OUT.has(w) || WITHDRAW_WORDS.has(w))

/** Folded letter by letter, so a place found in it is the same place in the line as typed. */
const flat = (line: string) => Array.from(line, (c) => (fold(c).length === c.length ? fold(c) : "_".repeat(c.length))).join("")
const bare = (word: string) => fold(word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")

export type Hidden = {
  text: string
  /** Words as they were typed. */
  show: (text: string) => string
  /** The goal a piece of the line names in full, or else the one its words come closest to. */
  goalIn: (text: string) => string | null
}

/**
 * Puts a mark in place of each open goal that's named in full, the longest name first. Only in a line about savings: "rent
 * 5000" is the rent, whatever the goals are called. A goal called just "Savings" is only meant when money is put in or
 * taken out: "from savings" is all of them.
 */
export function hideGoals(text: string, { goals }: Pots): Hidden {
  const open = goals.map(({ goal }) => goal).filter((g) => !g.done).slice(0, 80) // prettier-ignore
  const plain: Hidden = { text, show: (x) => x, goalIn: (x) => goalNamed(x, open) }
  if (!open.length) return plain
  let words = text.split(/\s+/).filter(Boolean)
  const about = words.map(bare)
  const acts = SAVE_WORDS.has(about[0]) || about.some((w) => WITHDRAW_WORDS.has(w))
  const saving = about.some((w) => SAVE_WORDS.has(w) || WITHDRAW_WORDS.has(w))
  const typed: string[] = []
  const longest = open.map((goal, i) => ({ i, name: goal.name.split(/\s+/).map(bare).filter(Boolean) })).sort((a, b) => b.name.length - a.name.length)
  for (const { i, name } of longest) {
    if (!name.length) continue
    const onlySavings = name.every((w) => SAVE_WORDS.has(w) || /^(?:my|our|the|fund)$/.test(w))
    // "laptop 45000 from laptop" says it twice, and "flight 8000 from japan, hotel 9000 from japan" is paid from it twice.
    for (let more = false; ; more = true) {
      const now = words.map(bare)
      const led = (k: number) => LED.test(now.slice(0, k).join(" "))
      // The word that opens "save 500" is what the line does, not a goal called Save.
      const places = now.flatMap((_, k) => ((k > 0 || !acts) && name.every((w, j) => now[k + j] === w) ? [k] : []))
      const at = places.find(led) ?? (more ? undefined : places[0])
      if (at === undefined) break
      const before = now.slice(0, at).join(" ")
      const from = led(at)
      const into = PUTTING.test(before) && new RegExp(`(?:^| )(?:to|into|in|sa|papunta|papuntang)${SMALL}$`, "u").test(before)
      if (onlySavings ? !acts || from : !(saving || from || into)) break
      const [, said, end] = /^(.*?)([,;:]?)$/.exec(words.slice(at, at + name.length).join(" "))!
      typed[i] = said
      words = [...words.slice(0, at), MARK + String.fromCodePoint(FIRST + i) + end, ...words.slice(at + name.length)]
    }
  }
  const marks = new RegExp(`${MARK}(.)`, "gu")
  const which = (x: string) => new RegExp(marks, "u").exec(x)?.[1].codePointAt(0)
  return {
    text: words.join(" "),
    show: (x) => x.replace(marks, (_, c: string) => typed[c.codePointAt(0)! - FIRST] ?? ""),
    goalIn: (x) => (which(x) === undefined ? goalNamed(x, open) : (open[which(x)! - FIRST]?.id ?? null)),
  }
}

/**
 * What paid for something, taken out of the words around it: "laptop from savings", "ticket from japan trip", "used my savings
 * for medicine". `goal` is the one named as the source, and `said` whether the line has the word savings, not only a goal's
 * name, which could be a person's or a shop's too. `part` is how much of it, when the line says so. Null when nothing came
 * out of savings.
 */
export function sourceIn(line: string, hidden: Hidden): { goal: string | null; rest: string; said: boolean; part?: string } | null {
  const text = flat(line)
  const found = GENERAL.exec(text) ?? NAMED.exec(text)
  if (!found) return null
  const amount = /[₱p]?\d[\d,.]*k?/.exec(found[0])?.[0] ?? ""
  // "laptop 45000, 30000 from savings": that much of it, and not all.
  const [, before, part] = /^(.*\d.*),\s*([₱p]?\d[\d,.]*k?)$/.exec(line.slice(0, found.index).trimEnd()) ?? [null, line.slice(0, found.index).trimEnd()]
  const rest = `${before}${line.slice(found.index + found[0].length)} ${amount}`
    .trim()
    .replace(/^[,;]\s*/, "")
    .replace(/^(?:for|on|para|pang|pambili|sa|ng|kay|bought|bumili|binili|paid)(?:\s+(?:for|sa|kay|the|my|a|ng|ako))*\s+/i, "")
  return { goal: found[0].includes(MARK) ? hidden.goalIn(found[0]) : null, rest, said: new RegExp(SAVED).test(found[0]), ...(part ? { part } : {}) }
}

/** "transfer 500 from savings to japan trip": out of one and into the other, by goal; null is savings in general. */
export function moveIn(line: string, hidden: Hidden): { from: string | null; to: string | null } | null {
  const text = flat(line)
  const ends = MOVES.map((way) => way.exec(text)?.slice(1, 3))
  const words = text.replace(/(?:^| )[₱p]?\d[\d,.]*k?(?= |$)/g, "")
  const partly = PUTTING.test(text) ? PARTLY.map(([way, swapped]) => (swapped ? way.exec(words)?.slice(1).reverse() : way.exec(words)?.slice(1))) : []
  for (const found of [ends[0], ends[1]?.toReversed(), ...partly]) {
    if (!found) continue
    const [a, b] = found.map((x) => (new RegExp(`^(?:(?:my|the) )?${SAVED}$`).test(x) ? null : (hidden.goalIn(x) ?? undefined)))
    if (a !== undefined && b !== undefined && a !== b) return { from: a, to: b }
  }
  return null
}

/** "put 500 in laptop", "transfer 500 to japan": the goal it goes into, said without the word save, as the line has it. */
export function putInto(line: string, hidden: Hidden): string | null {
  const text = flat(line)
  if (!PUTTING.test(text) || /\b(?:from|galing)\b/.test(text)) return null
  const named = INTO.exec(text)?.[1]
  if (named) return named
  const words = /(?:^| )(?:to|into|papunta(?:ng)?(?: sa)?) (.+)$/.exec(line)?.[1]
  return words && hidden.goalIn(words) ? words : null
}

/**
 * What paid for something, and how much of it: all of the price, or what's there when that's less. `said` is whether the line
 * names the goal as what paid, and not only as what was bought.
 */
export function paidFrom(amount: number, goal: string | null, { total, goals }: Pots, said = false): Pick<Entry, "goal" | "covered"> {
  const pot = goals.find((g) => g.goal.id === goal)
  // An empty goal can't have paid while there are other savings, so then it's savings in general. With nothing logged there,
  // your word is all there is.
  const own = pot && (said || pot.saved > 0 || total <= 0)
  const held = own ? pot.saved : total
  return { goal: own ? pot.goal.id : "", ...(held > 0 && held < amount ? { covered: held } : {}) }
}

/** The pots once an entry is saved, so the next one on the same line or page doesn't use the same money again. */
export function after(pots: Pots, e: Pick<Entry, "amount" | "income" | "category" | "goal" | "covered">): Pots {
  const by = isSaving(e) ? (e.income ? -e.amount : e.amount) : e.goal === undefined ? 0 : -(e.covered ?? e.amount)
  if (!by) return pots
  const named = pots.goals.some((g) => g.goal.id === e.goal)
  return { total: pots.total + by, goals: pots.goals.map((g) => ((named ? g.goal.id === e.goal : g.goal.rest) ? { ...g, saved: g.saved + by } : g)) }
}
