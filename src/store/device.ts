// Small choices that belong to this phone and stay out of backups: theme, whether the cat moves, recent searches, when
// the last backup was made. Blocked storage means the choice lasts until the app closes, which is harmless.
import type { Theme } from "@/lib/theme"

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Kept in memory by whoever asked.
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(read(key) ?? "null") as T) ?? fallback
  } catch {
    return fallback
  }
}

export const savedTheme = (): Theme => (read("tally:theme") === "light" ? "light" : "dark")
export const saveTheme = (theme: Theme) => write("tally:theme", theme)

export const catMoves = () => read("tally:animate-mascot") !== "off"
export const saveCatMoves = (on: boolean) => write("tally:animate-mascot", on ? "on" : "off")

export const helpSeen = () => read("tally:help-seen") !== null
export const markHelpSeen = () => write("tally:help-seen", "1")

const RECENT = 6
export const recentSearches = () => readJson<string[]>("tally:searches", [])
export const clearSearches = () => write("tally:searches", "[]")
export function rememberSearch(query: string) {
  const text = query.trim()
  if (text.length < 2) return
  write("tally:searches", JSON.stringify([text, ...recentSearches().filter((q) => q.toLowerCase() !== text.toLowerCase())].slice(0, RECENT)))
}

/** The last backup made from this phone: when, and how many entries it held. */
export type LastBackup = { at: number; entries: number }
export const lastBackup = () => readJson<LastBackup | null>("tally:last-backup", null)
export const saveLastBackup = (b: LastBackup) => write("tally:last-backup", JSON.stringify(b))

/** Reminders put off, by name, until a time. */
export const snoozed = (name: string, now = Date.now()) => (readJson<Record<string, number>>("tally:snoozed", {})[name] ?? 0) > now
export const snooze = (name: string, days: number, now = Date.now()) =>
  write("tally:snoozed", JSON.stringify({ ...readJson<Record<string, number>>("tally:snoozed", {}), [name]: now + days * 86_400_000 }))

/** Whether this is the Home Screen app. A browser tab on an iPhone keeps a separate notebook that Safari may clear. */
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
export const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
