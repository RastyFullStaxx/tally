import { useMemo } from "react"

import { LiveCat } from "@/components/Cat"
import { EntryRow } from "@/components/EntryRow"
import { DownIcon } from "@/components/icons"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Button } from "@/components/ui/Button"
import { Hero } from "@/components/ui/Hero"
import { between, bookOf, total } from "@/lib/book"
import { budgetFor } from "@/lib/budget"
import { dayName, dayOf, longDate, monthName, monthOf, shiftDay } from "@/lib/dates"
import { dayLine } from "@/lib/day"
import { count, formatPeso } from "@/lib/format"
import { withoutQuiet, withQuiet } from "@/lib/ledger"
import { type Data } from "@/lib/model"
import { EntryLine } from "@/screens/EntryLine"
import { change } from "@/store/notebook"
import { goTo, openSheet, showDay, startLine, useUi } from "@/store/ui"

/** The launch screen: one ruled page per day, and the first line is where you type. */
export function Today({ data, today, typing, catMoves }: { data: Data; today: string; typing: boolean; catMoves: boolean }) {
  const picked = useUi((ui) => ui.day)
  const covered = useUi((ui) => ui.open)
  const date = picked && picked < today ? picked : today
  const lines = useMemo(() => data.entries.filter((e) => e.date === date).sort((a, b) => b.createdAt - a.createdAt), [data.entries, date])
  const line = useMemo(() => dayLine(data, date, today), [data, date, today])
  const spent = total(between(bookOf(data.entries).spends, date, date))
  const quiet = data.quiet?.includes(date)
  const show = (next: string) => showDay(next >= today ? null : next)

  return (
    <div className="flex min-h-svh flex-col">
      <ScreenHeader
        over={`${dayName(date)}${date.slice(0, 4) === today.slice(0, 4) ? "" : `, ${date.slice(0, 4)}`}`}
        title={
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${longDate(date)}. Pick another day`}
            onClick={() => openSheet({ kind: "calendar" })}
            className="-my-2 max-w-full py-2 text-left active:opacity-70"
          >
            {dayOf(date)}{" "}
            <span className="whitespace-nowrap">
              {monthName(date)}
              <DownIcon className="ml-1 inline size-[16px] align-[-0.05em] text-faint" />
            </span>
          </button>
        }
        previous={{ label: "Previous day", go: () => show(shiftDay(date, -1)) }}
        next={{ label: "Next day", go: date === today ? null : () => show(shiftDay(date, 1)) }}
        home={date === today ? null : { label: "Today", go: () => showDay(null) }}
      />

      <div className="flex items-end justify-between gap-3 pr-4 pl-4">
        {/* What's left, in one glance. The rest of the budget is one tap away. */}
        <button
          type="button"
          onClick={() => (budgetFor(data, monthOf(today)) ? goTo("budget") : openSheet({ kind: "budget", month: monthOf(today) }))}
          className="min-w-0 flex-1 rounded-control py-2 text-left active:opacity-70"
        >
          {line.amount && <Hero room="62vw">{line.amount}</Hero>}
          {line.main && <span className="block text-row">{line.main}</span>}
          <span className="block text-small text-muted money">
            {line.over && <span className="font-medium text-coral">{line.over} </span>}
            {line.detail}
          </span>
        </button>
        <LiveCat still={typing || covered} moves={catMoves} />
      </div>

      <div className="relative flex flex-1 flex-col border-t border-margin pb-24">
        <div aria-hidden className="pointer-events-none absolute inset-y-0 left-6 w-px bg-margin" />
        <EntryLine entries={data.entries} date={date} today={today} />

        {lines.length > 0 ? (
          <>
            <ul>
              {lines.map((e) => (
                <li key={e.id} className="border-b border-rule pr-4 pl-9 transition-[opacity,translate] duration-200 starting:-translate-y-1.5 starting:opacity-0">
                  <EntryRow entry={e} onOpen={(entry) => openSheet({ kind: "entry", entry })} />
                </li>
              ))}
            </ul>
            <p className="flex h-11 items-center justify-between border-b border-rule pr-4 pl-9 text-small text-muted money">
              <span>{count(lines.length, "entry", "entries")}</span>
              <span>
                Spent <span className="font-medium text-ink">{formatPeso(spent)}</span>
              </span>
            </p>
          </>
        ) : (
          <div className="flex min-h-22 items-center justify-between gap-3 border-b border-rule pr-4 pl-9">
            <p className="min-w-0 text-small text-muted">
              <span className="block text-row font-medium text-ink">{quiet ? "Nothing spent" : date === today ? "A fresh page" : "Nothing written here"}</span>
              {quiet ? "Tally counts this day as a zero." : data.entries.length ? "Type a line, or mark the day." : "Type your first line above."}
            </p>
            {data.entries.length > 0 && (
              <Button kind="quiet" size="small" onClick={() => change((d) => (quiet ? withoutQuiet(d, date, Date.now()) : withQuiet(d, date, Date.now())))}>
                {quiet ? "Undo" : "Nothing spent"}
              </Button>
            )}
          </div>
        )}
        {/* The empty page is what the thumb reaches: a tap anywhere on it starts a line. */}
        <div aria-hidden onClick={startLine} className="ruled min-h-44 flex-1" />
      </div>
    </div>
  )
}
