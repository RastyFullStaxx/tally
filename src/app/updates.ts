// Updates and installing. A new build downloads in the background and waits; nothing reloads until Update is tapped, so
// nothing is lost mid-line. Entries live in the phone's storage, so updating never touches them.
import { useSyncExternalStore } from "react"
import { registerSW } from "virtual:pwa-register"

import { isInstalled, isIPhone } from "@/store/device"

const HOUR = 60 * 60 * 1000

type State = { ready: boolean; checking: boolean; prompt: InstallPrompt | null; installed: boolean }
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

let state: State = { ready: false, checking: false, prompt: null, installed: false }
let registration: ServiceWorkerRegistration | undefined
let apply: ((reload?: boolean) => Promise<void>) | undefined
const listeners = new Set<() => void>()

function set(next: Partial<State>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const useUpdates = () => useSyncExternalStore(subscribe, () => state)

/** Starts watching for updates. Called once, at launch. */
export function watchUpdates() {
  set({ installed: isInstalled() })
  apply = registerSW({
    onNeedRefresh: () => set({ ready: true }),
    onRegisteredSW(_url, r) {
      registration = r
      if (!r) return
      const look = () => navigator.onLine && void r.update().catch(() => {})
      setInterval(look, HOUR)
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && look())
    },
  })
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault()
    set({ prompt: event as InstallPrompt })
  })
  window.addEventListener("appinstalled", () => set({ prompt: null, installed: true }))
}

/** Switches to a waiting update, or looks for one. Says what happened. */
export async function checkForUpdate(): Promise<string> {
  if (state.ready) {
    await apply?.(true)
    return "Updating."
  }
  if (!registration) return "Updates work once Tally is installed."
  if (!navigator.onLine) return "You're offline. Try again when you're connected."
  set({ checking: true })
  try {
    await registration.update()
    return registration.installing || registration.waiting ? "Downloading the update. It'll be ready in a moment." : "You have the latest version."
  } catch {
    return "Couldn't check. Try again later."
  } finally {
    set({ checking: false })
  }
}

/** After something failed to open: an update that's waiting may be the repair, and a reload alone never takes it. */
export async function tryAgain() {
  if (registration?.waiting || state.ready) return void (await apply?.(true))
  location.reload()
}

/** How this device installs Tally: a real prompt on Android and desktop, steps to follow on iPhone, or neither. */
export const installWay = ({ prompt, installed }: State): "prompt" | "steps" | null => (installed ? null : prompt ? "prompt" : isIPhone() ? "steps" : null)

export async function install(): Promise<boolean> {
  const { prompt } = state
  if (!prompt) return false
  await prompt.prompt()
  const { outcome } = await prompt.userChoice
  set({ prompt: null })
  return outcome === "accepted"
}
