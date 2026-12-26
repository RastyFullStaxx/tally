import { useSyncExternalStore } from "react"

// The tallest the page has been: what it is without a keyboard over it.
let tallest = 0

const height = () => window.visualViewport?.height ?? window.innerHeight

/** Up to iOS 27.2 the keyboard lies over the page. `--covered` is how much of it, for what has to stay above. */
function cover() {
  const view = window.visualViewport
  const { clientHeight, style } = document.documentElement
  if (view) style.setProperty("--covered", `${Math.max(0, Math.round(clientHeight - view.height - view.offsetTop))}px`)
}

function watch(change: () => void) {
  // Turning the phone changes the full height too.
  const turned = () => {
    tallest = 0
    change()
  }
  window.visualViewport?.addEventListener("resize", change)
  for (const type of ["resize", "scroll"]) window.visualViewport?.addEventListener(type, cover)
  window.addEventListener("orientationchange", turned)
  return () => {
    window.visualViewport?.removeEventListener("resize", change)
    for (const type of ["resize", "scroll"]) window.visualViewport?.removeEventListener(type, cover)
    window.removeEventListener("orientationchange", turned)
  }
}

/** Whether an on-screen keyboard is up, going by how much of the page it took. Always false with a real one. */
export const useKeyboard = () =>
  useSyncExternalStore(watch, () => {
    tallest = Math.max(tallest, height())
    return tallest - height() > 140
  })
