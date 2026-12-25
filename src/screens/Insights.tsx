import { useMemo, useState } from "react"

import { AdviceCards } from "@/components/AdviceCards"
import { Cat } from "@/components/Cat"
import { CategoryArt } from "@/components/category"
import { Heatmap } from "@/components/Heatmap"
import { PaceChart } from "@/components/PaceChart"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle, RowButton } from "@/components/ui/Card"
import { PesoField } from "@/components/ui/Field"
import { canAfford } from "@/lib/advice/afford"
import { againstUsual, factsOf, type Facts } from "@/lib/advice/facts"
import { advise, shortlist, verdict, type Card as Advice } from "@/lib/advice/rules"
import { monthBook, type Book, type MonthBook } from "@/lib/book"
import { budgetPlan } from "@/lib/budget"
import { cx } from "@/lib/cx"
import { dayOf, monthName, monthOf, monthShort, pad, shiftMonth, shortDate } from "@/lib/dates"
import { count, formatPesoWhole as pesos } from "@/lib/format"
import { withVote } from "@/lib/ledger"
import { CATEGORIES, EXPENSES, type Data } from "@/lib/model"
import { parseAmount } from "@/lib/parse"
import { change } from "@/store/notebook"
import { goTo, openSheet, say, showDay } from "@/store/ui"

export function Insights({ data, today }: { data: Data; today: string }) {
  const thisMonth = monthOf(today)
  const [picked, setPicked] = useState(thisMonth)
  const month = picked > thisMonth ? thisMonth : picked
  const current = month === thisMonth
  const facts = useMemo(() => factsOf(data, today), [data, today])
  const m = monthBook(facts.book, month)

  return (
    <div className="pb-28">
      <ScreenHeader
        over={month.slice(0, 4)}
        title={<h1 className="text-title font-semibold">{monthName(month)}</h1>}
        previous={{ label: "Previous month", go: () => setPicked(shiftMonth(month, -1)) }}
        next={{ label: "Next month", go: current ? null : () => setPicked(shiftMonth(month, 1)) }}
        home={current ? null : { label: "This month", go: () => setPicked(thisMonth) }}
      />
      {facts.book.size === 0 ? (
        <div className="flex flex-col items-center px-8 pt-10 text-center">
          <Cat pose="thinking" size={176} />
          <h2 className="mt-3 text-title font-semibold">Nothing to read yet</h2>
          <p className="mt-1 text-row text-muted">Log a few days on Today. Tally looks for patterns here and tells you what's worth knowing.</p>
          <Button className="mt-4" onClick={() => goTo("today")}>
            Write the first line
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-4">
          {current ? <Now data={data} facts={facts} /> : <Then data={data} month={m} today={today} />}
          {m.spends.length > 0 && <Where month={m} facts={current ? facts : null} />}
          <Days month={m} today={today} data={data} />
          <Months book={facts.book} month={month} today={today} onPick={setPicked} />
        </div>
      )}
    </div>
  )
}

const TONE = { over: "text-coral", good: "text-ink", plain: "text-ink" }

/** This month: where it's heading in one sentence, then what to do about it. */
function Now({ data, facts }: { data: Data; facts: Facts }) {
  const { now, plan, forecast, today, month } = facts
  const said = verdict(facts)
  const { top, more } = useMemo(() => shortlist(advise(facts, data.votes, Date.now())), [facts, data.votes]) // eslint-disable-line react-hooks/purity
  const vote = (card: Advice, value: 1 | -1) => {
    change((d) => withVote(d, { id: card.id, kind: card.kind, vote: value, at: Date.now(), features: {} }))
    if (value < 0) say("Got it. You'll see less of this.")
  }
  return (
    <>
      <Card>
        <h2 className={cx("text-title font-semibold", TONE[said.tone])}>{said.headline}</h2>
        <p className="mt-0.5 mb-3 text-small text-muted money">{said.detail}</p>
        <PaceChart daily={now.daily} day={dayOf(today)} budget={plan?.available ?? null} forecast={forecast} monthLabel={monthShort(month)} />
        <InOut month={now} />
      </Card>
      {/* Asked standing in a shop, so it's on the first screen. */}
      <Afford facts={facts} />
      {top.length > 0 && <AdviceCards top={top} more={more} votes={data.votes} onVote={vote} />}
    </>
  )
}

/** A finished month: how it ended. Advice is only for days still ahead. */
function Then({ data, month, today }: { data: Data; month: MonthBook; today: string }) {
  const plan = budgetPlan(data, month.key, today)
  if (!month.spends.length && !month.incomes.length)
    return (
      <Card className="flex items-center gap-3">
        <Cat pose="resting" size={96} className="-ml-2" />
        <p className="text-row text-muted">Nothing was logged in {monthName(month.key)}.</p>
      </Card>
    )
  return (
    <Card>
      <h2 className={cx("text-title font-semibold", plan && plan.left < 0 && "text-coral")}>
        {plan ? `Finished ${pesos(Math.abs(plan.left))} ${plan.left < 0 ? "over" : "under"}` : `${pesos(month.spent)} spent`}
      </h2>
      <p className="mt-0.5 mb-3 text-small text-muted money">{plan ? `${pesos(month.spent)} of ${pesos(plan.available)}.` : `About ${pesos(month.spent / month.days)} a day.`}</p>
      <PaceChart daily={month.daily} day={month.days} budget={plan?.available ?? null} forecast={null} monthLabel={monthShort(month.key)} />
      <InOut month={month} />
    </Card>
  )
}

/** Money in, out and aside, in one line. */
function InOut({ month }: { month: MonthBook }) {
  if (!month.income && !month.saved) return null
  const left = month.income - month.spent - month.saved
  return (
    <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-rule pt-3 text-small money">
      {[
        ["Came in", pesos(month.income), "text-mint"],
        ["Put aside", pesos(month.saved), month.saved < 0 ? "text-coral" : month.saved ? "text-lime" : ""],
        [left < 0 ? "Short" : "Left over", pesos(Math.abs(left)), left < 0 ? "text-coral" : ""],
      ].map(([label, value, color]) => (
        <div key={label} className="min-w-0">
          <dt className="text-faint">{label}</dt>
          <dd className={cx("truncate text-row font-medium", color)}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const VERDICT = { yes: "text-mint", tight: "text-ink", no: "text-coral", unknown: "text-muted" }

/** A price, against the budget and what's in hand. */
function Afford({ facts }: { facts: Facts }) {
  const [text, setText] = useState("")
  const price = parseAmount(text)
  const answer = useMemo(() => (price ? canAfford(price, facts) : null), [price, facts])
  return (
    <Card>
      <CardTitle>Can I afford it?</CardTitle>
      <PesoField
        label="Price of what you're thinking of buying"
        placeholder="2,500"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <div aria-live="polite">
        {answer && (
          <div className="animate-fade pt-3">
            <p className={cx("text-body font-semibold", VERDICT[answer.verdict])}>{answer.headline}</p>
            <p className="text-row text-muted">{answer.detail}</p>
            <dl className="mt-2.5 space-y-1.5 border-t border-rule pt-2.5 text-small money">
              {answer.sums.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </Card>
  )
}

function Where({ month, facts }: { month: MonthBook; facts: Facts | null }) {
  const usual = useMemo(() => new Map((facts ? againstUsual(facts) : []).map((c) => [c.category, c.usual])), [facts])
  const rows = EXPENSES.map((category) => ({ category, total: month.byCategory[category] }))
    .filter((r) => r.total !== 0)
    .sort((a, b) => b.total - a.total)
  const most = Math.max(...rows.map((r) => r.total), 1)
  return (
    <Card>
      <CardTitle>Where it went</CardTitle>
      {rows.map(({ category, total }) => {
        const before = usual.get(category)
        const gap = before === undefined ? 0 : total - before
        return (
          <RowButton key={category} onClick={() => openSheet({ kind: "search", text: `${category} ${monthName(month.key).toLowerCase()} ${month.key.slice(0, 4)}` })} className="min-h-13">
            <CategoryArt category={category} size={34} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate">{CATEGORIES[category]}</span>
                <span className="shrink-0 font-medium money">{pesos(total)}</span>
              </span>
              <span className="mt-1.5 flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-track">
                  <span className="block h-full rounded-full" style={{ width: `${Math.max(0, (total / most) * 100)}%`, background: `var(--cat-${category})` }} />
                </span>
                <span className="w-28 shrink-0 text-right text-small text-faint money">
                  {before === undefined
                    ? `${Math.round((Math.max(0, total) / Math.max(month.spent, 1)) * 100)}%`
                    : Math.abs(gap) < 20000
                      ? "about usual"
                      : `${pesos(Math.abs(gap))} ${gap > 0 ? "above" : "below"}`}
                </span>
              </span>
            </span>
          </RowButton>
        )
      })}
      {usual.size > 0 && <p className="pt-1 text-small text-faint">Above or below is against your usual by this day of the month.</p>}
    </Card>
  )
}

function Days({ month, today, data }: { month: MonthBook; today: string; data: Data }) {
  const past = monthOf(today) === month.key ? dayOf(today) : month.days
  const spentDays = month.daily.slice(0, past).filter((n) => n > 0).length
  const busiest = month.daily.indexOf(Math.max(...month.daily))
  return (
    <Card>
      <CardTitle>Day by day</CardTitle>
      <p className="mb-2 text-small text-muted money">
        {month.spent > 0 ? `${count(spentDays, "day")} with spending. The most was ${pesos(month.daily[busiest])}, on ${shortDate(`${month.key}-${pad(busiest + 1)}`)}.` : "No spending logged."}
      </p>
      <Heatmap
        month={month}
        today={today}
        quiet={data.quiet}
        onPick={(date) => {
          showDay(date === today ? null : date)
          goTo("today")
        }}
      />
      <p className="mt-2 text-small text-faint">A stronger shade means more spent, bills apart. Tap a day to open it.</p>
    </Card>
  )
}

function Months({ book, month, today, onPick }: { book: Book; month: string; today: string; onPick: (month: string) => void }) {
  const all = Array.from({ length: 6 }, (_, i) => monthBook(book, shiftMonth(month, i - 5)))
  // From the first month there's anything to show for.
  const months = all.slice(
    Math.max(
      0,
      all.findIndex((m) => m.spent > 0 || m.income > 0)
    )
  )
  const known = months.filter((m) => m.spent > 0 || m.income > 0)
  if (known.length < 2) return null
  const top = Math.max(...months.flatMap((m) => [m.income, m.spent]), 1)
  const here = all[5]
  const before = known.at(-2)!
  // Days against the same days: ten days of this month say nothing next to all of the last one.
  const current = month === monthOf(today)
  const upTo = (m: MonthBook) => (current ? m.daily.slice(0, dayOf(today)).reduce((n, x) => n + x, 0) : m.spent)
  const gap = upTo(here) - upTo(before)
  const comparable = !current || !book.first || book.first <= `${before.key}-07`
  return (
    <Card>
      <CardTitle>Month by month</CardTitle>
      {comparable && (
        <p className="mb-3 text-small text-muted money">
          {monthName(here.key)} is {pesos(Math.abs(gap))} {gap >= 0 ? "above" : "below"} {monthName(before.key)}
          {current ? " by this day of the month" : ""}.
        </p>
      )}
      <div className="grid auto-cols-fr grid-flow-col gap-1">
        {months.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => onPick(m.key)}
            aria-current={m.key === month ? "true" : undefined}
            className="flex pressable flex-col items-center gap-1.5 rounded-control pt-1 pb-1.5 active:bg-press"
          >
            <span aria-hidden className="flex h-24 items-end gap-1">
              <span className="w-2.5 rounded-t-full bg-mint" style={{ height: `${Math.max(m.income ? 3 : 0, (m.income / top) * 100)}%` }} />
              <span className="w-2.5 rounded-t-full bg-spent" style={{ height: `${Math.max(m.spent ? 3 : 0, (m.spent / top) * 100)}%` }} />
            </span>
            <span className={cx("text-small", m.key === month ? "font-semibold text-ink" : "text-faint")}>{monthShort(m.key)}</span>
            <span className="sr-only">{`${pesos(m.income)} in, ${pesos(m.spent)} spent`}</span>
          </button>
        ))}
      </div>
      <p className="mt-1 flex gap-4 text-small text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-mint" /> Came in
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-spent" /> Spent
        </span>
      </p>
    </Card>
  )
}
