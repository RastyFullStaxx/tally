// What the sheets change: one entry, several at once, or a goal, each with its Undo. Apart from the other actions, so it comes
// with the sheets and not with the first line typed.
import { make, removeMany, standing } from "@/app/actions"
import { filedUnder, keyOf, type Categories } from "@/lib/categories"
import { fullDate, localDate } from "@/lib/dates"
import type { Bill } from "@/lib/bills"
import { again, whatChanged } from "@/lib/editing"
import { capitalize, count, formatPeso } from "@/lib/format"
import { addEntries, editEntry, removeEntries, restoreEntries, withGoal } from "@/lib/ledger"
import { intoGoal, withoutGoal } from "@/lib/changes"
import type { Entry, SavingGoal } from "@/lib/model"
import type { Draft } from "@/lib/line/reading"
import { asTheyWere, canFile, fileUnder, moveToDay, namesakes } from "@/lib/several"
import { withoutBill } from "@/lib/without-bill"
import { rememberDeleted } from "@/store/lately"
import { change, currentData } from "@/store/notebook"
import { say, undo } from "@/store/ui"

/**
 * Saves a changed entry and says what changed. When it moved to another category and others of the same name are still where
 * it was, that's worth asking about first: a shop that was filed wrong was filed wrong every week.
 */
export function saveEdit(entry: Entry, categories: Categories) {
  const was = currentData().entries.find((e) => e.id === entry.id)
  change((d) => editEntry(d, entry, Date.now()))
  if (!was) return
  const place = categories.get(keyOf(entry)).name
  const others = namesakes(currentData(), was, entry)
  if (!others.length)
    return say(
      whatChanged(was, entry, place),
      undo(() => change((d) => editEntry(d, was, Date.now())))
    )
  const one = others.length === 1
  say(
    `${one ? "One more is" : `${others.length} more are`} called ${entry.note}. Move ${one ? "it" : "them"} to ${place} too?`,
    {
      label: one ? "Move it" : "Move them",
      run: () => {
        change((d) => fileUnder(d, ids(others), entry, Date.now()))
        say(`${many([was, ...others])} are in ${place} now.`, back([was, ...others]))
      },
    },
    10_000
  )
}

export function removeEntry(entry: Entry) {
  rememberDeleted([entry])
  change((d) => removeEntries(d, [entry.id], Date.now()).data)
  say(
    `Deleted ${entry.note || "entry"}, ${formatPeso(entry.amount)}.`,
    undo(() => change((d) => restoreEntries(d, [entry], Date.now())))
  )
}

/** Money paid back, one way or the other, from a person's page. */
export function settleUp(draft: Draft, name: string) {
  const entry = make(draft, localDate())
  change((d) => addEntries(d, [entry]))
  say((name && standing(name)) || "Saved.", undo(() => removeMany([entry]))) // prettier-ignore
}

/** Takes a bill off the list, one you added or one Tally found: it's no longer counted on, and what was paid stays as it is. */
export function dropBill(bill: Bill) {
  const { data: without, back } = withoutBill(currentData(), bill, localDate(), Date.now())
  change(() => without)
  say(
    `${capitalize(bill.name)} isn't counted on any more.`,
    undo(() => change((d) => back(d, Date.now())))
  )
}

const ids = (entries: readonly Entry[]) => entries.map((e) => e.id)
const many = (entries: readonly Entry[]) => count(entries.length, "entry", "entries")
const back = (entries: readonly Entry[]) => undo(() => change((d) => asTheyWere(d, entries, Date.now())))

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
  say(
    `Deleted ${many(entries)}.`,
    undo(() => change((d) => restoreEntries(d, entries, Date.now())))
  )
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
    say(
      `What you had put aside for ${goal.name} is in it now.`,
      undo(() =>
        change((d) => {
          const back = moved.reduce((next, e) => editEntry(next, e, Date.now()), d)
          return was ? withGoal(back, { ...was, at: Date.now() }) : withoutGoal(back, id, Date.now())
        })
      )
    )
  return id
}

/** The same thing again, today. */
export function repeatEntry(same: Entry) {
  const entry = make(again(currentData(), same), localDate())
  const { note, amount } = entry
  change((d) => addEntries(d, [entry]))
  say(
    `Logged ${note || "it"} again today, ${formatPeso(amount)}.`,
    undo(() => removeMany([entry]))
  )
}
