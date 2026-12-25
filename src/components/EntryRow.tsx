import type { ReactNode } from "react"

import { CategoryChip } from "@/components/category"
import { cx } from "@/lib/cx"
import { keyOf } from "@/lib/categories"
import { amountOf, detailOf, labelOf } from "@/lib/describe"
import { isLoan, type Entry } from "@/lib/model"
import { useCategories, useGoals } from "@/store/notebook"

const TONE = { ink: "", mint: "text-mint", lime: "text-lime", muted: "text-muted" }

/** One entry, the same in every list: what it was, its category, and what of it was yours. */
export function EntryRow({ entry, onOpen, lead, amount, note }: { entry: Entry; onOpen: (entry: Entry) => void; lead?: ReactNode; amount?: string; note?: string | null }) {
  const categories = useCategories()
  const goals = useGoals()
  const own = amountOf(entry)
  const label = labelOf(entry, categories)
  const detail = note === undefined ? detailOf(entry, categories, goals) : note
  return (
    // With much larger text the category goes under the name, so neither is cut to a letter. The width is in the text's own size.
    <button type="button" onClick={() => onOpen(entry)} className="@container flex min-h-11 w-full items-center gap-2.5 py-1.5 text-left transition-colors active:bg-press">
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2 @max-[14em]:flex-wrap">
          <span className="min-w-0 truncate text-body">{entry.note || label}</span>
          {entry.note && <CategoryChip category={isLoan(entry) ? "other" : keyOf(entry)} label={label} />}
        </span>
        {detail && <span className="line-clamp-2 text-small text-faint @max-[14em]:line-clamp-none">{detail}</span>}
      </span>
      <span className={cx("shrink-0 text-body font-medium money", TONE[own.tone])}>{amount ?? own.text}</span>
    </button>
  )
}
