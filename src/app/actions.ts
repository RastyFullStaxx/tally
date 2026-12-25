// What the buttons do. Ids and clock readings are made here, away from rendering, and every change that can be undone
// says so with an Undo.
import type { Action } from "@/lib/advice/rules"
import { bookOf } from "@/lib/book"
import { savingsNow, unlogged } from "@/lib/cash"
import { localDate, fullDate, monthOf } from "@/lib/dates"
import { formatPeso } from "@/lib/format"
import { addEntries, editEntry, logMissing, newEntry, removeEntries, restoreEntries, withCheck, withoutCheck } from "@/lib/ledger"
import { isLoan, isSaving, othersShare, type Entry } from "@/lib/model"
import { describeOdd, oddAmount } from "@/lib/odd"
import type { Draft, Reading } from "@/lib/parse"
import { peopleOf } from "@/lib/people"
import { markLoans, oldLoans } from "@/lib/tidy"
import { rememberDeleted } from "@/store/device"
import { change, currentData } from "@/store/notebook"
import { hush, openSheet, say, showDay, writeLine } from "@/store/ui"

const make = (draft: Draft, date: string) => newEntry(draft, date, crypto.randomUUID(), Date.now())

/** What to say after saving, when there's something worth saying. Most lines just appear. */
function afterSaving(entry: Entry, shown: string) {
  const data = currentData()
  const owing = entry.people?.filter((p) => p.name) ?? []
  if (!entry.income && owing.length > 1) return say(`${formatPeso(othersShare(entry))} to get back from ${owing.map((p) => p.name).join(" and ")}.`)
  if (entry.people?.length) {
    const [share] = entry.people
    const person = peopleOf(data.entries).find((p) => p.name.toLowerCase() === share.name.toLowerCase())
    if (person && share.name)
      return say(
        person.balance === 0
          ? `All settled with ${person.name}.`
          : person.balance > 0
            ? `${person.name} owes you ${formatPeso(person.balance)}.`
            : `You owe ${person.name} ${formatPeso(-person.balance)}.`
      )
    if (!isLoan(entry)) return say(`${formatPeso(share.amount)} to get back from the others.`)
  }
  if (isSaving(entry) && entry.income && savingsNow(data, entry.date).amount < 0)
    return say("That's more than you've logged as saved.", { label: "Fix", run: () => openSheet({ kind: "entry", entry }) })
  const odd = oddAmount(data.entries, entry)
  if (odd) return say(describeOdd(odd, entry.amount), { label: "Fix", run: () => openSheet({ kind: "entry", entry }) })
  if (entry.date !== shown) say(`Saved to ${fullDate(entry.date)}.`, { label: "Go there", run: () => showDay(entry.date === localDate() ? null : entry.date) })
}

/** Saves a line read on Today. `day` is the page it was typed on; the line itself may name another. */
export function saveReading(reading: Exclude<Reading, { kind: "hint" }>, day: string) {
  // A message about the line before would read as one about this line.
  hush()
  if (reading.kind === "balance") {
    const check = { id: crypto.randomUUID(), of: reading.of, date: localDate(), at: Date.now(), amount: reading.amount }
    const missing = unlogged(currentData(), check, check.date)
    change((d) => withCheck(d, check))
    const what = reading.of === "cash" ? "In hand" : "In savings"
    if (reading.of === "cash" && missing && missing >= 100)
      say(`${formatPeso(missing)} went out without being logged.`, {
        label: "Log it",
        run: () => {
          const entry = make({ amount: missing, income: false, note: "not logged", category: "other" }, check.date)
          change((d) => logMissing(d, entry, check.id))
          say(`Logged ${formatPeso(missing)} in Other.`, { label: "Undo", run: () => removeMany([entry]) })
        },
      })
    else say(`${what}: ${formatPeso(reading.amount)}. Tally counts from here.`, { label: "Undo", run: () => (change((d) => withoutCheck(d, check.id, Date.now())), hush()) })
    return
  }
  const entry = make(reading.draft, reading.date ?? day)
  change((d) => addEntries(d, [entry]))
  afterSaving(entry, day)
}

/** Saves several pasted lines at once, with one Undo for all of them. */
export function saveMany(readings: Extract<Reading, { kind: "entry" }>[], day: string, skipped: number) {
  const entries = readings.map((r, i) => ({ ...make(r.draft, r.date ?? day), createdAt: Date.now() + i }))
  change((d) => addEntries(d, entries))
  say(`Added ${entries.length} entries${skipped ? `, left out ${skipped}` : ""}.`, { label: "Undo", run: () => removeMany(entries) })
}

export function saveEdit(entry: Entry) {
  change((d) => editEntry(d, entry, Date.now()))
}

export function removeEntry(entry: Entry) {
  rememberDeleted(entry)
  change((d) => removeEntries(d, [entry.id], Date.now()).data)
  say(`Deleted ${entry.note || "entry"}, ${formatPeso(entry.amount)}.`, { label: "Undo", run: () => (change((d) => restoreEntries(d, [entry], Date.now())), hush()) })
}

function removeMany(entries: Entry[]) {
  change((d) => removeEntries(d, entries.map((e) => e.id), Date.now()).data) // prettier-ignore
  hush()
}

/** The same thing again, today. */
export function repeatEntry({ amount, income, note, category, own, parts, people }: Entry) {
  const entry = make({ amount, income, note, category, ...(own ? { own } : {}), ...(parts ? { parts } : {}), ...(people ? { people } : {}) }, localDate())
  change((d) => addEntries(d, [entry]))
  say(`Logged ${note || "it"} again today, ${formatPeso(amount)}.`, { label: "Undo", run: () => removeMany([entry]) })
}

/** Does what an advice card's button says. */
export function act(action: Action) {
  switch (action.type) {
    case "budget":
      return openSheet({ kind: "budget", month: monthOf(localDate()), amount: action.amount, limits: action.limits })
    case "write":
      return writeLine(action.text)
    case "search":
      return openSheet({ kind: "search", text: action.text, category: action.category })
    case "person":
      return openSheet({ kind: "person", who: action.key })
    case "loans": {
      const { entries } = currentData()
      const marked = new Set(oldLoans(entries).map((e) => e.id))
      const before = entries.filter((e) => marked.has(e.id))
      change((d) => markLoans(d, Date.now()))
      const undo = () => (change((d) => before.reduce((next, e) => editEntry(next, e, Date.now()), d)), hush())
      return say(`${before.length} marked as lent. See who owes you in Budget.`, { label: "Undo", run: undo })
    }
    default:
      return openSheet({ kind: action.type })
  }
}

/** Whether there's enough in the notebook that losing it would hurt. */
export const worthBackingUp = () => bookOf(currentData().entries).size >= 20

/** Hands over a backup file and says what's in it. */
export async function exportAll() {
  const { exportBackup } = await import("@/store/files")
  const said = await exportBackup(currentData())
  if (said) say(said)
}
