import { useId, useMemo, useState, type FormEvent } from "react"

import { CategoryArt } from "@/components/category"
import { CloseIcon, PlusIcon } from "@/components/icons"
import { Button, IconButton } from "@/components/ui/Button"
import { Switch } from "@/components/ui/Choice"
import { BigPeso, PesoField } from "@/components/ui/Field"
import { fullMonths, median } from "@/lib/advice/facts"
import { bookOf, spentOn } from "@/lib/book"
import { budgetFor, setBudget } from "@/lib/budget"
import { monthName, monthOf, shiftMonth } from "@/lib/dates"
import { formatPeso, formatPesoWhole as pesos } from "@/lib/format"
import { withCarry } from "@/lib/ledger"
import type { BudgetRow, Data } from "@/lib/model"
import { parseAmount } from "@/lib/parse"
import { CategorySelect } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { change, useCategories } from "@/store/notebook"
import { closeSheet, hush, say } from "@/store/ui"

type Row = { category: string; text: string }
/** What a limit helps with most, first: spending that's a choice, before spending that isn't. */
const WORTH_LIMITING: readonly string[] = ["food", "shopping", "leisure", "transport", "groceries", "health", "other", "bills"]
const textOf = (centavos: number) => String(centavos / 100)
const round = (centavos: number) => Math.round(centavos / 10000) * 10000

/** The month's budget, and limits for some categories inside it. The limits can never add up to more than the budget. */
export function BudgetSheet({ data, today, month, amount, limits }: { data: Data; today: string; month: string; amount?: number; limits?: BudgetRow["limits"] }) {
  const form = useId()
  const categories = useCategories()
  const now = budgetFor(data, month)
  const [text, setText] = useState(amount ? textOf(amount) : now ? textOf(now.amount) : "")
  const [rows, setRows] = useState<Row[]>(() => {
    const set = { ...now?.limits, ...limits }
    return categories.all.flatMap(({ key }) => (set[key] ? [{ category: key, text: textOf(set[key]) }] : []))
  })
  const [auto, setAuto] = useState(!!data.carry?.auto)
  const answer = data.carry?.months?.[month]
  const before = monthName(shiftMonth(month, -1))
  const askAgain = () =>
    change((d) => {
      const { [month]: _, ...months } = d.carry?.months ?? {}
      return withCarry(d, { auto: false, ...d.carry, months }, Date.now())
    })

  // What you usually spend, to start from: the middle of the last full months, all together and per category.
  const usual = useMemo(() => {
    const full = fullMonths(bookOf(data.entries), monthOf(today), 3)
    return full.length >= 1 ? { spent: median(full.map((m) => m.spent)), by: (c: string) => median(full.map((m) => spentOn(m, c))) } : null
  }, [data.entries, today])

  const total = parseAmount(text)
  const limited = rows.reduce((n, r) => n + (parseAmount(r.text) ?? 0), 0)
  const rest = (total ?? 0) - limited
  const empty = rows.some((r) => !parseAmount(r.text))
  const worth = (c: string) => (categories.get(c).own ? -1 : WORTH_LIMITING.indexOf(c))
  const free = categories.shown
    .map((c) => c.key)
    .filter((c) => !rows.some((r) => r.category === c))
    .sort((a, b) => worth(a) - worth(b))
  const problem = total && rest < 0 ? `The limits are ${formatPeso(-rest)} more than the budget` : null

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!total || problem || empty) return
    change((d) => {
      const next = setBudget(d, month, total, Object.fromEntries(rows.map((r) => [r.category, parseAmount(r.text)!])), Date.now())
      return auto === !!d.carry?.auto ? next : withCarry(next, { ...d.carry, auto }, Date.now())
    })
    closeSheet()
    say(`${monthName(month)}'s budget is ${pesos(total)}.`)
  }

  return (
    <Frame title={`${monthName(month)}'s budget`} action={{ label: "Save", form, off: !total || !!problem || empty }} tall>
      <form id={form} onSubmit={save}>
        <BigPeso label="Budget for the month in pesos" value={text} placeholder="20,000" onText={setText} />
        <p className="text-center text-small text-muted">What you plan to spend in a month. Savings don't count against it.</p>
        {usual && (
          <p className="mt-2 flex justify-center">
            <Button kind="soft" size="small" onClick={() => setText(textOf(round(usual.spent)))} className="money">
              Your usual month: {pesos(round(usual.spent))}
            </Button>
          </p>
        )}

        <h3 className="mt-6 text-row font-semibold">Limits</h3>
        <p className="mb-2 text-small text-muted">Optional. One to three is plenty: the ones you'd like to watch.</p>
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.category} className="flex items-center gap-2">
              <CategoryArt category={r.category} size={34} />
              <CategorySelect label="Category with a limit" value={r.category} options={[r.category, ...free]} onChange={(c) => setRows(rows.map((x) => (x === r ? { ...x, category: c } : x)))} />
              <PesoField
                label={`Limit for ${categories.get(r.category).name}`}
                value={r.text}
                onChange={(e) => setRows(rows.map((x) => (x === r ? { ...x, text: e.target.value } : x)))}
                className="w-32 min-w-0"
              />
              <IconButton label={`Remove the ${categories.get(r.category).name} limit`} onClick={() => setRows(rows.filter((x) => x !== r))} className="-mx-1.5">
                <CloseIcon />
              </IconButton>
            </div>
          ))}
        </div>
        {rows.length > 0 && (
          <p aria-live="polite" className={problem ? "mt-2 text-small text-coral money" : "mt-2 text-small text-muted money"}>
            {problem ?? `Everything else shares ${pesos(rest)}.`}
          </p>
        )}
        {free.length > 0 && (
          <Button
            kind="quiet"
            size="small"
            className="mt-2"
            onClick={() => setRows([...rows, { category: free[0], text: usual && usual.by(free[0]) > 0 ? textOf(round(usual.by(free[0]) * 0.9)) : "" }])}
          >
            <PlusIcon className="size-4" />
            {rows.length ? "Another limit" : "Add a limit"}
          </Button>
        )}

        <div className="mt-6 border-t border-rule pt-1">
          <Switch checked={auto} onChange={setAuto} hint="Up to a month's budget forward, or at most half taken back. Months with nothing logged are skipped.">
            Carry what's left into the next month
          </Switch>
          {answer && !data.carry?.auto && (
            <p className="flex items-center justify-between gap-3 text-row">
              {answer === "carry" ? `${before} was carried over` : `${monthName(month)} started fresh`}
              <Button kind="plain" size="small" onClick={askAgain}>
                Ask again
              </Button>
            </p>
          )}
        </div>
        {now && (
          <Button
            kind="danger"
            className="-ml-4"
            onClick={() => {
              change((d) => setBudget(d, month, 0, undefined, Date.now()))
              closeSheet()
              const undo = () => (change((d) => setBudget(d, month, now.amount, now.limits, Date.now())), hush())
              say(`${monthName(month)}'s budget removed.`, { label: "Undo", run: undo })
            }}
          >
            Remove the budget
          </Button>
        )}
      </form>
    </Frame>
  )
}
