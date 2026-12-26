import { useState } from "react"

import { saveReading } from "@/app/actions"
import { Heatmap } from "@/components/Heatmap"
import { LeftIcon, RightIcon } from "@/components/icons"
import { IconButton } from "@/components/ui/Button"
import { bookOf, monthBook } from "@/lib/book"
import { monthName, monthOf, shiftMonth } from "@/lib/dates"
import { formatPeso, formatPesoWhole as pesos } from "@/lib/format"
import { filedUnder, keyOf } from "@/lib/categories"
import { isExpenseId, type Data } from "@/lib/model"
import type { Draft } from "@/lib/line/reading"
import { CategoryList } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { useCategories } from "@/store/notebook"
import { clearLine, closeSheet, showDay, useUi } from "@/store/ui"

/** Opened from the guess on the entry line: tapping a category saves the line with it, and Tally learns it. */
export function CategorySheet({ draft, date, today }: { draft: Draft; date: string; today: string }) {
  const categories = useCategories()
  const page = useUi((ui) => ui.day) ?? today
  return (
    <Frame title={draft.note ? `What is “${draft.note}”?` : "Which category?"}>
      <p className="mb-2 text-center text-small text-muted">
        Tally guessed {categories.get(keyOf(draft)).name}. Tap the right one to save {formatPeso(draft.amount)}.
      </p>
      <CategoryList
        value={isExpenseId(draft.category) ? keyOf(draft) : undefined}
        onPick={(key) => {
          const { own: _, ...rest } = draft
          clearLine()
          closeSheet()
          saveReading({ kind: "entry", date, draft: { ...rest, ...filedUnder(key, categories), parts: undefined } }, page)
        }}
      />
    </Frame>
  )
}

/** A month at a glance, opened from the date on Today or from a month on Insights: what each day cost, and a tap to go there. */
export function CalendarSheet({ data, today, start }: { data: Data; today: string; start?: string }) {
  const day = useUi((ui) => ui.day) ?? today
  const pick = (date: string) => {
    showDay(date >= today ? null : date)
    closeSheet()
  }
  return (
    <Frame title="Pick a day" action={{ label: "Today", run: () => pick(today) }}>
      <DayPicker data={data} today={today} start={start ?? monthOf(day)} selected={day} onPick={pick} />
    </Frame>
  )
}

/** The days of a month to pick one from, with the months around it a tap away. */
export function DayPicker({ data, today, start, selected, onPick }: { data: Data; today: string; start: string; selected?: string; onPick: (date: string) => void }) {
  const [month, setMonth] = useState(start)
  const m = monthBook(bookOf(data.entries), month)
  return (
    <>
      <div className="mb-1 flex items-center justify-between">
        <IconButton label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
          <LeftIcon />
        </IconButton>
        <p className="text-center">
          <span className="block text-row font-semibold">
            {monthName(month)} {month.slice(0, 4)}
          </span>
          <span className="block text-small text-muted money">{pesos(m.spent)} spent</span>
        </p>
        <IconButton label="Next month" disabled={month >= monthOf(today)} onClick={() => setMonth(shiftMonth(month, 1))}>
          <RightIcon />
        </IconButton>
      </div>
      <Heatmap month={m} today={today} selected={selected} quiet={data.quiet} onPick={onPick} />
      <p className="mt-2 text-center text-small text-faint">A stronger shade means more spent, bills apart.</p>
    </>
  )
}
