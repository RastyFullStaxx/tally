import type { ReactNode } from "react"

import { LeftIcon, RightIcon } from "@/components/icons"
import { SettingsButton } from "@/components/SettingsButton"
import { IconButton } from "@/components/ui/Button"
import { toTitle } from "@/store/ui"

type Props = {
  over: ReactNode // the small line above: a weekday, a year
  title: ReactNode
  previous: { label: string; go: () => void }
  next: { label: string; go: (() => void) | null }
  /** Back to now, when you're looking at another time. */
  home?: { label: string; go: () => void; ahead?: boolean } | null // `ahead` when you're past it, so it's to the left
}

/**
 * The top of every screen: where you are, a step either way, and Settings where phones keep it. The buttons never move,
 * so the same spot can be tapped again and again: the way back to now is on the small line, and they keep their size when
 * text is larger, which leaves the room to the title.
 */
export function ScreenHeader({ over, title, previous, next, home }: Props) {
  return (
    <header className="flex items-end px-4 pt-3 pb-2">
      <div className="min-w-0 flex-1">
        <p className="flex gap-2.5 text-[length:min(var(--text-small),4.8vw)] text-muted">
          <span className="truncate">{over}</span>
          {home && (
            <button
              type="button"
              onClick={() => (home.go(), toTitle())}
              aria-label={`Back to ${home.label.toLowerCase()}`}
              className="relative z-10 flex shrink-0 animate-fade items-center font-medium text-gold after:absolute after:-inset-x-2.5 after:-top-5 after:-bottom-1.5 active:opacity-70"
            >
              {home.ahead && <LeftIcon className="size-3.5" />}
              {home.label}
              {!home.ahead && <RightIcon className="size-3.5" />}
            </button>
          )}
        </p>
        <h1 tabIndex={-1} className="page-title">
          {title}
        </h1>
      </div>
      <IconButton label={previous.label} onClick={previous.go} className="-mr-1 size-[44px]">
        <LeftIcon />
      </IconButton>
      <IconButton label={next.label} disabled={!next.go} onClick={next.go ?? undefined} className="mr-1 size-[44px]">
        <RightIcon />
      </IconButton>
      <SettingsButton />
    </header>
  )
}
