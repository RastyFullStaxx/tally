// What's on screen: the tab, the day, the open sheet and the notice. A tiny store, so any button can open any sheet
// without passing callbacks through every component in between.
import { useSyncExternalStore } from "react"

import type { GoalDraft } from "@/lib/advice/card"
import type { BudgetRow, Entry } from "@/lib/model"
import type { Draft } from "@/lib/line/reading"
import type { Restore } from "@/lib/backup"
import { longDate } from "@/lib/dates"
import { halfTyped } from "@/store/device"

export type Tab = "today" | "budget" | "insights"

export type Sheet =
  | { kind: "entry"; entry: Entry; back?: Sheet & Place } // `back` is the list it was opened from
  | { kind: "category"; draft: Draft; date: string }
  | { kind: "calendar"; month?: string }
  | { kind: "budget"; month: string; amount?: number; limits?: BudgetRow["limits"] }
  | { kind: "bills"; add?: boolean; bill?: string } // `bill` is the id of the one to open
  | { kind: "goals"; id?: string; add?: boolean; goal?: GoalDraft }
  | { kind: "person"; who: string }
  | { kind: "search"; text?: string; category?: string; again?: boolean; limitIn?: string } // `again` is back to what was found before, `limitIn` the month of a limit to change
  | { kind: "settings" }
  | { kind: "watch" }
  | { kind: "help"; first?: boolean }
  | { kind: "install" }
  | { kind: "categories"; add?: boolean }
  | { kind: "restore"; file: Restore; from: string }

/** How far down a sheet was, to be there again on the way back. */
type Place = { at?: number }

export type Notice = { text: string; action?: { label: string; run: () => void; undo?: true } }

type Ui = {
  tab: Tab
  day: string | null // a past day being looked at, null for today
  sheet: (Sheet & Place & { key: number }) | null // kept while it slides away
  open: boolean
  notice: Notice | null
  line: { text: string; key: number } | null // text put into the entry field from elsewhere
  ask: { id: string; key: number } | null // a question to open on Insights
  heard: { text: string; key: number } | null // said by a screen reader, shown nowhere
}

let state: Ui = { tab: "today", day: halfTyped()?.day ?? null, sheet: null, open: false, notice: null, line: null, ask: null, heard: null }
const listeners = new Set<() => void>()
let keys = 0
let opener: Element | null = null
let beside: Element | null = null // the row after it, or before, for when it was deleted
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
  if (state.tab !== tab && document.activeElement?.closest("main")) toTitle() // the button that was tapped goes with its screen
  // From another screen Today means today, unless a line is half typed: that one stays on the day it's for.
  if (state.tab !== tab) return set({ tab, ...(tab === "today" && !halfTyped()?.text ? { day: null } : {}) })
  if (tab !== "today") return
  if (state.day && !halfTyped()?.text) set({ day: null })
  else startLine()
}
/** Opens the page of a past day, or of today with null. */
export function showDay(day: string | null) {
  if (state.tab !== "today") window.scrollTo(0, 0)
  set({ tab: "today", day })
  tell(day ? longDate(day) : "Today")
}
/** Opens a sheet. A message about the screen before it goes away, so it can't cover the sheet. An Undo stays in reach. */
export function openSheet(sheet: Sheet & Place) {
  if (!state.open) {
    opener = document.activeElement
    const row = opener?.closest("li")
    beside = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector("button") ?? null
    // A browser won't hide the page behind the sheet from screen readers while something on it has the focus.
    if (opener instanceof HTMLElement) opener.blur()
  }
  set({ sheet: { ...sheet, key: ++keys }, open: true, notice: state.notice?.action?.undo ? state.notice : null })
}
/** What had the focus before the first sheet opened, to give it back after the last one. Null when it's gone. */
export const sheetOpener = () => [opener, beside].find((e): e is HTMLElement => e instanceof HTMLElement && e !== document.body && e.isConnected) ?? null
/** The title of the screen: where a screen reader goes on from when what it was on is gone. */
export const screenTitle = () => document.querySelector<HTMLElement>("main:not([hidden]) h1")
export const toTitle = () => requestAnimationFrame(() => screenTitle()?.focus({ preventScroll: true }))
export const closeSheet = () => set({ open: false })
let unsaved: (() => void) | null = null
/** What the open sheet has to say when it's left without saving. */
export function whenLeft(run: typeof unsaved) {
  unsaved = run
  return () => void (unsaved = null)
}
/** Closes a sheet nobody saved: with the X, by a swipe, or by a tap beside it. */
export function leaveSheet() {
  const after = unsaved
  closeSheet()
  after?.()
}
/** Whether leaving now is safe, because the sheet will offer to save what was changed. */
export const offersToSave = () => !!unsaved
/** Once it has slid away, what was in it can go. */
export const forgetSheet = () => !state.open && set({ sheet: null })

/** Empties the entry field and leaves the page where it is. */
export const clearLine = () => set({ line: { text: "", key: ++keys } })

/** Puts a line in the entry field on Today, ready to check and save. */
export function writeLine(text: string) {
  set({ tab: "today", day: null, open: false, line: { text, key: ++keys } })
  window.scrollTo(0, 0)
}

/** Opens the answer to a question on Insights. */
export const askTally = (id: string) => set({ tab: "insights", open: false, ask: { id, key: ++keys } })

/** A short message above the tab bar. One at a time: the newest replaces the one showing. */
export function say(text: string, action?: Notice["action"], ms = action ? 6000 : 3500) {
  clearTimeout(timer)
  const notice = { text, action }
  set({ notice })
  timer = setTimeout(() => state.notice === notice && set({ notice: null }), ms)
}
export const hush = () => set({ notice: null })
/** The button that takes back what a message says was done. */
export const undo = (back: () => void): Notice["action"] => ({ label: "Undo", undo: true, run: () => (back(), hush()) })
/** Said by a screen reader and shown nowhere, for what the eye sees for itself: a saved line, another day. */
export const tell = (text: string) => set({ heard: { text, key: ++keys } })
