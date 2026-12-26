// What this phone remembers for the sheets, and keeps out of backups: recent searches, and what was deleted.
import { readEntry, type Entry } from "@/lib/model"
import { readJson, write } from "@/store/device"

const RECENT = 6
export const recentSearches = () => readJson<string[]>("tally:searches", [])
export const clearSearches = () => write("tally:searches", "[]")
export function rememberSearch(query: string) {
  const text = query.trim()
  if (text.length < 2) return
  write("tally:searches", JSON.stringify([text, ...recentSearches().filter((q) => q.toLowerCase() !== text.toLowerCase())].slice(0, RECENT)))
}

/**
 * Entries deleted on this phone, whole and newest first. The daily versions don't have one that was typed and
 * deleted on the same day. They stay out of the notebook and its backups: what you deleted shouldn't travel with it.
 */
export type Deleted = { at: number; entry: Entry }
const BIN = 300
const BIN_DAYS = 14
const deleted = () => readJson<Deleted[]>("tally:deleted", [])
/** The ones young enough to show. A time ahead of now was written by a wrong clock, so it counts as just now. */
export const recentlyDeleted = (now = Date.now()) =>
  deleted().flatMap(({ at, entry }) => {
    const known = readEntry(entry)
    return known && at > now - BIN_DAYS * 86_400_000 ? [{ at: Math.min(at, now), entry: known }] : []
  })
// Old ones only make room for new ones here: going by a clock that's wrong today would empty the list for good.
export function rememberDeleted(gone: readonly Entry[], now = Date.now()) {
  const ids = new Set(gone.map((e) => e.id))
  write("tally:deleted", JSON.stringify([...gone.map((entry) => ({ at: now, entry })), ...deleted().filter((d) => !ids.has(d.entry?.id))].slice(0, BIN)))
}
