import { ChartFillIcon, ChartIcon, NotebookFillIcon, NotebookIcon, PencilIcon, SearchIcon, WalletFillIcon, WalletIcon } from "@/components/icons"
import { cx } from "@/lib/cx"
import { loadScreens, loadSheets } from "@/app/chunks"
import { goTo, openSheet, useUi, type Tab } from "@/store/ui"

const TABS: { id: Tab; label: string; icon: typeof NotebookIcon; on: typeof NotebookIcon }[] = [
  { id: "today", label: "Today", icon: NotebookIcon, on: NotebookFillIcon },
  { id: "budget", label: "Budget", icon: WalletIcon, on: WalletFillIcon },
  { id: "insights", label: "Insights", icon: ChartIcon, on: ChartFillIcon },
]
/** With today's page open, its tab is where the thumb starts a line, so it says that instead. */
const WRITE = { label: "Write", on: PencilIcon }

/** Three places, and search beside them: search is for finding one thing and coming back, not a place to stay. */
export function TabBar({ hidden }: { hidden: boolean }) {
  const tab = useUi((ui) => ui.tab)
  const writing = useUi((ui) => ui.tab === "today" && !ui.day)
  return (
    <div
      className={cx(
        // The page fades out under the bar, so a line of text never runs into it.
        "pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-linear-to-t from-bg from-40% to-transparent px-4 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-[translate,opacity] duration-200",
        hidden && "translate-y-24 opacity-0"
      )}
    >
      <div className={cx("mx-auto flex max-w-md items-center gap-2", !hidden && "*:pointer-events-auto")}>
        <nav aria-label="Screens" className="relative grid h-[60px] flex-1 grid-cols-3 rounded-full bg-raised p-1 shadow-float">
          {/* Where you are. It glides, so the eye goes along with the change. */}
          <span
            aria-hidden
            className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-press transition-[translate] duration-200"
            style={{ translate: `${TABS.findIndex((t) => t.id === tab) * 100}%` }}
          />
          {TABS.map((t) => {
            const current = tab === t.id
            const { label, on: Filled } = current && writing ? WRITE : t
            return (
              <button
                key={t.id}
                type="button"
                aria-current={current ? "page" : undefined}
                aria-label={current && writing ? "Write a line" : undefined}
                onClick={() => goTo(t.id)}
                // A touch lands before the click: a head start if the idle load hasn't happened yet.
                onPointerDown={t.id === "today" ? undefined : () => void loadScreens().catch(() => {})}
                className={cx("relative flex flex-col items-center justify-center gap-0.5 rounded-full text-tab font-medium transition-colors", current ? "text-gold" : "text-muted active:text-ink")}
              >
                {current ? <Filled className="size-[22px]" /> : <t.icon className="size-[22px]" />}
                {label}
              </button>
            )
          })}
        </nav>
        <button
          type="button"
          aria-label="Search"
          title="Search every entry"
          onPointerDown={() => void loadSheets().catch(() => {})}
          onClick={() => openSheet({ kind: "search" })}
          className="flex size-[60px] shrink-0 pressable items-center justify-center rounded-full bg-raised text-ink shadow-float"
        >
          <SearchIcon className="size-[24px]" />
        </button>
      </div>
    </div>
  )
}
