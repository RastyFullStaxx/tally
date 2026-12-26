// The message to a friend about what they still owe. They read it and look the day up, so it only says what's certain.
import { shortDate } from "./dates.ts"
import { formatPeso } from "./format.ts"
import { isLoan, type Entry } from "./model.ts"
import type { Person } from "./people.ts"

const LISTED = 5
const about = (e: Entry) => (isLoan(e) ? "what you borrowed" : e.note)

/** What's open since the two of you were last even, newest first. */
function openLines({ lines }: Person): Person["lines"] {
  let sum = 0
  let open: Person["lines"] = []
  for (const line of lines.toReversed()) {
    sum += line.amount
    open = sum === 0 ? [] : [line, ...open]
  }
  return open
}

export function reminder(person: Person): string {
  const lines = openLines(person)
  const first = lines.at(-1)
  const say = (what: string) => `Hi ${person.name}! Small reminder about ${formatPeso(person.balance)}${what}`
  const thanks = "Whenever you can, thank you!"
  if (!first) return say(`. ${thanks}`)
  // Once something was paid back, nobody can say which of the lines are still open.
  if (lines.some((l) => l.amount < 0)) return say(`, what's left since ${shortDate(first.entry.date)}. ${thanks}`)
  if (lines.length === 1) return say(`${about(first.entry) ? ` for ${about(first.entry)} on` : " from"} ${shortDate(first.entry.date)}. ${thanks}`)
  const listed = lines.slice(0, lines.length > LISTED + 1 ? LISTED : lines.length)
  const rest = lines.slice(listed.length)
  const rows = listed.map(({ entry, amount }) => `${about(entry) ? `${about(entry)}, ` : ""}${shortDate(entry.date)}: ${formatPeso(amount)}`)
  if (rest.length) rows.push(`and ${rest.length} more since ${shortDate(first.entry.date)}: ${formatPeso(rest.reduce((n, l) => n + l.amount, 0))}`)
  return `${say(":")}\n${rows.join("\n")}\n${thanks}`
}
