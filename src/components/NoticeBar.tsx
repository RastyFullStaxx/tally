import { cx } from "@/lib/cx"
import { useUi } from "@/store/ui"

/**
 * The notice above the tab bar. The live region stays mounted, so screen readers announce each notice as it appears. An
 * open sheet makes everything behind it unreachable, so the sheet carries its own bar and this one waits. In a sheet it
 * takes its own room at the bottom, so it never lies over the last row of buttons.
 */
export function NoticeBar({ inSheet = false }: { inSheet?: boolean }) {
  const notice = useUi((ui) => (ui.open === inSheet ? ui.notice : null))
  return (
    <div role="status" className={inSheet ? "shrink-0" : "pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] z-60 mx-auto max-w-md"}>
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
            <button type="button" onClick={notice.action.run} className="h-11 shrink-0 pressable rounded-control px-3 font-semibold text-gold active:bg-press">
              {notice.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
