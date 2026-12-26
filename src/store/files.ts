// Files out of and into the app: the share sheet on a phone, a download elsewhere.
import { localDate } from "@/lib/dates"
import { categoriesOf } from "@/lib/categories"
import { restoreBackup, summarize, toBackup, toCsv, type Restore } from "@/lib/backup"
import { count } from "@/lib/format"
import type { Data } from "@/lib/model"
import { saveLastBackup } from "@/store/device"

/** Hands a file to the share sheet (Save to Files on iPhone), or downloads it where a phone won't share one. Null when you closed the sheet. */
async function shareFile(file: File): Promise<"shared" | "downloaded" | null> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return "shared"
    } catch (error) {
      if ((error as Error).name === "AbortError") return null
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return "downloaded"
}

/** Saves a backup file and says what's in it. An empty notebook makes no file. */
export async function exportBackup(data: Data): Promise<string | null> {
  const text = toBackup(data)
  if (!text) return "This copy of Tally is empty, so there's nothing to back up. If you use Tally from another icon or browser, back up from there."
  const { entries } = summarize(data)
  // The number tells two files of one day apart, where a phone's picker shows only their names.
  const went = await shareFile(new File([text], `tally-backup-${localDate()}-${entries}-${entries === 1 ? "entry" : "entries"}.json`, { type: "application/json" }))
  if (!went) return null
  saveLastBackup({ at: Date.now(), entries })
  return went === "shared" ? `Backed up ${count(entries, "entry", "entries")}.` : "Saved in your downloads. Keep a copy off this phone too."
}

/** The notebook copies that couldn't be read, as they were, for someone who can repair them. */
export const exportUnreadable = (text: string) => shareFile(new File([text], `tally-unreadable-${localDate()}.json`, { type: "application/json" }))

/** Every entry as a CSV for Numbers, Excel or Google Sheets. It's a copy to read, not a backup. */
export const exportCsv = (data: Data) => shareFile(new File([toCsv(data.entries, categoriesOf(data.categories), data.goals)], `tally-entries-${localDate()}.csv`, { type: "text/csv" }))

export async function readBackup(file: File, current: Data): Promise<Restore> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await file.text())
  } catch {
    // Also a whole backup that's still in iCloud, or one that was cut off on its way.
    throw new Error("Tally couldn't read that file. If it's your backup, download it again and try once more.")
  }
  return restoreBackup(current, parsed)
}
