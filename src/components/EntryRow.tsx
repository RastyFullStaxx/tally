import type { ReactNode } from "react"

import { artOf, CategoryChip, MarginArt } from "@/components/category"
import { cx } from "@/lib/cx"
import { keyOf } from "@/lib/categories"
import { amountOf, detailOf, labelOf } from "@/lib/describe"
import { isLoan, type Entry } from "@/lib/model"
import { useCategories, useGoals } from "@/store/notebook"

const TONE = { ink: "", mint: "text-mint", lime: "text-lime", muted: "text-muted" }

type Props = {
  entry: Entry
  onOpen: (entry: Entry) => void
  lead?: ReactNode
  /** On the notebook's page: the picture in the margin says the category, and its name steps back. */
  page?: boolean
  amount?: string
  note?: string | null
  /** Whether it's one of those selected, where a tap selects. */
  selected?: boolean
}

/** One entry, the same in every list: what it was, its category, and what of it was yours. */
export function EntryRow({ entry, onOpen, lead, page, amount, note, selected }: Props) {
  const categories = useCategories()
  const goals = useGoals()
  const own = amountOf(entry)
  const label = labelOf(entry, categories)
  const art = page && artOf(entry, categories, goals)
  const detail = note === undefined ? detailOf(entry, categories, goals) : note
  return (
    // Where they don't fit side by side, the category goes under the name and the amount under both: a name is never cut to a letter.
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onOpen(entry)}
      className={cx("flex min-h-11 w-full flex-wrap items-center gap-x-2.5 py-1.5 text-left transition-colors active:bg-press", page && "relative pr-4 pl-[52px]")}
    >
      {lead}
      {art && <MarginArt art={art} />}
      <span className="min-w-0 flex-[1_1_7rem]">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="max-w-full truncate text-body">{entry.note || label}</span>
          {entry.note && (page ? <span className="max-w-full truncate text-small text-faint">{label}</span> : <CategoryChip category={isLoan(entry) ? "other" : keyOf(entry)} label={label} />)}
        </span>
        {detail && <span className="line-clamp-3 text-small text-faint">{detail}</span>}
      </span>
      <span className={cx("ml-auto shrink-0 text-body font-medium money", TONE[own.tone])}>{amount ?? own.text}</span>
    </button>
  )
}
