// What Search does with several entries at once, each with its Undo. Apart from the other actions, so it comes with the sheets.
import { filedUnder, type Categories } from "@/lib/categories"
import { fullDate } from "@/lib/dates"
import { count } from "@/lib/format"
import { removeEntries, restoreEntries } from "@/lib/ledger"
import type { Entry } from "@/lib/model"
import { asTheyWere, canFile, fileUnder, moveToDay } from "@/lib/several"
import { rememberDeleted } from "@/store/device"
import { change } from "@/store/notebook"
import { hush, say } from "@/store/ui"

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
