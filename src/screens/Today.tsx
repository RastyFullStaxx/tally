import { useMemo } from "react"

import { LiveCat } from "@/components/Cat"
import { EntryRow } from "@/components/EntryRow"
import { DownIcon } from "@/components/icons"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Button } from "@/components/ui/Button"
import { Hero } from "@/components/ui/Hero"
import { between, bookOf, lastWritten, total } from "@/lib/book"
import { budgetFor } from "@/lib/budget"
import { cashNow } from "@/lib/cash"
import { dayName, dayOf, longDate, monthName, monthOf, shiftDay } from "@/lib/dates"
import { cx } from "@/lib/cx"
import { dayLine } from "@/lib/day"
import { count, formatPeso } from "@/lib/format"
import { withoutQuiet, withQuiet } from "@/lib/ledger"
import { type Data } from "@/lib/model"
import { EntryLine } from "@/screens/EntryLine"
import { change } from "@/store/notebook"
import { goTo, openSheet, showDay, startLine, useUi, writeLine } from "@/store/ui"

/** The launch screen: one ruled page per day, and the first line is where you type. */
export function Today({ data, today, typing, catMoves }: { data: Data; today: string; typing: boolean; catMoves: boolean }) {
  const picked = useUi((ui) => ui.day)
  const covered = useUi((ui) => ui.open)
  const date = picked && picked < today ? picked : today
  const lines = useMemo(() => data.entries.filter((e) => e.date === date).sort((a, b) => b.createdAt - a.createdAt), [data.entries, date])
  const line = useMemo(() => dayLine(data, date, today), [data, date, today])
  const spent = total(between(bookOf(data.entries).spends, date, date))
  const show = (next: string) => showDay(next >= today ? null : next)

  return (
    <div className="flex min-h-svh flex-col">
      <ScreenHeader
        over={`${dayName(date)}${date.slice(0, 4) === today.slice(0, 4) ? "" : `, ${date.slice(0, 4)}`}`}
        title={
          <button type="button" aria-label={`${longDate(date)}. Pick another day`} onClick={() => openSheet({ kind: "calendar" })} className="-my-2 max-w-full py-2 text-left active:opacity-70">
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
          <span className="block text-small text-balance text-muted money">
            {line.over && <span className="font-medium text-coral">{line.over} </span>}
            {line.detail}
          </span>
        </button>
        <LiveCat still={typing || covered} moves={catMoves} />
      </div>

      <div className="relative flex flex-1 flex-col border-t border-margin pb-24">
        <div aria-hidden className="pointer-events-none absolute inset-y-0 left-[40px] w-px bg-margin" />
        <EntryLine entries={data.entries} date={date} today={today} />

        {lines.length > 0 ? (
          <>
            <ul>
              {lines.map((e) => (
                <li key={e.id} className="border-b border-rule transition-[opacity,translate] duration-200 starting:-translate-y-1.5 starting:opacity-0">
                  <EntryRow page entry={e} onOpen={(entry) => openSheet({ kind: "entry", entry })} />
                </li>
              ))}
            </ul>
            <p className="flex h-11 items-center justify-between border-b border-rule pr-4 pl-[52px] text-small text-muted money">
              <span className={cx(lines.length <= 25 && "sr-only")}>{count(lines.length, "entry", "entries")}</span>
              {lines.length <= 25 && <Marks n={lines.length} />}
              <span className="ml-auto">
                Spent <span className="ml-0.5 border-b-3 border-double border-margin text-row font-semibold text-ink">{formatPeso(spent)}</span>
              </span>
            </p>
          </>
        ) : (
          <Empty data={data} date={date} today={today} />
        )}
        {/* The empty page is what the thumb reaches: a tap anywhere on it starts a line. */}
        <div aria-hidden onClick={startLine} className="ruled min-h-44 flex-1" />
      </div>
    </div>
  )
}

/** The day's lines counted the way the app is named for: a stroke each, and every fifth across the four before it. */
function Marks({ n }: { n: number }) {
  const strokes = Array.from({ length: n }, (_, i) => {
    const at = Math.floor(i / 5) * 28 + 3
    return i % 5 < 4 ? `M${at + (i % 5) * 5} 2l-1 12` : `M${at - 3} 12L${at + 18} 4`
  })
  return (
    <svg aria-hidden width={Math.ceil(n / 5) * 28} height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="text-faint">
      <path d={strokes.join("")} />
    </svg>
  )
}

/** From this many days without a line, the page helps you pick it up again. */
const AWAY = 4

/** A page with nothing on it: what to do with it, by why it's empty. */
function Empty({ data, date, today }: { data: Data; date: string; today: string }) {
  const quiet = data.quiet?.includes(date)
  // A balance typed today is picking it up again.
  const last = date === today && !quiet && !data.checks?.some((c) => c.date === today) ? lastWritten(data, today) : null
  const away = last && last <= shiftDay(today, -AWAY) ? `Last written on ${longDate(last)}` : null
  const none = !data.entries.length
  // What you have now says what the days in between cost, so nobody has to remember them all.
  const catchUp = !!away && cashNow(data, today).known
  const [title, text] = quiet
    ? ["Nothing spent", "Tally counts this day as a zero."]
    : none
      ? ["A fresh page", "Type your first line above, or bring a notebook back."]
      : away
        ? [away, catchUp ? "Type what you have now, and Tally works out the rest." : "Carry on from today. What you remember can go on its own day."]
        : date === today
          ? ["A fresh page", "Type a line, or mark the day."]
          : ["A blank day", "Type what you remember, or mark the day."]
  const [label, run] = none
    ? ["Restore", () => openSheet({ kind: "settings" })]
    : catchUp
      ? ["Catch up", () => (writeLine("balance "), startLine())]
      : [quiet ? "Undo" : "Nothing spent", () => change((d) => (quiet ? withoutQuiet(d, date, Date.now()) : withQuiet(d, date, Date.now())))]
  return (
    <div className="flex min-h-22 items-center justify-between gap-3 border-b border-rule py-2 pr-4 pl-[52px]">
      <p className="min-w-0 text-small text-muted">
        <span className="block text-row font-medium text-ink">{title}</span>
        {text}
      </p>
      <Button kind="quiet" size="small" onClick={run}>
        {label}
      </Button>
    </div>
  )
}
