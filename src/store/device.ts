// Small choices that belong to this phone and stay out of backups: theme, whether the cat moves, recent searches, when
// the last backup was made. Blocked storage means the choice lasts until the app closes, which is harmless.
import { readEntry, type Entry } from "@/lib/model"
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
export const saveLastBackup = (b: LastBackup | null) => write("tally:last-backup", JSON.stringify(b))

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

/** Reminders put off, by name, until a time. */
export const snoozed = (name: string, now = Date.now()) => (readJson<Record<string, number>>("tally:snoozed", {})[name] ?? 0) > now
export const snooze = (name: string, days: number, now = Date.now()) =>
  write("tally:snoozed", JSON.stringify({ ...readJson<Record<string, number>>("tally:snoozed", {}), [name]: now + days * 86_400_000 }))

/**
 * What was written with the clock ahead, put right at launch: a last backup from tomorrow is one from now, and nothing is put
 * off for longer than a reminder can be. Otherwise a wrong date silences the reminder until that date comes.
 */
export function checkClock(now = Date.now()) {
  const last = lastBackup()
  if (last && last.at > now) saveLastBackup({ ...last, at: now })
  const until = Object.entries(readJson<Record<string, number>>("tally:snoozed", {}))
  if (until.some(([, at]) => at > now + LONGEST)) write("tally:snoozed", JSON.stringify(Object.fromEntries(until.map(([name, at]) => [name, Math.min(at, now + LONGEST)]))))
}
/** The longest a reminder is put off. */
const LONGEST = 7 * 86_400_000

/** The line being typed and the past day it's for, so a reload doesn't lose it: taking an update reloads every window. */
type HalfTyped = { text: string; day: string | null }
export function halfTyped(): HalfTyped | null {
  try {
    return JSON.parse(sessionStorage.getItem("tally:line") ?? "null") as HalfTyped | null
  } catch {
    return null
  }
}
export function keepHalfTyped(line: HalfTyped) {
  try {
    if (line.text) sessionStorage.setItem("tally:line", JSON.stringify(line))
    else sessionStorage.removeItem("tally:line")
  } catch {
    // Then it's lost, as any page's fields are.
  }
}

/**
 * Whether Tally is open inside another app, a chat's own browser. What's typed stays there, and such a browser has no way to
 * the Home Screen. On an iPhone the installed app doesn't call itself Safari either, so that's asked first.
 */
export const isInsideAnotherApp = (agent = navigator.userAgent) => /FBAN|FBAV|FB_IAB|Instagram|; wv\)/.test(agent) || (isIPhone() && !isInstalled() && !/Safari\//.test(agent))

/** Whether this is the Home Screen app. A browser tab on an iPhone keeps a separate notebook that Safari may clear. */
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
export const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
