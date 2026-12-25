import { cx } from "@/lib/cx"
import { dayOf, monthShort } from "@/lib/dates"

/** A date as a small calendar leaf, the day over its month, so a list of bills reads as a run of days. */
export function DateTile({ date, late }: { date: string; late?: boolean }) {
  return (
    <span className={cx("flex size-10 shrink-0 flex-col items-center justify-center rounded-chip bg-press money", late && "text-coral")}>
      <span className="text-body leading-tight font-semibold">{dayOf(date)}</span>
      <span className={cx("text-tiny leading-none", !late && "text-faint")}>{monthShort(date)}</span>
    </span>
  )
}
