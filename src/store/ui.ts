// What's on screen: the tab, the day, the open sheet and the notice. A tiny store, so any button can open any sheet
// without passing callbacks through every component in between.
import { useSyncExternalStore } from "react"

import type { BudgetRow, Entry } from "@/lib/model"
import type { Draft } from "@/lib/parse"
import type { Restore } from "@/lib/backup"

export type Tab = "today" | "budget" | "insights"

export type Sheet =
  | { kind: "entry"; entry: Entry }
  | { kind: "category"; draft: Draft; date: string }
  | { kind: "calendar"; month?: string }
  | { kind: "budget"; month: string; amount?: number; limits?: BudgetRow["limits"] }
  | { kind: "bills"; add?: boolean }
  | { kind: "goal" }
  | { kind: "person"; who: string }
  | { kind: "search"; text?: string; category?: string }
  | { kind: "settings" }
  | { kind: "help"; first?: boolean }
  | { kind: "install" }
  | { kind: "categories"; add?: boolean }
  | { kind: "restore"; file: Restore; from: string }

export type Notice = { text: string; action?: { label: string; run: () => void } }

type Ui = {
  tab: Tab
  day: string | null // a past day being looked at, null for today
  sheet: (Sheet & { key: number }) | null // kept while it slides away
  open: boolean
  notice: Notice | null
  line: { text: string; key: number } | null // text put into the entry field from elsewhere
}

let state: Ui = { tab: "today", day: null, sheet: null, open: false, notice: null, line: null }
const listeners = new Set<() => void>()
let keys = 0
let timer: ReturnType<typeof setTimeout> | undefined

function set(next: Partial<Ui>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useUi = <T>(pick: (ui: Ui) => T): T => useSyncExternalStore(subscribe, () => pick(state))

/** Puts the cursor in the entry line. Call it inside the tap itself, or iPhone keeps the keyboard down. */
export const startLine = () => document.getElementById("entry-line")?.focus()
/** Opens a tab. Tapping the one you're on goes back to its top: on Today that's back to today, and from there to the line. */
export const goTo = (tab: Tab) => {
  window.scrollTo(0, 0)
  if (tab !== "today" || state.tab !== "today") return set({ tab })
  if (state.day) set({ day: null })
  else startLine()
}
/** Opens the page of a past day, or of today with null. */
export function showDay(day: string | null) {
  if (state.tab !== "today") window.scrollTo(0, 0)
  set({ tab: "today", day })
}
/** Opens a sheet. A message about the screen before it goes away, so it can't cover the sheet. An Undo stays in reach. */
export const openSheet = (sheet: Sheet) => set({ sheet: { ...sheet, key: ++keys }, open: true, notice: state.notice?.action?.label === "Undo" ? state.notice : null })
export const closeSheet = () => set({ open: false })
/** Once it has slid away, what was in it can go. */
export const forgetSheet = () => !state.open && set({ sheet: null })

/** Puts a line in the entry field on Today, ready to check and save. */
export function writeLine(text: string) {
  set({ tab: "today", day: null, open: false, line: { text, key: ++keys } })
  window.scrollTo(0, 0)
}

/** A short message above the tab bar. One at a time: the newest replaces the one showing. */
export function say(text: string, action?: Notice["action"], ms = action ? 6000 : 3500) {
  clearTimeout(timer)
  const notice = { text, action }
  set({ notice })
  timer = setTimeout(() => state.notice === notice && set({ notice: null }), ms)
}
export const hush = () => set({ notice: null })
