// What the sheets change: one entry, several at once, or a goal, each with its Undo. Apart from the other actions, so it comes
// with the sheets and not with the first line typed.
import { make, removeMany } from "@/app/actions"
import { filedUnder, type Categories } from "@/lib/categories"
import { fullDate, localDate } from "@/lib/dates"
import type { Bill } from "@/lib/bills"
import { capitalize, count, formatPeso } from "@/lib/format"
import { addEntries, editEntry, intoGoal, removeEntries, restoreEntries, withGoal, withoutGoal } from "@/lib/ledger"
import { isSaving, type Entry, type SavingGoal } from "@/lib/model"
import { asTheyWere, canFile, fileUnder, moveToDay } from "@/lib/several"
import { withoutBill } from "@/lib/without-bill"
import { rememberDeleted } from "@/store/device"
import { change, currentData } from "@/store/notebook"
import { hush, say } from "@/store/ui"

export function saveEdit(entry: Entry) {
  change((d) => editEntry(d, entry, Date.now()))
}

export function removeEntry(entry: Entry) {
  rememberDeleted([entry])
  change((d) => removeEntries(d, [entry.id], Date.now()).data)
  say(`Deleted ${entry.note || "entry"}, ${formatPeso(entry.amount)}.`, { label: "Undo", run: () => (change((d) => restoreEntries(d, [entry], Date.now())), hush()) })
}

/** Takes a bill off the list, one you added or one Tally found: it's no longer counted on, and what was paid stays as it is. */
export function dropBill(bill: Bill) {
  const { data: without, back } = withoutBill(currentData(), bill, localDate(), Date.now())
  change(() => without)
  say(`${capitalize(bill.name)} isn't counted on any more.`, { label: "Undo", run: () => (change((d) => back(d, Date.now())), hush()) })
}

const ids = (entries: readonly Entry[]) => entries.map((e) => e.id)
const many = (entries: readonly Entry[]) => count(entries.length, "entry", "entries")
const back = (entries: readonly Entry[]) => ({ label: "Undo", run: () => (change((d) => asTheyWere(d, entries, Date.now())), hush()) })

export function fileSeveral(entries: readonly Entry[], key: string, categories: Categories) {
  const able = entries.filter(canFile)
  change((d) => fileUnder(d, ids(able), filedUnder(key, categories), Date.now()))
  const others = entries.length - able.length
  say(`${many(able)} moved to ${categories.get(key).name}.${others ? ` The other ${others === 1 ? "one isn't" : `${others} aren't`} spending.` : ""}`, back(able))
}

export function moveSeveral(entries: readonly Entry[], date: string) {
  change((d) => moveToDay(d, ids(entries), date, Date.now()))
  say(`${many(entries)} moved to ${fullDate(date)}.`, back(entries))
}

export function deleteSeveral(entries: readonly Entry[]) {
  rememberDeleted(entries)
  change((d) => removeEntries(d, ids(entries), Date.now()).data)
  say(`Deleted ${many(entries)}.`, { label: "Undo", run: () => (change((d) => restoreEntries(d, entries, Date.now())), hush()) })
}

/**
 * Saves a goal and gives back its id. A new one always gets one of its own: while every notebook's first goal had the same,
 * restoring a tab's notebook into the icon's put Baguio trip in the place of Laptop. `loose` are savings that were for it
 * before it was a goal: they go into it in the same change.
 */
export function saveGoal(goal: Omit<SavingGoal, "id" | "at"> & { id?: string }, loose: readonly string[] = []): string {
  const { goals, entries } = currentData()
  const id = goal.id ?? crypto.randomUUID()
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
