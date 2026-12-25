// The notebook in memory, and keeping it safe. One store for the whole app: `useNotebook` reads it, `change` changes it.
// The screen updates at once. Just after it paints the change is written to localStorage (the fast copy) and to IndexedDB
// (the second copy, with daily snapshots). A change made in another tab is merged in, never overwritten.
import { useSyncExternalStore } from "react"

import { categoriesOf } from "@/lib/categories"
import { localDate } from "@/lib/dates"
import { settle } from "@/lib/ledger"
import { merge, readData } from "@/lib/merge"
import { EMPTY, isEmpty, type Data } from "@/lib/model"
import { readMirror, writeMirror } from "@/store/mirror"

const KEY = "tally:v1"
// Safari allows 5 MB per site and counts two bytes a character as soon as one of them (₱, an emoji) isn't Latin-1.
const CAPACITY = 5 * 1024 * 1024

export type Notebook = {
  data: Data
  saved: boolean // false when neither copy could be written
  fill: number // how full localStorage is, 0 to 1
  problem: "unreadable" | null // saved data was there but couldn't be read; a copy was set aside
  recovered: number | null // entries brought back from the second copy at launch
  ready: boolean // the second copy has been checked
}

let state: Notebook = { data: EMPTY, saved: true, fill: 0, problem: null, recovered: null, ready: false }
const listeners = new Set<() => void>()
let written: string | null = null // what localStorage held when this tab last read or wrote it
let kept: Data | null = null // the version before today's first change, for the day's snapshot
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

const parse = (raw: string): Data | null => {
  try {
    return readData(JSON.parse(raw))?.data ?? null
  } catch {
    return null
  }
}

/** Reads the saved notebook. Called once, before the first render, so the app opens on your entries, not on a loader. */
export function openNotebook() {
  const raw = readRaw()
  const data = raw ? parse(raw) : EMPTY
  if (raw && !data) {
    // Unreadable data is set aside, never overwritten.
    try {
      localStorage.setItem(`tally:corrupt:${Date.now()}`, raw)
    } catch {
      // Full or blocked. The second copy may still have it.
    }
  }
  written = raw
  kept = data
  state = { ...state, data: data ? settle(data, Date.now()) : EMPTY, fill: raw ? bytes(raw) / CAPACITY : 0, problem: raw && !data ? "unreadable" : null }
  void checkMirror()
  window.addEventListener("storage", (event) => {
    if (event.key === KEY && event.newValue) takeIn(event.newValue)
  })
  // Phones close apps without asking: write whatever is waiting as soon as the app leaves the screen.
  window.addEventListener("pagehide", flush)
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush())
}

/** An empty first copy with a full second one means the first was lost: bring it back. */
async function checkMirror() {
  const mirror = await readMirror()
  if (mirror && isEmpty(state.data) && !isEmpty(mirror)) {
    const data = merge(state.data, mirror)
    set({ data, recovered: data.entries.length, problem: null, ready: true })
    save()
  } else {
    set({ ready: true })
    if (!mirror && !isEmpty(state.data)) void writeMirror(state.data, localDate(), kept)
  }
}

/** Another tab saved: put its changes and ours together. */
function takeIn(raw: string) {
  const theirs = parse(raw)
  written = raw
  if (theirs) set({ data: settle(merge(state.data, theirs), Date.now()) })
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
  set({ fill: bytes(json) / CAPACITY, saved: first || state.saved })
  void writeMirror(data, localDate(), kept).then((second) => {
    const ok = first || second
    if (ok !== state.saved) set({ saved: ok })
  })
}

function flush() {
  if (timer === null) return
  clearTimeout(timer)
  save()
}

/** Changes the notebook. The function gets the latest version, so two changes in a row never undo each other. */
export function change(next: (data: Data) => Data) {
  const data = settle(next(state.data), Date.now())
  if (data === state.data) return
  set({ data })
  // A timer, not an animation frame: frames stop when the app is in the background.
  timer ??= setTimeout(save)
}

export const currentData = () => state.data
export const dismissRecovered = () => set({ recovered: null })

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useNotebook = () => useSyncExternalStore(subscribe, () => state)
/** The categories in use, under the names you gave them. */
export const useCategories = () => useSyncExternalStore(subscribe, () => categoriesOf(state.data.categories))
