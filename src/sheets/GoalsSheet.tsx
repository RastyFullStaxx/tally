import { useId, useMemo, useState, type FormEvent, type ReactNode } from "react"

import { saveGoal } from "@/app/edits"
import { Art } from "@/components/category"
import { GoalRow, pictureOf } from "@/components/GoalRow"
import { DownIcon } from "@/components/icons"
import { PlusIcon } from "@/components/icons-more"
import { Pictures, pictureFor } from "@/components/Pictures"
import { Bar } from "@/components/ui/Bar"
import { RowButton } from "@/components/ui/Card"
import { Button } from "@/components/ui/Button"
import { Segments, Switch } from "@/components/ui/Choice"
import { BigPeso, Field, PesoField, Select } from "@/components/ui/Field"
import { Hero } from "@/components/ui/Hero"
import type { GoalDraft } from "@/lib/advice/card"
import { reachText } from "@/lib/advice/saving"
import { bookOf } from "@/lib/book"
import { cx } from "@/lib/cx"
import { dayInMonth, fullDate, monthName, monthOf, shiftDay, shiftMonth } from "@/lib/dates"
import { formatPeso, formatPesoWhole as pesos } from "@/lib/format"
import { replanned, restoreGoal } from "@/lib/goal-plans"
import { flowsOf, needOf, savingsOf, startOf, type GoalState } from "@/lib/goals"
import { withGoal } from "@/lib/ledger"
import { intoGoal, withAside, withoutGoal } from "@/lib/changes"
import { isDay, isSaving, type Data, type SavingGoal } from "@/lib/model"
import { fold } from "@/lib/words"
import { parseAmount } from "@/lib/line/amounts"
import { Frame, openFrom } from "@/sheets/Frame"
import { change, currentData } from "@/store/notebook"
import { openSheet, say, undo, writeLine } from "@/store/ui"

const line = (word: string, centavos: number, rest: string) => writeLine(`${word} ${Math.round(centavos / 100)} ${rest}`.trim())

/** Every goal, one of them, or the form for one, with what's known already filled in. */
export function GoalsSheet({ data, today, id, add, draft }: { data: Data; today: string; id?: string; add?: boolean; draft?: GoalDraft }) {
  const [open, setOpen] = useState<string | null>(id ?? null)
  const [editing, setEditing] = useState(!!add)
  const savings = useMemo(() => savingsOf(data, today), [data, today])
  const state = savings.goals.find((g) => g.goal.id === open)
  if (editing) return <GoalForm was={state} draft={draft} data={data} today={today} onDone={add ? undefined : () => setEditing(false)} />
  if (state) return <GoalPage state={state} data={data} today={today} onBack={id ? undefined : () => setOpen(null)} onEdit={() => setEditing(true)} />
  const goals = savings.goals
  return (
    <Frame title="Savings" tall>
      <div className="text-center">
        <Hero>{pesos(Math.max(0, savings.total))}</Hero>
        <p className="text-small text-muted">put aside, by what you've logged</p>
      </div>
      <div className="mt-3">
        {goals.map((g) => (
          <GoalRow key={g.goal.id} state={g} today={today} onOpen={() => setOpen(g.goal.id)} />
        ))}
        {goals.length > 0 && savings.free !== 0 && (
          <p className="flex justify-between py-2 text-row money">
            <span className="text-muted">{savings.free > 0 ? "Not for a goal yet" : "More in goals than there is"}</span>
            <span className={cx("font-medium", savings.free < 0 && "text-coral")}>{pesos(Math.abs(savings.free))}</span>
          </p>
        )}
      </div>
      <Button kind={goals.length ? "soft" : "primary"} full className="mt-2" onClick={() => setEditing(true)}>
        <PlusIcon className="size-5" />
        {goals.length ? "Another goal" : "Set a goal"}
      </Button>
      <label className="mt-5 flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-rule pt-3">
        <span className="min-w-0 flex-1 text-row">
          When money comes in, suggest
          <span className="block text-small text-faint">Only suggested. Nothing is logged by itself.</span>
        </span>
        <Select value={data.aside ?? ""} onChange={(e) => change((d) => withAside(d, Number(e.target.value) || undefined, Date.now()))} className="w-32 shrink-0">
          <option value="">What fits</option>
          {[5, 10, 15, 20, 25, 30, 40, 50].map((n) => (
            <option key={n} value={n}>
              {n}% of it
            </option>
          ))}
        </Select>
      </label>
      <p className="mt-4 text-small text-faint">Tally only keeps count. Moving the money into a bank or a jar is up to you, and typing savings balance with what's there puts the count right.</p>
    </Frame>
  )
}

function GoalPage({ state, data, today, onBack, onEdit }: { state: GoalState; data: Data; today: string; onBack?: () => void; onEdit: () => void }) {
  const { goal, saved, need, put, left, done, used, by } = state
  const flows = useMemo(() => flowsOf(data, goal.id).toReversed(), [data, goal.id])
  const entries = useMemo(() => new Map(data.entries.map((e) => [e.id, e])), [data.entries])
  const name = goal.name.toLowerCase()
  const next = need > put ? need - put : state.pace || 50000
  const finish = () => {
    change((d) => withGoal(d, { ...goal, done: today, at: Date.now() }))
    say(
      `${goal.name} is finished.${saved > 0 ? " What's left stays in your savings." : ""}`,
      undo(() => change((d) => withGoal(d, { ...goal, at: Date.now() })))
    )
  }
  return (
    <Frame title={goal.name} back={onBack} action={{ label: "Edit", run: onEdit }} tall>
      <div className="text-center">
        <Art art={pictureOf(goal)} size={112} className="mx-auto" />
        <Hero className="mt-1">{pesos(Math.max(0, saved))}</Hero>
        <p className="text-row text-muted money">
          {goal.amount ? `of ${pesos(goal.amount)}` : "put aside"}
          {used > 0 && `, ${pesos(used)} used`}
        </p>
      </div>
      {goal.amount > 0 && !goal.done && (
        <div className="mt-3">
          <Bar thick label={goal.name} text={`${pesos(saved)} of ${pesos(goal.amount)}`} value={Math.max(0, Math.min(saved, goal.amount))} max={goal.amount} color="var(--lime)" />
        </div>
      )}
      {saved < 0 && <p className="mt-2 text-center text-small text-coral money">{pesos(-saved)} more came out than went in.</p>}
      <dl className="mt-3 divide-y divide-rule rounded-card bg-press px-3 text-row money">
        {need > 0 && <Fact label="This month" value={`${pesos(put)} of ${pesos(need)}`} />}
        {by && !done && <Fact label="By" value={fullDate(by, today)} />}
        {state.reach && <Fact label="At your pace" value={reachText(state.reach)} />}
        {left > 0 && <Fact label="To go" value={pesos(left)} />}
        {goal.first && !goal.done && <Fact label="Kept out of your budget" value="Yes" />}
      </dl>
      {!goal.done && (
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Button onClick={() => line("save", next, name)}>Put in</Button>
          <Button kind="quiet" disabled={saved <= 0} onClick={() => line("withdraw", Math.min(50000, saved), name)}>
            Take out
          </Button>
          <Button kind={done ? "primary" : "quiet"} disabled={saved <= 0} onClick={() => writeLine(`${name} ${Math.round((goal.amount - state.bought || saved) / 100)} from savings`)}>
            Buy it
          </Button>
        </div>
      )}
      {flows.length > 0 && (
        <ul className="mt-5 border-t border-rule">
          {flows.slice(0, 60).map((m) => {
            const entry = entries.get(m.id)
            return (
              entry && (
                <li key={m.id} className="border-b border-rule">
                  {/* The page says which goal, so a row only says what differs. */}
                  <RowButton onClick={() => openFrom({ kind: "goals", id: goal.id }, entry)}>
                    <span className="min-w-0 flex-1">
                      {fullDate(m.date, today)}
                      <span className="block truncate text-small text-faint">
                        {isSaving(entry) ? [m.amount < 0 && "Taken out", fold(entry.note) !== fold(goal.name) && entry.note].filter(Boolean).join(", ") : `Paid for ${entry.note || "something"}`}
                      </span>
                    </span>
                    <span className={cx("shrink-0 text-body font-medium money", m.amount > 0 && "text-lime")}>{`${m.amount > 0 ? "+" : "-"}${formatPeso(Math.abs(m.amount))}`}</span>
                  </RowButton>
                </li>
              )
            )
          })}
        </ul>
      )}
      {!goal.done && (used > 0 || done) && goal.again === undefined && (
        <Button kind="plain" full className="mt-3" onClick={finish}>
          I'm finished with it
        </Button>
      )}
    </Frame>
  )
}

const Fact = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex min-h-11 items-center justify-between gap-4 py-2">
    <dt className="text-muted">{label}</dt>
    <dd className="text-right font-medium">{value}</dd>
  </div>
)

type When = "date" | "each" | "any"
const text = (centavos: number | undefined) => (centavos ? String(centavos / 100) : "")

/** Only the name is needed. The sum under the date says what it asks for each month, while it's being typed. */
function GoalForm({ was, draft, data, today, onDone }: { was?: GoalState; draft?: GoalDraft; data: Data; today: string; onDone?: () => void }) {
  const form = useId()
  const goal = was?.goal
  const given: Partial<SavingGoal> = { ...goal, ...draft }
  const [name, setName] = useState(given.name ?? "")
  const [target, setTarget] = useState(text(given.amount))
  const [when, setWhen] = useState<When>(given.by ? "date" : given.each ? "each" : goal ? "any" : "date")
  const [by, setBy] = useState(given.by ?? dayInMonth(shiftMonth(monthOf(today), 6), 31))
  const [each, setEach] = useState(text(given.each))
  const [art, setArt] = useState(goal?.art ?? "")
  const [first, setFirst] = useState(!!goal?.first)
  const [again, setAgain] = useState(!!given.again)
  const only = !(data.goals ?? []).some((g) => g.id !== goal?.id && !g.done)
  const [rest, setRest] = useState(goal ? !!goal.rest : only)
  const [start, setStart] = useState(text(goal?.start))
  const [more, setMore] = useState(!!given.first || !!given.start || !!draft?.again)
  const picture = art || pictureFor(name) || "savings"
  const amount = target.trim() ? parseAmount(target) : 0
  const monthly = each.trim() ? parseAmount(each) : 0
  const before = start.trim() ? parseAmount(start) : 0

  const problem = !name.trim()
    ? "Give it a name"
    : amount === null || monthly === null || before === null
      ? "One of the amounts can't be read"
      : when === "date" && !amount
        ? "Add how much it takes"
        : when === "date" && (!isDay(by) || by <= today)
          ? "Pick a day that's still to come"
          : when === "each" && !monthly
            ? "Add how much a month"
            : null
  const loose = draft?.loose
  const next = () => {
    const plan = { amount: amount!, ...(when === "date" ? { by } : when === "each" ? { each: monthly! } : {}) }
    return {
      ...(goal ? { id: goal.id } : {}),
      name: name.trim(),
      ...plan,
      ...replanned(was, plan, bookOf(data.entries).first ?? today, today),
      art: picture,
      ...(first ? { first } : {}),
      ...(rest ? { rest } : {}),
      ...(again ? { again: when === "date" ? ("year" as const) : ("refill" as const) } : {}),
      ...(before ? { start: before } : {}),
      ...(goal?.done ? { done: goal.done } : {}),
    }
  }
  // What's still to go, by what the goal will hold once this is saved.
  const toGo = () => {
    const id = goal?.id ?? "new"
    return savingsOf(withGoal(intoGoal(data, loose ?? [], id, 0), { ...next(), id, at: 0 }), today).goals.find((g) => g.goal.id === id)!.left
  }
  const left = !problem && when === "date" ? toGo() : null

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem) return
    const id = saveGoal(next(), loose)
    if (onDone) onDone()
    else openSheet({ kind: "goals", id })
  }
  const remove = () => {
    if (!goal) return
    const before = currentData()
    change((d) => withoutGoal(d, goal.id, Date.now()))
    say(
      `${goal.name} removed. What was put aside stays in your savings.`,
      undo(() => change((d) => restoreGoal(d, before, goal.id, Date.now())))
    )
    openSheet({ kind: "goals" })
  }

  return (
    <Frame title={goal ? "Edit the goal" : "Something to save for"} back={onDone} action={{ label: "Save", form, off: !!problem }} tall>
      <form id={form} onSubmit={save} className="space-y-4">
        <Art art={picture} size={104} className="mx-auto" />
        <Field label="What it's for" value={name} onChange={(e) => setName(e.target.value)} placeholder="Laptop" maxLength={40} autoComplete="off" />
        <Pictures value={picture} onPick={setArt} />
        <div>
          <p className="text-center text-small text-muted">How much it takes</p>
          <BigPeso label="How much it takes, in pesos" value={target} placeholder="0" onText={setTarget} />
        </div>
        <Segments
          label="When"
          value={when}
          options={[
            { value: "date", label: "By a date" },
            { value: "each", label: "Each month" },
            { value: "any", label: "Whenever" },
          ]}
          onChange={setWhen}
        />
        {when === "date" && <Field label="By" type="date" value={by} min={shiftDay(today, 1)} onChange={(e) => setBy(e.target.value)} />}
        {when === "each" && (
          <div>
            <span className="mb-1 block text-small text-muted">How much a month</span>
            <PesoField label="How much a month" value={each} placeholder="1,000" onChange={(e) => setEach(e.target.value)} />
          </div>
        )}
        <p aria-live="polite" className="min-h-5 text-center text-small text-muted money">
          {left !== null
            ? left
              ? `${pesos(left)} by ${monthName(by)} is ${pesos(needOf(left, 0, by, undefined, startOf(today, by)))} a month.`
              : "It's all there already."
            : name.trim() && (target || each)
              ? problem
              : null}
        </p>
        <div className="rounded-card bg-press px-3">
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-12 w-full items-center justify-between text-left text-row">
            More choices
            <DownIcon className={cx("size-4 text-faint transition-transform", more && "rotate-180")} />
          </button>
          {more && (
            <div className="divide-y divide-rule border-t border-rule">
              <Switch checked={first} onChange={setFirst} hint="Each month's part comes off what you can spend, before you spend it">
                Keep it out of my budget
              </Switch>
              <Switch checked={again} onChange={setAgain} hint={when === "date" ? "Once it's paid from, the date moves a year ahead" : "Once it's used, it fills up again"}>
                {when === "date" ? "Comes back every year" : "Top it back up after use"}
              </Switch>
              <Switch checked={rest} onChange={setRest} hint={`Typing save 500 without a name adds to ${name.trim() || "this"}`}>
                Takes savings without a name
              </Switch>
              <div className="py-3">
                <span className="mb-1 block text-row">There before Tally</span>
                <PesoField label="Already saved before Tally" value={start} placeholder="0" onChange={(e) => setStart(e.target.value)} />
              </div>
            </div>
          )}
        </div>
        {goal && (
          <Button kind="danger" className="-ml-4" onClick={remove}>
            Remove the goal
          </Button>
        )}
      </form>
    </Frame>
  )
}
