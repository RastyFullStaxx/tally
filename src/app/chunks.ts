import { createElement, lazy, useState, type ComponentType } from "react"

import { preloadable, type Preloadable } from "@/lib/preload"

/** Budget and Insights, with everything they work out. Today opens without them. */
export const loadScreens = preloadable(() => import("@/screens/later"))
/** Every sheet, and the drawer they sit in. */
export const loadSheets = preloadable(() => import("@/sheets/SheetHost"))

/**
 * A part whose code comes later. When it's here already the part shows at once: React holds a lazy one back for 300 ms the
 * first time, even then. Decided once, so a part that waited isn't built again when its code arrives.
 */
export function later<M, P extends object>(load: Preloadable<M>, pick: (code: M) => ComponentType<P>) {
  const Waiting = lazy(() => load().then((code) => ({ default: pick(code) })))
  return function Later(props: P) {
    const [Part] = useState<ComponentType<P>>(() => (load.here ? pick(load.here) : Waiting))
    return createElement(Part, props)
  }
}

/** Fetches both once the phone is idle, so the first tap doesn't wait. The service worker keeps them for offline. */
export function preloadWhenIdle() {
  const start = () => {
    for (const load of [loadSheets, loadScreens]) void load().catch(() => {}) // tried again when it's needed
  }
  // Safari has no requestIdleCallback.
  if ("requestIdleCallback" in window) {
    const id = window.requestIdleCallback(start, { timeout: 2500 })
    return () => window.cancelIdleCallback(id)
  }
  const id = setTimeout(start, 1200)
  return () => clearTimeout(id)
}
