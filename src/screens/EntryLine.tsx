import { useDeferredValue, useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from "react"

import { saveMany, saveReading } from "@/app/actions"
import { artOf, CategoryChip, MarginArt } from "@/components/category"
import { DownIcon, ReturnIcon } from "@/components/icons"
import { keyOf } from "@/lib/categories"
import { predictCategory, trainCategoryModel } from "@/lib/classifier"
import { cx } from "@/lib/cx"
import { dayLabel, fullDate, isLate, longDate, monthName, monthShort, shiftDay } from "@/lib/dates"
import { amountOf, labelOf, payerOf, previewOf } from "@/lib/describe"
import { formatPeso } from "@/lib/format"
import { isExpense, isLoan, isSaving, type Entry } from "@/lib/model"
import type { Pots } from "@/lib/line/goal-line"
import { savingsOf } from "@/lib/goals"
import { BIG_AMOUNT, parseAmount } from "@/lib/line/amounts"
import { maybeIncome, readLine, readLines, readMany, readPaidBy } from "@/lib/parse"
import type { Reading } from "@/lib/line/reading"
import { peopleOf } from "@/lib/people"
import { usualLines } from "@/lib/usuals"
import { halfTyped, keepHalfTyped } from "@/store/device"
import { useCategories, useNotebook } from "@/store/notebook"
import { openSheet, showDay, startLine, useUi } from "@/store/ui"

/** What it could be about somebody else paying. Asked of every line while it's typed, so it's quick. */
const WHO_PAID = /\b(?:paid|nagbayad|bumayad|muna|owe)\b/i

/** What the line will become, said before it's saved. `other` saves it as something else, for a line whose words don't say which it was. */
function Preview({
  reading,
  date,
  today,
  savings,
  other,
}: {
  reading: Exclude<Reading, { kind: "hint" }>
  date: string
  today: string
  savings: Pots
  other: { label: string; run: () => void } | null
}) {
  const categories = useCategories()
  const { checks } = useNotebook().data
  if (reading.kind === "balance")
    return (
      <p className="truncate text-small text-muted">
        Sets your {reading.of === "cash" ? "cash in hand" : "savings"} to {formatPeso(reading.amount)}
      </p>
    )
  if (reading.kind === "budget") {
    const [limit] = Object.entries(reading.limits ?? {})
    return (
      <p className="truncate text-small text-muted">
        Opens {monthName(`${reading.month}-01`)}'s budget{limit ? `, ${categories.get(limit[0]).name} at ${formatPeso(limit[1]!)}` : ` at ${formatPeso(reading.amount!)}`}
      </p>
    )
  }
  const { draft } = reading
  const on = reading.date ?? date
  const amount = amountOf(draft)
  const chip = <CategoryChip category={isLoan(draft) ? "other" : keyOf(draft)} label={labelOf(draft, categories)} />
  // A savings balance typed for a later day already has it in it, so then a goal's total doesn't move.
  const counted = checks?.every((x) => x.of !== "savings" || x.date <= on) ?? true
  const more = previewOf(draft, today, categories, counted || !isSaving(draft) ? savings : undefined)
  if (reading.kind === "later")
    return (
      <>
        {chip}
        <p className="line-clamp-2 min-w-0 text-small text-muted money">
          Keep <span className="font-medium text-ink">{amount.text}</span> for {dayLabel(on)} {monthShort(on)}
          {on.slice(0, 4) !== today.slice(0, 4) && ` ${on.slice(0, 4)}`}. {more ?? "Not spent yet"}
        </p>
      </>
    )
  const left = isSaving(draft) && draft.income && !draft.goal ? savings.total - draft.amount : -1
  return (
    <>
      {isExpense(draft) && !isLoan(draft) ? (
        // A guessed category: tap it to pick the right one. The target reaches past the small chip.
        <button
          type="button"
          aria-label={`${labelOf(draft, categories)}. Change the category`}
          onClick={() => openSheet({ kind: "category", draft, date: on })}
          className="relative -my-1 flex shrink-0 items-center gap-0.5 py-1 text-faint after:absolute after:-inset-2.5"
        >
          {chip}
          <DownIcon className="size-3.5" />
        </button>
      ) : (
        chip
      )}
      {other && (
        <button type="button" onClick={other.run} className="relative shrink-0 text-small font-medium text-gold after:absolute after:-inset-x-1 after:-inset-y-3.5">
          {other.label}
        </button>
      )}
      <p className="line-clamp-2 min-w-0 text-small text-muted money">
        <span className="font-medium text-ink">{amount.text}</span>
        {on !== date && ` on ${on === today ? "today" : fullDate(on, today)}`}
        {more && `. ${more}`}
        {left >= 0 && `. ${formatPeso(left)} left in savings`}
      </p>
    </>
  )
}

/** The first line of the page is where you type. Return saves it, and the line is ready for the next one. */
export function EntryLine({ entries, date, today }: { entries: Entry[]; date: string; today: string }) {
  const [text, setText] = useState(() => halfTyped()?.text ?? "")
  const [hint, setHint] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Relearned whenever entries change, just after a saved line shows, so every save and correction teaches the next guess.
  const learned = useDeferredValue(entries)
  const categories = useCategories()
  const model = useMemo(() => trainCategoryModel(learned, categories), [learned, categories])
  const people = useMemo(() => peopleOf(entries), [entries])
  const data = useNotebook().data
  const savings = useMemo(() => savingsOf(data, today), [data, today])
  const context = { today, people, categories, savings, guess: (note: string, amount: number) => predictCategory(model, note, amount).category }

  const read = text.trim() ? readMany(text, context) : null
  const many = read && read.length > 1 ? read : null
  // Several entries are each fine, even where the line read as one thing would ask for something else.
  const reading = text.trim() ? (read?.[0] ?? readLine(text, context)) : null
  const good = reading && reading.kind !== "hint" ? reading : null
  // A line with its amount that still can't be saved says why while it's typed. One without is only not finished.
  const why = reading?.kind === "hint" && text.split(/\s+/).some((w) => parseAmount(w) !== null) ? reading.text : null
  const asks = !many && reading?.kind === "entry" && maybeIncome(reading, predictCategory(model, reading.draft.note, reading.draft.amount).source === "default")
  // Somebody else paid: your part of it and what you owe are two entries, and one thing to read. Unsure, it's offered.
  const payer = many && payerOf(many.map((r) => r.draft))
  const theirs = !many && reading?.kind === "entry" && WHO_PAID.test(text) ? readPaidBy(text, context) : null
  const complete = !!good
  const art = !many && (good?.kind === "entry" || good?.kind === "later") ? artOf(good.draft, categories, data.goals ?? []) : null
  const usuals = useMemo(() => (complete ? [] : usualLines(entries, today, text)), [entries, today, text, complete])

  // After midnight an empty page is a new day, and what's written down then was for the evening before.
  const late = date === today && !text && isLate() && !entries.some((e) => e.date === today)

  // Text sent here from elsewhere ("Log it" on a bill), waiting to be checked and saved.
  const sent = useUi((ui) => ui.line)
  const [taken, setTaken] = useState(sent?.key)
  if (sent && sent.key !== taken) {
    setTaken(sent.key)
    setText(sent.text)
    setHint(null)
  }
  useEffect(() => {
    if (sent) selectAmount(input.current)
  }, [sent])
  useEffect(() => keepHalfTyped({ text, day: date === today ? null : date }), [text, date, today])

  // Clear and keep focus first, so the keyboard stays up for the next line.
  const clear = () => {
    setText("")
    setHint(null)
    input.current?.focus()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!reading) return input.current?.focus()
    if (reading.kind === "hint") return setHint(reading.text)
    const amount = many ? Math.max(...many.map((r) => r.draft.amount)) : reading.kind === "balance" ? reading.amount : reading.kind === "budget" ? 0 : reading.draft.amount
    // A very large amount is usually a typo: the first return asks, the second saves.
    if (amount > BIG_AMOUNT && confirmed !== text) {
      setConfirmed(text)
      return setHint(`${formatPeso(amount)} is a lot. Press return again to save it.`)
    }
    clear()
    if (many) saveMany(many, date, 0)
    else saveReading(reading, date)
  }

  const cameIn = () => {
    if (reading?.kind !== "entry") return
    clear()
    const { amount, note } = reading.draft
    saveReading({ ...reading, draft: { amount, note, income: true, category: "income" } }, date)
  }

  const theyPaid = () => {
    clear()
    saveMany(theirs!, date, 0)
  }

  // Several lines pasted at once, from a chat or a note, are several entries.
  const paste = (event: ClipboardEvent) => {
    const pasted = event.clipboardData.getData("text")
    if (!pasted.trim().includes("\n")) return
    const { readings, skipped } = readLines(pasted, context)
    if (readings.length < 2) return
    event.preventDefault()
    saveMany(readings, date, skipped)
  }

  return (
    <form onSubmit={submit}>
      <div className="relative flex h-14 items-center gap-2 border-b border-margin pr-3 pl-[52px]">
        {art && <MarginArt key={art} art={art} />}
        <input
          ref={input}
          id="entry-line"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setHint(null)
          }}
          onPaste={paste}
          aria-label={date === today ? "New entry for today" : `New entry for ${longDate(date)}`}
          aria-describedby="line-help"
          placeholder="coffee 120"
          maxLength={500}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="enter"
          className="h-full min-w-0 flex-1 bg-transparent text-body caret-gold outline-none"
        />
        <button
          type="submit"
          aria-label="Save this line"
          disabled={!text.trim()}
          className={cx(
            "flex size-11 shrink-0 pressable items-center justify-center rounded-full transition-[scale,opacity] duration-150",
            good ? "bg-gold-fill text-on-gold" : "text-faint disabled:opacity-0"
          )}
        >
          <ReturnIcon className="size-5" />
        </button>
      </div>

      <div id="line-help" className="flex h-11 items-center gap-2 border-b border-rule pr-3 pl-[52px]">
        {hint ? (
          <p role="alert" className="line-clamp-2 text-small text-coral">
            {hint}
          </p>
        ) : many ? (
          <p className="line-clamp-2 min-w-0 text-small text-muted money">
            {payer ? (
              <>
                Your part{" "}
                <span className="font-medium text-ink">
                  {many
                    .slice(0, -1)
                    .map((r) => amountOf(r.draft).text)
                    .join(" and ")}
                </span>
                . {payer} paid, so you owe {many.length > 2 ? formatPeso(many.at(-1)!.draft.amount) : "it"}
              </>
            ) : (
              <>
                <span className="font-medium text-ink">{many.length} entries</span>, {many.map((r) => amountOf(r.draft).text).join(" and ")}
              </>
            )}
            {many.some((r) => r.date !== many[0].date) ? " on different days" : many[0].date && many[0].date !== date && ` on ${fullDate(many[0].date, today)}`}
          </p>
        ) : good ? (
          <Preview
            reading={good}
            date={date}
            today={today}
            savings={savings}
            other={theirs ? { label: `${theirs.at(-1)!.draft.people![0].name} paid for me`, run: theyPaid } : asks ? { label: "It came in", run: cameIn } : null}
          />
        ) : why ? (
          <p className="line-clamp-2 text-small text-muted">{why}</p>
        ) : usuals.length || late ? (
          <div
            className="-mr-3 -ml-1 no-bar flex min-w-0 flex-1 items-center gap-1.5 self-stretch overflow-x-auto overflow-y-hidden pr-6 pl-1"
            role="group"
            aria-label={usuals.length ? "Things you log often" : "Another day"}
          >
            {late && (
              <button
                type="button"
                onClick={() => (startLine(), showDay(shiftDay(today, -1)))}
                className="relative h-8 shrink-0 pressable rounded-full bg-press px-3 text-small text-gold after:absolute after:inset-x-0 after:-inset-y-1.5"
              >
                Write on {longDate(shiftDay(today, -1))}
              </button>
            )}
            {usuals.map((u) => (
              <button
                key={u.note}
                type="button"
                onClick={() => {
                  startLine() // in the tap itself: a frame later iPhone keeps the keyboard down
                  setText(`${u.note} ${u.amount / 100}`)
                  requestAnimationFrame(() => selectAmount(input.current))
                }}
                className="relative h-8 shrink-0 pressable rounded-full bg-press px-3 text-small after:absolute after:inset-x-0 after:-inset-y-1.5"
              >
                {u.note} <span className="text-faint money">{u.amount / 100}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="truncate text-small text-faint">{text.trim() ? "Add how much it was" : "What it was and how much, then return"}</p>
        )}
      </div>
    </form>
  )
}

/** Puts the cursor in the line with its amount selected, so typing another number replaces it. */
function selectAmount(input: HTMLInputElement | null) {
  if (!input) return
  input.focus()
  const words = input.value.split(" ")
  const at = words.findLastIndex((w) => parseAmount(w) !== null)
  if (at < 0) return
  const start = words.slice(0, at).join(" ").length + (at ? 1 : 0)
  input.setSelectionRange(start, start + words[at].length)
}
