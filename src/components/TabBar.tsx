import { ChartFillIcon, ChartIcon, NotebookFillIcon, NotebookIcon, SearchIcon, WalletFillIcon, WalletIcon } from "@/components/icons"
import { cx } from "@/lib/cx"
import { loadScreens, loadSheets } from "@/app/chunks"
import { goTo, openSheet, useUi, type Tab } from "@/store/ui"

const TABS: { id: Tab; label: string; icon: typeof NotebookIcon; on: typeof NotebookIcon }[] = [
  { id: "today", label: "Today", icon: NotebookIcon, on: NotebookFillIcon },
  { id: "budget", label: "Budget", icon: WalletIcon, on: WalletFillIcon },
  { id: "insights", label: "Insights", icon: ChartIcon, on: ChartFillIcon },
]

const FLOAT = "bg-raised/92 shadow-float backdrop-blur-xl supports-backdrop-filter:bg-raised/80"

/** Three places, and search beside them: search is for finding one thing and coming back, not a place to stay. */
export function TabBar({ hidden }: { hidden: boolean }) {
  const tab = useUi((ui) => ui.tab)
  return (
    <div
      className={cx(
        "fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-[translate,opacity] duration-200",
        hidden && "pointer-events-none translate-y-24 opacity-0"
      )}
    >
      <div className="mx-auto flex max-w-md items-center gap-2">
        <nav aria-label="Screens" className={cx("grid h-[60px] flex-1 grid-cols-3 rounded-full p-1", FLOAT)}>
          {TABS.map(({ id, label, icon: Icon, on: Filled }) => {
            const current = tab === id
            return (
              <button
                key={id}
                type="button"
                aria-current={current ? "page" : undefined}
                onClick={() => goTo(id)}
                // A touch lands before the click: a head start if the idle load hasn't happened yet.
                onPointerDown={id === "today" ? undefined : () => void loadScreens().catch(() => {})}
                className={cx("flex flex-col items-center justify-center gap-0.5 rounded-full text-tab font-medium transition-colors", current ? "bg-press text-gold" : "text-muted active:bg-press")}
              >
                {current ? <Filled className="size-[22px]" /> : <Icon className="size-[22px]" />}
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
          className={cx("flex size-[60px] shrink-0 pressable items-center justify-center rounded-full text-ink", FLOAT)}
        >
          <SearchIcon className="size-[24px]" />
        </button>
      </div>
    </div>
  )
}
