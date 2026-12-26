import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react"
import { Drawer } from "@base-ui/react/drawer"

import { CloseIcon, LeftIcon } from "@/components/icons"
import { Button, IconButton } from "@/components/ui/Button"
import { cx } from "@/lib/cx"
import { leaveSheet, openSheet, useUi, type Sheet } from "@/store/ui"
import type { Entry } from "@/lib/model"

type Props = {
  title: string
  /** Saves the form with this id, or runs. It sits in the header, where the keyboard can never cover it. */
  action?: { label: string; form?: string; run?: () => void; off?: boolean }
  /** Goes back to the list this form was opened from, in place of Close. */
  back?: () => void
  /** As tall as the screen from the start, so the sheet doesn't jump as its contents change. */
  tall?: boolean
  /** Stays in reach under what scrolls, however short the phone. */
  foot?: ReactNode
  children: ReactNode
}

const BODY = "[data-body]"
/** Opens an entry from a list in a sheet, and remembers the list and the place in it for the way back. */
export const openFrom = (list: Sheet, entry: Entry) => openSheet({ kind: "entry", entry, back: { ...list, at: document.querySelector(BODY)?.scrollTop } })

/** A tapped amount is selected whole, and the drawer won't follow a finger while text is. A touch on the top lets go of it. */
function unselect() {
  const at = document.activeElement
  if (at instanceof HTMLInputElement && at.selectionStart !== null) at.setSelectionRange(at.value.length, at.value.length)
}

/** The inside of every sheet: a grip, a title between Close and the one main action, and a body that scrolls. */
export function Frame({ title, action, back, tall, foot, children }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const at = useUi((ui) => ui.sheet?.at)
  // Back in the list an entry was opened from: at the row it was.
  useLayoutEffect(() => {
    if (at) root.current?.querySelector(BODY)?.scrollTo(0, at)
  }, [at])
  // When this takes the place of what held the button that was tapped, the focus goes to the sheet and not to the page behind it.
  useEffect(() => {
    if (document.activeElement === document.body) root.current?.closest<HTMLElement>("[role=dialog]")?.focus({ preventScroll: true })
  }, [])
  return (
    <div ref={root} className={cx("flex min-h-0 flex-col", tall && "h-dvh")}>
      <div aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-track" />
      <header onTouchStart={unselect} className="grid shrink-0 grid-cols-[minmax(60px,auto)_minmax(0,1fr)_minmax(60px,auto)] items-center gap-x-1.5 px-4 pt-1 pb-2">
        {/* The circle lines up with what's under it, and its target reaches past it. */}
        <IconButton label={back ? "Back" : "Close"} onClick={back ?? leaveSheet} className="group -ml-1.5 size-[44px] active:bg-transparent">
          <span className="flex size-[32px] items-center justify-center rounded-full bg-press group-active:opacity-70">
            {back ? <LeftIcon className="size-[18px]" /> : <CloseIcon className="size-[18px]" />}
          </span>
        </IconButton>
        <Drawer.Title className="line-clamp-2 text-center sheet-title">{title}</Drawer.Title>
        <span className="flex justify-end">
          {action && (
            // Its text stops growing with the title's, or it would leave no room for it. Only saving is the one main action. Going to an edit view, or to today, is another one.
            <Button
              kind={action.form ? "primary" : "soft"}
              size="small"
              type={action.form ? "submit" : "button"}
              form={action.form}
              onClick={action.run}
              disabled={action.off}
              style={{ fontSize: "min(var(--text-row), 4.4vw)" }}
            >
              {action.label}
            </Button>
          )}
        </span>
      </header>
      <Drawer.Content data-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.5rem))]">
        {children}
      </Drawer.Content>
      {foot && <div className="shrink-0 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{foot}</div>}
    </div>
  )
}
