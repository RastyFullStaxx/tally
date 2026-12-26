import { cx } from "@/lib/cx"
import { tell, toTitle, useUi } from "@/store/ui"

/**
 * The notice above the tab bar. The live region stays mounted, so screen readers announce each notice as it appears. An
 * open sheet makes everything behind it unreachable, so the sheet carries its own bar and this one waits. In a sheet it
 * takes its own room at the bottom, so it never lies over the last row of buttons.
 */
export function NoticeBar({ inSheet = false, low = false }: { inSheet?: boolean; low?: boolean }) {
  const notice = useUi((ui) => (ui.open === inSheet ? ui.notice : null))
  const press = () => {
    if (!notice?.action) return
    notice.action.run()
    if (notice.action.label === "Undo") tell("Undone")
    if (!inSheet) toTitle() // the button goes with the message
  }
  return (
    <div
      role="status"
      className={
        inSheet ? "shrink-0" : cx("pointer-events-none fixed inset-x-3 z-60 mx-auto max-w-md", low ? "bottom-[calc(var(--covered,0px)+0.75rem)]" : "bottom-[calc(env(safe-area-inset-bottom)+5.25rem)]")
      }
    >
      {notice && (
        <div
          key={notice.text}
          className={cx(
            "pointer-events-auto flex min-h-12 animate-rise items-center gap-2 rounded-control bg-raised py-1 pr-1 pl-4 text-row shadow-float",
            inSheet && "mx-3 mt-2 mb-[max(1rem,env(safe-area-inset-bottom))]"
          )}
        >
          <span className="min-w-0 flex-1 py-1.5">{notice.text}</span>
          {notice.action && (
            <button type="button" onClick={press} className="h-11 shrink-0 pressable rounded-control px-3 font-semibold text-gold active:bg-press">
              {notice.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** What only a screen reader says. Always there, because a region that arrives with its text isn't read out. */
export function Heard() {
  const heard = useUi((ui) => ui.heard)
  return (
    <p role="status" className="sr-only">
      {heard && <span key={heard.key}>{heard.text}</span>}
    </p>
  )
}
