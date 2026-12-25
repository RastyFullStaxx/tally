// Files out of and into the app: the share sheet on a phone, a download elsewhere.
import { localDate } from "@/lib/dates"
import { categoriesOf } from "@/lib/categories"
import { restoreBackup, summarize, toBackup, toCsv, type Restore } from "@/lib/backup"
import type { Data } from "@/lib/model"
import { saveLastBackup } from "@/store/device"

/** Hands a file to the share sheet (Save to Files on iPhone), or downloads it. False when you closed the sheet. */
async function shareFile(file: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      if ((error as Error).name === "AbortError") return false
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}

/** Saves a backup file and says what's in it. An empty notebook makes no file. */
export async function exportBackup(data: Data): Promise<string | null> {
  const text = toBackup(data)
  if (!text) return "This copy of Tally is empty, so there's nothing to back up. If you use Tally from another icon or browser, back up from there."
  const { entries } = summarize(data)
  const done = await shareFile(new File([text], `tally-backup-${localDate()}.json`, { type: "application/json" }))
  if (!done) return null
  saveLastBackup({ at: Date.now(), entries })
  return `Backed up ${entries.toLocaleString("en")} ${entries === 1 ? "entry" : "entries"}.`
}

/** The notebook copies that couldn't be read, as they were, for someone who can repair them. */
export const exportUnreadable = (text: string) => shareFile(new File([text], `tally-unreadable-${localDate()}.json`, { type: "application/json" }))

/** Every entry as a CSV for Numbers, Excel or Google Sheets. It's a copy to read, not a backup. */
export const exportCsv = (data: Data) => shareFile(new File([toCsv(data.entries, categoriesOf(data.categories), data.goals)], `tally-entries-${localDate()}.csv`, { type: "text/csv" }))

export async function readBackup(file: File, current: Data): Promise<Restore> {
  let parsed: unknown
  try {
    const text = await file.text()
    parsed = JSON.parse(text)
    // Nothing Tally writes is ever this deep, and what is couldn't be written back.
    if (/[[{]{100}/.test(text.replace(/"(?:[^"\\]|\\.)*"|[^[\]{}]/g, ""))) throw new Error("Too deep")
  } catch {
    throw new Error("That file isn't a Tally backup.")
  }
  return restoreBackup(current, parsed)
}
