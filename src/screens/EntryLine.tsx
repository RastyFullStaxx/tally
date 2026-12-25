import { useDeferredValue, useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from "react"

import { saveMany, saveReading } from "@/app/actions"
import { CategoryChip } from "@/components/category"
import { DownIcon, ReturnIcon } from "@/components/icons"
import { keyOf } from "@/lib/categories"
import { predictCategory, trainCategoryModel } from "@/lib/classifier"
import { cx } from "@/lib/cx"
import { fullDate, longDate } from "@/lib/dates"
import { amountOf, labelOf, previewOf } from "@/lib/describe"
import { formatPeso } from "@/lib/format"
import { isExpense, isLoan, type Entry } from "@/lib/model"
import { BIG_AMOUNT, parseAmount, readLine, readLines, readMany, type Reading } from "@/lib/parse"
import { peopleOf } from "@/lib/people"
import { usualLines } from "@/lib/usuals"
import { halfTyped, keepHalfTyped } from "@/store/device"
import { useCategories } from "@/store/notebook"
import { openSheet, useUi } from "@/store/ui"

/** What the line will become, said before it's saved. */
function Preview({ reading, date, today }: { reading: Exclude<Reading, { kind: "hint" }>; date: string; today: string }) {
  const categories = useCategories()
  if (reading.kind === "balance")
    return (
      <p className="truncate text-small text-muted">
        Sets your {reading.of === "cash" ? "cash in hand" : "savings"} to {formatPeso(reading.amount)}
      </p>
    )
  const { draft } = reading
  const on = reading.date ?? date
  const amount = amountOf(draft)
  const chip = <CategoryChip category={isLoan(draft) ? "other" : keyOf(draft)} label={labelOf(draft, categories)} />
  const more = previewOf(draft, categories)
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
      <p className="min-w-0 truncate text-small text-muted money">
        <span className="font-medium text-ink">{amount.text}</span>
        {on !== date && ` on ${on === today ? "today" : fullDate(on, today)}`}
        {more && `. ${more}`}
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
  const context = { today, people, categories, guess: (note: string, amount: number) => predictCategory(model, note, amount).category }

  const reading = text.trim() ? readLine(text, context) : null
  const many = text.trim() ? readMany(text, context) : null
  const good = reading && reading.kind !== "hint" ? reading : null
  const complete = !!good
  const usuals = useMemo(() => (complete ? [] : usualLines(entries, today, text)), [entries, today, text, complete])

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

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!reading) return input.current?.focus()
    if (reading.kind === "hint") return setHint(reading.text)
    const amount = many ? Math.max(...many.map((r) => r.draft.amount)) : reading.kind === "entry" ? reading.draft.amount : reading.amount
    // A very large amount is usually a typo: the first return asks, the second saves.
    if (amount > BIG_AMOUNT && confirmed !== text) {
      setConfirmed(text)
      return setHint(`${formatPeso(amount)} is a lot. Press return again to save it.`)
    }
    // Clear and keep focus first, so the keyboard stays up for the next line.
    setText("")
    setHint(null)
    input.current?.focus()
    if (many) saveMany(many, date, 0)
    else saveReading(reading, date)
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
      <div className="flex h-14 items-center gap-2 border-b border-margin pr-3 pl-9">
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
          enterKeyHint="done"
          className="h-full min-w-0 flex-1 bg-transparent text-body caret-gold outline-none"
        />
        <button
          type="submit"
          aria-label="Save this line"
          disabled={!text.trim()}
          className={cx(
            "flex size-11 shrink-0 pressable items-center justify-center rounded-full transition-[scale,opacity] duration-150",
            good ? "bg-gold text-on-gold" : "text-faint disabled:opacity-0"
          )}
        >
          <ReturnIcon className="size-5" />
        </button>
      </div>

      <div id="line-help" className="flex h-11 items-center gap-2 border-b border-rule pr-3 pl-9">
        {hint ? (
          <p role="alert" className="truncate text-small text-coral">
            {hint}
          </p>
        ) : many ? (
          <p className="min-w-0 truncate text-small text-muted money">
            <span className="font-medium text-ink">{many.length} entries</span>, {many.map((r) => amountOf(r.draft).text).join(" and ")}
            {many[0].date && many[0].date !== date && ` on ${fullDate(many[0].date, today)}`}
          </p>
        ) : good ? (
          <Preview reading={good} date={date} today={today} />
        ) : usuals.length ? (
          <div className="-mr-3 -ml-1 no-bar flex min-w-0 flex-1 gap-1.5 overflow-x-auto pr-6 pl-1" role="group" aria-label="Things you log often">
            {usuals.map((u) => (
              <button
                key={u.note}
                type="button"
                onClick={() => {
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
