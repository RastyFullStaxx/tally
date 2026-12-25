import { preloadable } from "@/lib/preload"

/** Budget and Insights, with everything they work out. Today opens without them. */
export const loadScreens = preloadable(() => import("@/screens/later"))
/** Every sheet, and the drawer they sit in. */
export const loadSheets = preloadable(() => import("@/sheets/SheetHost"))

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
