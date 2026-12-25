import { useSyncExternalStore } from "react"

// The tallest the page has been: what it is without a keyboard over it.
let tallest = 0

const height = () => window.visualViewport?.height ?? window.innerHeight

function watch(change: () => void) {
  // Turning the phone changes the full height too.
  const turned = () => {
    tallest = 0
    change()
  }
  window.visualViewport?.addEventListener("resize", change)
  window.addEventListener("orientationchange", turned)
  return () => {
    window.visualViewport?.removeEventListener("resize", change)
    window.removeEventListener("orientationchange", turned)
  }
}

/** Whether an on-screen keyboard is up, going by how much of the page it took. Always false with a real one. */
export const useKeyboard = () =>
  useSyncExternalStore(watch, () => {
    tallest = Math.max(tallest, height())
    return tallest - height() > 140
  })
