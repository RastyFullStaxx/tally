// What saving a line does. Ids and clock readings are made here, away from rendering, and every change that can be undone
// says so with an Undo. What the sheets change is in `edits.ts`, which comes with them.
import { tryAgain } from "@/app/updates"
import { alreadyDue, keptFor, mayHavePaid } from "@/lib/bills"
import { bookOf } from "@/lib/book"
import { localDate, fullDate, longDate } from "@/lib/dates"
import { capitalize, formatPeso, formatPesoWhole } from "@/lib/format"
import { goalNews, overdrew, refundOf } from "@/lib/goals"
import { addEntries, editEntry, logMissing, newEntry, removeEntries, withCheck, withGoal, withoutCheck, withoutPlanned, withPlanned } from "@/lib/ledger"
import { isLoan, othersShare, type Check, type Data, type Entry } from "@/lib/model"
import { categoriesOf } from "@/lib/categories"
import { amountOf, labelOf, payerOf } from "@/lib/describe"
import { describeOdd, oddAmount } from "@/lib/odd"
import type { Draft, Reading } from "@/lib/line/reading"
import { peopleOf } from "@/lib/people"
import { unwritten, type Unwritten } from "@/lib/unwritten"
import { change, currentData } from "@/store/notebook"
import { hush, openSheet, say, showDay, tell, undo } from "@/store/ui"

export const make = (draft: Draft, date: string) => newEntry(draft, date, crypto.randomUUID(), Date.now())

/** How things stand with someone, by their name. */
export function standing(name: string): string | null {
  const person = peopleOf(currentData().entries).find((p) => p.name.toLowerCase() === name.toLowerCase())
  if (!person) return null
  const { balance } = person
  return balance === 0 ? `All settled with ${person.name}.` : balance > 0 ? `${person.name} owes you ${formatPeso(balance)}.` : `You owe ${person.name} ${formatPeso(-balance)}.`
}

/** What to say after saving, when there's something worth saying. Most lines just appear. */
function afterSaving(entry: Entry, shown: string) {
  const data = currentData()
  const owing = entry.people?.filter((p) => p.name) ?? []
  if (!entry.income && owing.length > 1) return say(`${formatPeso(othersShare(entry))} to get back from ${owing.map((p) => p.name).join(" and ")}.`)
  if (entry.people?.length) {
    const [share] = entry.people
    const now = share.name && standing(share.name)
    if (now) return say(now)
    if (!isLoan(entry)) return say(`${formatPeso(share.amount)} to get back from the others.`)
  }
  if (overdrew(data, entry)) return say("That's more than you've logged as saved.", { label: "Fix", run: () => openSheet({ kind: "entry", entry }) })
  if (goalMet(data, entry)) return
  const bought = refundOf(data, entry)
  if (bought) {
    const goal = data.goals?.find((g) => g.id === bought.goal)
    const { id, date, amount, note, createdAt } = entry
    const back: Entry = { id, date, amount, note, createdAt, income: false, category: "savings", ...(goal ? { goal: goal.id } : {}) }
    return say(`${goal?.name ?? "Savings"} paid for that. Put it back there?`, {
      label: "Put it back",
      run: () => {
        change((d) => editEntry(d, back, Date.now()))
        say(
          `${formatPeso(amount)} is back in ${goal?.name ?? "savings"}.`,
          undo(() => change((d) => editEntry(d, entry, Date.now())))
        )
      },
    })
  }
  const paid = mayHavePaid(data, entry, localDate())
  if (paid)
    return say(`Was this ${capitalize(paid.plan.name)}?`, {
      label: "Yes",
      // From now on an entry like this pays it.
      run: () => {
        change((d) => withPlanned(d, { ...paid.plan, item: paid.item, at: Date.now() }))
        say(`${capitalize(paid.plan.name)} is paid.`)
      },
    })
  const odd = oddAmount(data.entries, entry)
  if (odd) return say(describeOdd(odd, entry.amount), { label: "Fix", run: () => openSheet({ kind: "entry", entry }) })
  if (entry.date !== shown) say(`Saved to ${fullDate(entry.date)}.`, { label: "Go there", run: () => showDay(entry.date === localDate() ? null : entry.date) })
}

/** Says so when a saving completes its goal, or when the goal was just bought. Tells whether it said anything. */
function goalMet(data: Data, entry: Entry): boolean {
  const met = goalNews(data, entry, localDate())
  if (!met) return false
  const { goal, news } = met
  if (news === "full") {
    say(`${goal.name} is all there: ${formatPesoWhole(goal.amount)}.`, { label: "See it", run: () => openSheet({ kind: "goals", id: goal.id }) })
    return true
  }
  say(`Paid from ${goal.name}. Finished with that goal?`, {
    label: "Yes",
    run: () => {
      change((d) => withGoal(d, { ...goal, done: localDate(), at: Date.now() }))
      say(
        `${goal.name} is finished.`,
        undo(() => change((d) => withGoal(d, { ...goal, at: Date.now() })))
      )
    },
  })
  return true
}

/** Keeps something typed for a day that hasn't come yet. It's a bill until it's logged, so nothing counts as spent. */
function keep({ draft, date }: Extract<Reading, { kind: "later" }>) {
  const data = currentData()
  const bill = alreadyDue(data, draft, date, localDate())
  if (bill) return say(`${capitalize(bill.name)} is in your bills already, for ${longDate(bill.due)}.`, { label: "See bills", run: () => openSheet({ kind: "bills" }) })
  const kept = keptFor(data, draft, date, crypto.randomUUID(), Date.now())
  change((d) => withPlanned(d, kept))
  say(
    `${formatPeso(draft.amount)} kept for ${longDate(date)}. Log it when you pay.`,
    undo(() => change((d) => withoutPlanned(d, kept.id, Date.now())))
  )
}

/** Offers to write down what a balance says was missed, pay that was due first. Tells whether there was anything. */
function askMissing({ pays, out, day }: Unwritten, check: Check): boolean {
  const some = Math.abs(out) >= 100
  if (!pays.length && !some) return false
  const paid = pays.reduce((n, p) => n + p.amount, 0)
  const log = () => {
    const entries = pays.map(({ date, amount, note }) => make({ amount, income: true, note, category: "income" }, date))
    // Even more in hand than the pay explains says nothing about where that came from.
    if (some && (out > 0 || !paid)) entries.push(make({ amount: Math.abs(out), income: out < 0, note: "not logged", category: out < 0 ? "income" : "other" }, day))
    change((d) => entries.reduce((next, e) => logMissing(next, e, check.id), d))
    const when = day === check.date ? "" : `, on ${longDate(day)}`
    const said = !paid
      ? `${formatPeso(Math.abs(out))} ${out > 0 ? "in Other" : "as money that came in"}${when}`
      : `${formatPeso(paid)} in${entries.length > pays.length ? ` and ${formatPeso(out)} out` : ""}`
    say(
      `Logged ${said}.`,
      undo(() => removeMany(entries))
    )
  }
  const went = `${formatPeso(Math.abs(out))} ${out > 0 ? "went out without being logged" : "more than Tally counted came in"}`
  const text = !paid ? `${went}.` : `Did your pay of ${formatPeso(paid)} come${pays.length > 1 ? " in the meantime" : ` on ${longDate(pays[0].date)}`}?${out >= 100 ? ` Then ${went}.` : ""}`
  say(text, { label: paid && out >= 100 ? "Log both" : "Log it", run: log }, 10_000)
  return true
}

/** Saves a line read on Today. `day` is the page it was typed on; the line itself may name another. */
export function saveReading(reading: Exclude<Reading, { kind: "hint" }>, day: string) {
  // A message about the line before would read as one about this line.
  hush()
  if (reading.kind === "later") return keep(reading)
  if (reading.kind === "budget") return openSheet(reading)
  if (reading.kind === "balance") {
    const check = { id: crypto.randomUUID(), of: reading.of, date: localDate(), at: Date.now(), amount: reading.amount }
    const missed = reading.of === "cash" ? unwritten(currentData(), check) : null
    change((d) => withCheck(d, check))
    if (missed && askMissing(missed, check)) return
    const what = reading.of === "cash" ? "In hand" : "In savings"
    return say(
      `${what}: ${formatPeso(reading.amount)}. Tally counts from here.`,
      undo(() => change((d) => withoutCheck(d, check.id, Date.now())))
    )
  }
  const entry = make(reading.draft, reading.date ?? day)
  change((d) => addEntries(d, [entry]))
  const label = labelOf(entry, categoriesOf(currentData().categories))
  tell(`Saved. ${entry.note ? `${entry.note}, ` : ""}${amountOf(entry).text}, ${label}`)
  afterSaving(entry, day)
}

/** Saves several pasted lines at once, with one Undo for all of them. */
export function saveMany(readings: Extract<Reading, { kind: "entry" }>[], day: string, skipped: number) {
  const entries = readings.map((r, i) => ({ ...make(r.draft, r.date ?? day), createdAt: Date.now() + i }))
  change((d) => addEntries(d, entries))
  const payer = payerOf(entries)
  const owed = payer && formatPeso(entries.at(-1)!.amount)
  say(
    payer ? `Added. ${payer} paid, so you owe ${owed}.` : `Added ${entries.length} entries${skipped ? `, left out ${skipped}` : ""}.`,
    undo(() => removeMany(entries))
  )
}

export function removeMany(entries: Entry[]) {
  change((d) => removeEntries(d, entries.map((e) => e.id), Date.now()).data) // prettier-ignore
}

/** Whether there's enough in the notebook that losing it would hurt. */
export const worthBackingUp = () => bookOf(currentData().entries).size >= 20

/** Hands over a backup file and says what's in it. */
export async function exportAll() {
  const files = await import("@/store/files").catch(() => null)
  if (!files) return say("This part didn't open. Your entries are safe.", { label: "Try again", run: () => void tryAgain() }, 10_000)
  const { exportBackup } = files
  const said = await exportBackup(currentData())
  if (said) say(said)
}
