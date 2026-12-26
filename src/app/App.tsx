import { Component, Suspense, useEffect, useState, type ReactNode } from "react"

import { Banners } from "@/app/Banners"
import { later, loadScreens, loadSheets, preloadWhenIdle } from "@/app/chunks"
import { tryAgain } from "@/app/updates"
import { useKeyboard } from "@/app/useKeyboard"
import { useToday } from "@/app/useToday"
import { Heard, NoticeBar } from "@/components/NoticeBar"
import { TabBar } from "@/components/TabBar"
import { Button } from "@/components/ui/Button"
import { cx } from "@/lib/cx"
import { Today } from "@/screens/Today"
import { catMoves, helpSeen, markHelpSeen } from "@/store/device"
import { useNotebook } from "@/store/notebook"
import { closeSheet, forgetSheet, openSheet, say, useUi } from "@/store/ui"

const Budget = later(loadScreens, (m) => m.Budget)
const Insights = later(loadScreens, (m) => m.Insights)
const SheetHost = later(loadSheets, (m) => m.SheetHost)

/** The shapes of a screen while its code arrives, so nothing jumps when it does. */
const Skeleton = () => (
  <div role="status" aria-label="Loading" className="flex flex-col gap-3 px-4 pt-20">
    {["h-52", "h-32", "h-40"].map((h) => (
      <div key={h} className={cx("animate-breathe rounded-card bg-card", h)} />
    ))}
  </div>
)

/**
 * A part that couldn't load or broke takes only itself down. Entries are saved before anything else happens. With `onFail`
 * the part has no place on the page to say so, and whoever put it there does.
 */
class Boundary extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onFail?.()
  }
  render() {
    if (!this.state.failed) return this.props.children
    return this.props.onFail ? null : (
      <div role="alert" className="mx-4 mt-20 rounded-card bg-card p-4">
        <p className="text-body font-semibold">This part didn't open</p>
        <p className="mt-0.5 text-row text-muted">Your entries are safe.</p>
        {/* Browsers remember a failed module for the life of the page, so only a reload retries it. */}
        <Button size="small" className="mt-3" onClick={() => void tryAgain()}>
          Try again
        </Button>
      </div>
    )
  }
}

/** Puts a sheet that failed away, so messages show on the page again and the next tap gets a fresh start. */
function sheetFailed() {
  closeSheet()
  forgetSheet()
  say("This part didn't open. Your entries are safe.", { label: "Try again", run: () => void tryAgain() }, 10_000)
}

export function App() {
  const today = useToday()
  const notebook = useNotebook()
  const { data } = notebook
  const tab = useUi((ui) => ui.tab)
  const sheet = useUi((ui) => ui.sheet)
  const [typing, setTyping] = useState(false)
  const keyboard = useKeyboard()
  const [moves, setMoves] = useState(catMoves)

  useEffect(preloadWhenIdle, [])
  useEffect(() => {
    const read = () => setMoves(catMoves())
    window.addEventListener("tally:cat", read)
    return () => window.removeEventListener("tally:cat", read)
  }, [])
  // A phone's first launch shows how it works, once, after making sure there isn't a notebook to bring back.
  useEffect(() => {
    if (!notebook.ready || helpSeen()) return
    markHelpSeen()
    if (!data.entries.length && !notebook.aside) openSheet({ kind: "help", first: true })
  }, [notebook.ready, notebook.aside, data.entries.length])

  return (
    <div
      className="mx-auto max-w-md pt-[env(safe-area-inset-top)]"
      onFocusCapture={(e) => setTyping(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)}
      onBlurCapture={() => setTyping(false)}
    >
      <Banners notebook={notebook} />
      {/* Today stays mounted, so a half-typed line survives a look at another tab. */}
      <main hidden={tab !== "today"}>
        <Today data={data} today={today} typing={typing} catMoves={moves} />
      </main>
      {tab !== "today" && (
        <main key={tab} className="animate-fade">
          <Boundary>
            <Suspense fallback={<Skeleton />}>{tab === "budget" ? <Budget data={data} today={today} /> : <Insights data={data} today={today} />}</Suspense>
          </Boundary>
        </main>
      )}
      <TabBar hidden={typing && keyboard} />
      <NoticeBar low={typing && keyboard} />
      <Heard />
      {sheet && (
        <Boundary onFail={sheetFailed}>
          <Suspense fallback={null}>
            <SheetHost data={data} today={today} />
          </Suspense>
        </Boundary>
      )}
    </div>
  )
}
