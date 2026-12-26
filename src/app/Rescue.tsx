import { Component, type ReactNode } from "react"

import { tryAgain } from "@/app/updates"

/** The stored notebook as it is, handed to the share sheet or downloaded. Restore reads it like a backup. */
async function saveCopy() {
  const file = new File([localStorage.getItem("tally:v1") ?? ""], "tally-copy.json", { type: "application/json" })
  if (navigator.canShare?.({ files: [file] })) {
    const shared = await navigator.share({ files: [file] }).then(
      () => true,
      (error: Error) => error.name === "AbortError"
    )
    if (shared) return
  }
  const link = document.createElement("a")
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
}

/**
 * The last way in, when the app itself can't be drawn. It uses nothing of the notebook's own code, which may be what broke:
 * somebody with a blank screen might delete the icon, and the notebook with it.
 */
export class Rescue extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert" className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-3 px-6">
        <h1 className="text-title font-semibold">Tally didn't open</h1>
        <p className="text-row text-muted">Your notebook is still on this phone. Don't delete the icon: that would delete it.</p>
        <button type="button" onClick={() => void tryAgain()} className="mt-2 min-h-12 rounded-control bg-gold-fill px-5 font-semibold text-on-gold">
          Try again
        </button>
        <button type="button" onClick={() => void saveCopy()} className="min-h-12 rounded-control bg-press px-5 font-medium">
          Save a copy
        </button>
      </main>
    )
  }
}
