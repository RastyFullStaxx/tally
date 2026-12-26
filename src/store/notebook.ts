// The notebook in memory, and keeping it safe. One store for the whole app: `useNotebook` reads it, `change` changes it.
// The screen updates at once. Just after it paints the change is written to localStorage (the fast copy) and to IndexedDB
// (the second copy, with daily snapshots). Neither copy is written over before what it holds has been taken in, so a
// change made in another tab, or kept only in the second copy, is never lost.
import { useSyncExternalStore } from "react"

import { categoriesOf } from "@/lib/categories"
import { localDate } from "@/lib/dates"
import { settle } from "@/lib/ledger"
import { changed, merge, readData } from "@/lib/merge"
import { EMPTY, isEmpty, type Data, type SavingGoal } from "@/lib/model"
import { readMirror, writeMirror } from "@/store/mirror"

const KEY = "tally:v1"
const ASIDE = "tally:corrupt:"
// Safari allows 5 MB per site and counts two bytes a character as soon as one of them (₱, an emoji) isn't Latin-1.
const CAPACITY = 5 * 1024 * 1024

export type Notebook = {
  data: Data
  saved: boolean // false when neither copy could be written
  full: boolean // the first copy couldn't be written: the latest is only in the second one
  fill: number // how full localStorage is, 0 to 1
  aside: string | null // copies that were here but couldn't be read, kept to hand over as a file
  recovered: number | null // entries this phone had lost, brought back from the second copy or from memory
  skipped: number // entries at launch that this version can't read. They're kept, and left out of every figure
  ready: boolean // the second copy has been asked for, and has answered or been given up on
}

let state: Notebook = { data: EMPTY, saved: true, full: false, fill: 0, aside: null, recovered: null, skipped: 0, ready: false }
const listeners = new Set<() => void>()
let written: string | null = null // what localStorage held when this tab last read or wrote it
let before: { day: string; data: Data } | null = null // the notebook before this day's first change, for the day's snapshot
let timer: ReturnType<typeof setTimeout> | null = null

function set(next: Partial<Notebook>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

const bytes = (text: string) => text.length * (/[^\u0000-\u00ff]/.test(text) ? 2 : 1) // eslint-disable-line no-control-regex

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

const parse = (raw: string) => {
  try {
    return readData(JSON.parse(raw))
  } catch {
    return null
  }
}

const asideKeys = () => Object.keys(localStorage).filter((key) => key.startsWith(ASIDE))

/** Keeps a copy that can't be read out of the way of the next save. The first copy is moved, so another launch finds it once. */
function setAside(raw: string) {
  const first = readRaw() === raw
  // With no room for the longer name, it goes back where it was.
  for (const key of [`${ASIDE}${Date.now()}`, ...(first ? [KEY] : [])]) {
    try {
      if (first) localStorage.removeItem(KEY)
      localStorage.setItem(key, raw)
      break
    } catch {
      // Full.
    }
  }
  if (state.ready) set({ aside: readAside() })
}

function readAside(): string | null {
  try {
    return [...new Set(asideKeys().map((key) => localStorage.getItem(key)))].join("\n") || null
  } catch {
    return null
  }
}

/** Forgets the unreadable copies, once they've been handed over. */
export function dropAside() {
  for (const key of asideKeys()) localStorage.removeItem(key)
  set({ aside: null })
  // They may have taken the room the first copy needs.
  if (!isEmpty(state.data)) queue()
}

/** Reads the saved notebook. Called once, before the first render, so the app opens on your entries, not on a loader. */
export function openNotebook() {
  const raw = readRaw()
  const read = raw ? parse(raw) : null
  if (raw && !read) setAside(raw)
  written = readRaw()
  const data = read ? settle(read.data, Date.now()) : EMPTY
  state = { ...state, data, fill: raw ? bytes(raw) / CAPACITY : 0, aside: readAside() ?? (read ? null : raw), skipped: read?.skipped ?? 0 }
  void checkMirror()
  window.addEventListener("storage", (event) => {
    if (event.key === KEY && event.newValue) takeIn(event.newValue)
  })
  // Phones close apps without asking: write whatever is waiting as soon as the app leaves the screen.
  window.addEventListener("pagehide", flush)
  document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? flush() : writeBack()))
}

/**
 * Clearing the browser's data takes both copies and leaves the notebook that's open, until the app is closed. Nobody can
 * clear them on a phone without leaving Tally, so this looks when it comes back.
 */
function writeBack() {
  if (written === null || readRaw() !== null || isEmpty(state.data)) return
  set({ recovered: state.data.entries.length || state.recovered })
  queue()
}

/**
 * Reads the second copy at every launch. It can hold what the first one lost, or never got when storage was full. Nearly
 * always the two are the same text, and there's nothing to do.
 */
async function checkMirror() {
  let same = false
  try {
    const there = await readMirror()
    same = (JSON.stringify(there) ?? null) === written
    if (!same) meet(there)
  } catch {
    // It didn't answer. The next save asks again before it replaces anything there.
  }
  set({ ready: true })
  // Entries set aside just now are saved that way, so they're mentioned once.
  // What the first copy had no room for goes to the second one now.
  if ((!same || state.full || state.skipped) && !isEmpty(state.data)) queue()
}

/** Puts what the second copy holds together with the notebook here, and gives the result. */
function meet(there: unknown): Data {
  const theirs = readData(there)
  if (!theirs) {
    if (there !== undefined) setAside(JSON.stringify(there))
    return state.data
  }
  if (before) before = { ...before, data: merge(before.data, theirs.data) }
  const had = new Set(state.data.entries.map((e) => e.id))
  const data = settle(merge(state.data, theirs.data), Date.now())
  if (changed(state.data, data)) {
    const back = data.entries.filter((e) => !had.has(e.id)).length
    set({ data, recovered: back || state.recovered, skipped: Math.max(state.skipped, theirs.skipped) })
    queue()
  }
  return state.data
}

/** Another tab saved: put its changes and ours together. */
function takeIn(raw: string) {
  const theirs = parse(raw)
  written = raw
  if (!theirs) {
    setAside(raw)
    return queue()
  }
  const data = settle(merge(state.data, theirs.data), Date.now())
  set({ data })
  // The other tab didn't have everything this one does. Compared in its own order, or the two would answer each other forever.
  if (changed(theirs.data, merge(theirs.data, data))) queue()
}

function save() {
  timer = null
  const raw = readRaw()
  if (raw !== null && raw !== written) takeIn(raw)
  const { data } = state
  const json = JSON.stringify(data)
  let first = false
  try {
    localStorage.setItem(KEY, json)
    written = json
    first = true
  } catch {
    // Full or blocked: the second copy is all there is now.
  }
  set({ fill: bytes(json + (state.aside ?? "")) / CAPACITY, full: !first, saved: first || state.saved })
  if (!state.ready) return // checkMirror saves again, once it knows what's there
  void writeMirror(before, meet).then((second) => {
    const ok = first || second
    if (ok !== state.saved) set({ saved: ok })
  })
}

// A timer, not an animation frame: frames stop when the app is in the background.
const queue = () => (timer ??= setTimeout(save))

function flush() {
  if (timer === null) return
  clearTimeout(timer)
  save()
}

/** Changes the notebook. The function gets the latest version, so two changes in a row never undo each other. */
export function change(next: (data: Data) => Data) {
  const data = settle(next(state.data), Date.now())
  if (data === state.data) return
  const day = localDate()
  if (before?.day !== day) before = { day, data: state.data }
  set({ data })
  queue()
}

export const currentData = () => state.data
export const dismissRecovered = () => set({ recovered: null })
export const dismissSkipped = () => set({ skipped: 0 })

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useNotebook = () => useSyncExternalStore(subscribe, () => state)
/** The categories in use, under the names you gave them. */
const NO_GOALS: SavingGoal[] = []
/** What you're saving for, for the lists that name it. */
export const useGoals = () => useSyncExternalStore(subscribe, () => state.data.goals ?? NO_GOALS)
export const useCategories = () => useSyncExternalStore(subscribe, () => categoriesOf(state.data.categories))
