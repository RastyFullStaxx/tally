import type { ReactNode } from "react"

import { LeftIcon, RightIcon } from "@/components/icons"
import { SettingsButton } from "@/components/SettingsButton"
import { Button, IconButton } from "@/components/ui/Button"

type Props = {
  over: ReactNode // the small line above: a weekday, a year
  title: ReactNode
  previous: { label: string; go: () => void }
  next: { label: string; go: (() => void) | null }
  /** Back to now, when you're looking at another time. */
  home?: { label: string; go: () => void } | null
}

/** The top of every screen: where you are, a step either way, and Settings where phones keep it. */
export function ScreenHeader({ over, title, previous, next, home }: Props) {
  return (
    <header className="flex flex-wrap items-end justify-end gap-x-1 px-4 pt-3 pb-2">
      {/* In rem, so with larger text the title asks for a row of its own. */}
      <div className="min-w-0 flex-[1_1_9rem]">
        <p className="text-small text-muted">{over}</p>
        {title}
      </div>
      {home && (
        <Button kind="quiet" size="small" onClick={home.go} className="mr-1 mb-1 text-gold">
          {home.label}
        </Button>
      )}
      <IconButton label={previous.label} onClick={previous.go} className="-mr-2">
        <LeftIcon />
      </IconButton>
      <IconButton label={next.label} disabled={!next.go} onClick={next.go ?? undefined}>
        <RightIcon />
      </IconButton>
      <SettingsButton />
    </header>
  )
}
