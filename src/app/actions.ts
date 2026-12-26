// What the buttons do. Ids and clock readings are made here, away from rendering, and every change that can be undone
// says so with an Undo.
import { alreadyDue, keptFor, mayHavePaid } from "@/lib/bills"
import { bookOf } from "@/lib/book"
import { unlogged } from "@/lib/cash"
import { localDate, fullDate, longDate } from "@/lib/dates"
import { capitalize, formatPeso, formatPesoWhole } from "@/lib/format"
import { goalNews, overdrew, refundOf } from "@/lib/goals"
import { addEntries, editEntry, intoGoal, logMissing, newEntry, removeEntries, restoreEntries, withCheck, withGoal, withoutCheck, withoutGoal, withoutPlanned, withPlanned } from "@/lib/ledger"
import { FIRST_GOAL, isLoan, isSaving, othersShare, type Data, type Entry, type SavingGoal } from "@/lib/model"
import { payerOf } from "@/lib/describe"
import { describeOdd, oddAmount } from "@/lib/odd"
import type { Draft, Reading } from "@/lib/line/reading"
import { peopleOf } from "@/lib/people"
import { rememberDeleted } from "@/store/device"
import { change, currentData } from "@/store/notebook"
import { hush, openSheet, say, showDay } from "@/store/ui"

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
        say(`${formatPeso(amount)} is back in ${goal?.name ?? "savings"}.`, { label: "Undo", run: () => (change((d) => editEntry(d, entry, Date.now())), hush()) })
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
      say(`${goal.name} is finished.`, { label: "Undo", run: () => (change((d) => withGoal(d, { ...goal, at: Date.now() })), hush()) })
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
  say(`${formatPeso(draft.amount)} kept for ${longDate(date)}. Log it when you pay.`, { label: "Undo", run: () => (change((d) => withoutPlanned(d, kept.id, Date.now())), hush()) })
}

/** Saves a line read on Today. `day` is the page it was typed on; the line itself may name another. */
export function saveReading(reading: Exclude<Reading, { kind: "hint" }>, day: string) {
  // A message about the line before would read as one about this line.
  hush()
  if (reading.kind === "later") return keep(reading)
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
  const payer = payerOf(entries)
  const owed = payer && formatPeso(entries.at(-1)!.amount)
  say(payer ? `Added. ${payer} paid, so you owe ${owed}.` : `Added ${entries.length} entries${skipped ? `, left out ${skipped}` : ""}.`, { label: "Undo", run: () => removeMany(entries) })
}

export function saveEdit(entry: Entry) {
  change((d) => editEntry(d, entry, Date.now()))
}

export function removeEntry(entry: Entry) {
  rememberDeleted([entry])
  change((d) => removeEntries(d, [entry.id], Date.now()).data)
  say(`Deleted ${entry.note || "entry"}, ${formatPeso(entry.amount)}.`, { label: "Undo", run: () => (change((d) => restoreEntries(d, [entry], Date.now())), hush()) })
}

export function removeMany(entries: Entry[]) {
  change((d) => removeEntries(d, entries.map((e) => e.id), Date.now()).data) // prettier-ignore
  hush()
}

/**
 * Saves a goal and gives back its id. The first one ever has the id older versions look for. `loose` are savings that were
 * for it before it was a goal: they go into it in the same change.
 */
export function saveGoal(goal: Omit<SavingGoal, "id" | "at"> & { id?: string }, loose: readonly string[] = []): string {
  const { goals, deleted, entries } = currentData()
  const taken = goals?.some((g) => g.id === FIRST_GOAL) || deleted?.[FIRST_GOAL] !== undefined
  const id = goal.id ?? (taken ? crypto.randomUUID() : FIRST_GOAL)
  change((d) => withGoal(intoGoal(d, loose, id, Date.now()), { ...goal, id, at: Date.now() }))
  const moved = entries.filter((e) => loose.includes(e.id))
  const was = goals?.find((g) => g.id === id)
  if (moved.length)
    say(`What you had put aside for ${goal.name} is in it now.`, {
      label: "Undo",
      run: () => {
        change((d) => {
          const back = moved.reduce((next, e) => editEntry(next, e, Date.now()), d)
          return was ? withGoal(back, { ...was, at: Date.now() }) : withoutGoal(back, id, Date.now())
        })
        hush()
      },
    })
  return id
}

/** The same thing again, today. A saving goes to the same goal. What savings paid for once isn't paid by them again. */
export function repeatEntry(same: Entry) {
  const { amount, income, note, category, own, parts, people, goal } = same
  const kept = isSaving(same) && goal && currentData().goals?.some((g) => g.id === goal && !g.done)
  const entry = make({ amount, income, note, category, ...(own ? { own } : {}), ...(parts ? { parts } : {}), ...(people ? { people } : {}), ...(kept ? { goal } : {}) }, localDate())
  change((d) => addEntries(d, [entry]))
  say(`Logged ${note || "it"} again today, ${formatPeso(amount)}.`, { label: "Undo", run: () => removeMany([entry]) })
}

/** Whether there's enough in the notebook that losing it would hurt. */
export const worthBackingUp = () => bookOf(currentData().entries).size >= 20

/** Hands over a backup file and says what's in it. */
export async function exportAll() {
  const { exportBackup } = await import("@/store/files")
  const said = await exportBackup(currentData())
  if (said) say(said)
}
