import { useId, useMemo, useState, type FormEvent } from "react"

import { CategoryArt } from "@/components/category"
import { CloseIcon } from "@/components/icons"
import { PlusIcon } from "@/components/icons-more"
import { Button, IconButton } from "@/components/ui/Button"
import { Segments, Switch } from "@/components/ui/Choice"
import { BigPeso, PesoField } from "@/components/ui/Field"
import { up } from "@/lib/advice/card"
import { costOf, fullMonths, paceOf } from "@/lib/advice/facts"
import { billsOf } from "@/lib/bills"
import { bookOf, spentOn } from "@/lib/book"
import { budgetFor, carryInto } from "@/lib/budget"
import { firstShare, setBudget } from "@/lib/set-budget"
import { dayOf, daysIn, monthName, monthOf, shiftMonth } from "@/lib/dates"
import { keptFor } from "@/lib/goals"
import { count, formatPeso, formatPesoWhole as pesos } from "@/lib/format"
import { withCarry } from "@/lib/changes"
import type { BudgetRow, Data } from "@/lib/model"
import { median } from "@/lib/needs"
import { parseAmount } from "@/lib/line/amounts"
import { CategorySelect } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { change, useCategories } from "@/store/notebook"
import { closeSheet, say, undo } from "@/store/ui"

type Row = { category: string; text: string }
/** What a limit helps with most, first: spending that's a choice, before spending that isn't. */
const WORTH_LIMITING: readonly string[] = ["food", "shopping", "leisure", "transport", "groceries", "health", "other", "bills"]
const textOf = (centavos: number) => String(centavos / 100)
const round = (centavos: number) => Math.round(centavos / 10000) * 10000
/** Somewhere to start when there's no usual month to go by. */
const STARTS = [1000000, 2000000, 3000000]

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
  const name = monthName(month)
  // A budget holds until another month sets its own. When there was one before this, a change may be meant for this month alone.
  const after = shiftMonth(month, 1)
  // One that only repeats this month's isn't its own: it's what undoing a change for one month leaves.
  const next = data.budgets?.[after]
  const held = next && JSON.stringify([next.amount, next.limits]) !== JSON.stringify([now?.amount, now?.limits]) ? next : undefined
  const asks = !!budgetFor(data, shiftMonth(month, -1)) && !held
  const [only, setOnly] = useState(false)

  // What you usually spend, to start from: the middle of the last full months, all together and per category.
  const usual = useMemo(() => {
    const full = fullMonths(bookOf(data.entries), monthOf(today), 3)
    const { cost } = costOf(data.entries)
    return full.length >= 1 ? { spent: median(full.map((m) => cost(m.spends))), by: (c: string) => median(full.map((m) => spentOn(m, c))) } : null
  }, [data.entries, today])

  // Before there's a whole month, a week of days says what one comes to, bills apart.
  const pace = useMemo(() => (usual ? null : paceOf(data, today, billsOf(data, today))), [usual, data, today])
  const start = usual ? round(usual.spent) : pace && up(pace * daysIn(month), 500)

  const total = parseAmount(text)
  // A first budget set late in the month the notebook began: is the amount for a month, or for the days that are left?
  const share = total ? firstShare(data, month, total, today) : null
  const [justRest, setJustRest] = useState(false)
  const left = daysIn(month) - dayOf(today) + 1
  const limited = rows.reduce((n, r) => n + (parseAmount(r.text) ?? 0), 0)
  const rest = (total ?? 0) - limited
  const empty = rows.some((r) => !parseAmount(r.text))
  const worth = (c: string) => (categories.get(c).own ? -1 : WORTH_LIMITING.indexOf(c))
  const free = categories.shown
    .map((c) => c.key)
    .filter((c) => !rows.some((r) => r.category === c))
    .sort((a, b) => worth(a) - worth(b))
  // What the month before left or took is in what everything else shares. Next month's isn't known yet.
  const carried = total && month <= monthOf(today) ? carryInto({ ...setBudget(data, month, total, undefined, 0), carry: { ...data.carry, auto } }, month) : 0
  const problem = total && rest < 0 ? `The limits are ${formatPeso(-rest)} more than the budget` : text && !total ? "That's not an amount Tally can use" : null
  const kept = keptFor(data, month, today)

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!total || problem || empty) return
    const set = Object.fromEntries(rows.map((r) => [r.category, parseAmount(r.text)!]))
    const part = Object.fromEntries(Object.entries(set).map(([c, n]) => [c, Math.round((n * (share ?? 0)) / total)]))
    change((d) => {
      const at = Date.now()
      const later = budgetFor(d, after)
      const changed = share && !justRest ? setBudget(d, month, share, part, at) : setBudget(d, month, total, set, at)
      // For one month only, the next one is written down. For this one and after, one that only repeated this one moves along.
      const both = share
        ? setBudget(changed, after, justRest ? 0 : total, justRest ? undefined : set, at)
        : asks && only
          ? setBudget(changed, after, later?.amount ?? 0, later?.limits, at)
          : asks && d.budgets?.[after]
            ? setBudget(changed, after, total, set, at)
            : changed
      return auto === !!d.carry?.auto ? both : withCarry(both, { ...d.carry, auto }, at)
    })
    closeSheet()
    if (share) return say(justRest ? `${pesos(total)} for the rest of ${name}.` : `${pesos(share)} for the rest of ${name}, then ${pesos(total)} a month.`)
    // Says what changed, and for how long, so a one-off never turns into a habit unnoticed.
    const changes = [
      ...(total === now?.amount ? [] : [`budget ${pesos(total)}`]),
      ...categories.all.flatMap(({ key, name }) => (set[key] === now?.limits?.[key] ? [] : [set[key] ? `${name} ${pesos(set[key])}` : `no limit for ${name}`])),
    ]
    const long = asks ? (only ? `Only ${name}` : `${name} and after`) : held ? `Only ${name}` : name
    say(now && changes.length ? `${long}: ${changes.join(", ")}.${held?.amount ? ` ${monthName(after)} keeps ${pesos(held.amount)}.` : ""}` : `${name}'s budget is ${pesos(total)}.`)
  }

  return (
    <Frame title={`${name}'s budget`} action={{ label: "Save", form, off: !total || !!problem || empty }} tall>
      <form id={form} onSubmit={save}>
        {!now && <p className="text-center text-small text-muted">What you plan to spend in a month. Savings don't count against it.</p>}
        <BigPeso label="Budget for the month in pesos" value={text} onText={setText} />
        {(start || !text) && (
          <p className="mt-2.5 flex flex-wrap justify-center gap-2 money">
            {start ? (
              <Button kind="soft" size="small" onClick={() => setText(textOf(start))}>
                {usual ? "Your usual month" : "Your days so far"}: {pesos(start)}
                {!usual && ", bills apart"}
              </Button>
            ) : (
              STARTS.map((n) => (
                <Button key={n} kind="quiet" size="small" onClick={() => setText(textOf(n))}>
                  {pesos(n)}
                </Button>
              ))
            )}
          </p>
        )}
        {share && (
          <div className="mt-4">
            <Segments
              label="What the amount is for"
              value={justRest ? "rest" : "month"}
              options={[
                { value: "month", label: "A whole month" },
                { value: "rest", label: `The rest of ${name}` },
              ]}
              onChange={(v) => setJustRest(v === "rest")}
            />
            <p aria-live="polite" className="mt-2 text-small text-muted money">
              {justRest
                ? `All of it for the ${count(left, "day")} left. ${monthName(after)} asks again.`
                : `${name} has ${count(left, "day")} left, so it gets ${pesos(share)} of it. ${monthName(after)} starts with ${pesos(total!)}.`}
            </p>
          </div>
        )}
        {asks && (
          <div className="mt-4">
            <Segments
              label="How long it holds"
              value={only ? "only" : "after"}
              options={[
                { value: "only", label: `Only ${name}` },
                { value: "after", label: `${name} and after` },
              ]}
              onChange={(v) => setOnly(v === "only")}
            />
          </div>
        )}

        <h3 className="mt-6 mb-2 text-row font-semibold">Limits</h3>
        {!rows.length && <p className="-mt-1.5 mb-2 text-small text-muted">Optional. One to three is plenty: the ones you'd like to watch.</p>}
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.category} className="flex flex-wrap items-center gap-2">
              <CategoryArt category={r.category} size={34} className="max-[359px]:hidden" />
              <CategorySelect label="Category with a limit" value={r.category} options={[r.category, ...free]} onChange={(c) => setRows(rows.map((x) => (x === r ? { ...x, category: c } : x)))} />
              <PesoField
                label={`Limit for ${categories.get(r.category).name}`}
                value={r.text}
                onChange={(e) => setRows(rows.map((x) => (x === r ? { ...x, text: e.target.value } : x)))}
                className="flex-[1_1_5rem] max-[359px]:px-2"
              />
              <IconButton label={`Remove the ${categories.get(r.category).name} limit`} onClick={() => setRows(rows.filter((x) => x !== r))} className="-mx-1.5">
                <CloseIcon />
              </IconButton>
            </div>
          ))}
        </div>
        {rows.length > 0 && (total || problem) && (
          <p aria-live="polite" className={problem ? "mt-2 text-small text-coral money" : "mt-2 text-small text-muted money"}>
            {problem ??
              (carried
                ? `Everything else shares ${pesos(Math.max(0, rest + carried - kept))} this month, ${carried > 0 ? `with ${pesos(carried)}` : `after ${pesos(-carried)} taken back`} from ${monthName(shiftMonth(month, -1))}.`
                : `Everything else shares ${pesos(Math.max(0, rest - kept))}.`)}
            {!problem && kept > 0 && ` ${pesos(kept)} is kept for your goals first.`}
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
              change((d) => {
                const later = budgetFor(d, after)
                const without = setBudget(d, month, 0, undefined, Date.now())
                return asks && only ? setBudget(without, after, later?.amount ?? 0, later?.limits, Date.now()) : without
              })
              closeSheet()
              say(
                `${(asks && only) || held ? `Only ${name}` : `${name} and after`}: no budget.`,
                undo(() => change((d) => setBudget(d, month, now.amount, now.limits, Date.now())))
              )
            }}
          >
            Remove the budget
          </Button>
        )}
      </form>
    </Frame>
  )
}
