import { useMemo, useState } from "react"

import { useMonth } from "@/app/useMonth"
import { AdviceCards } from "@/components/AdviceCards"
import { Cat, type Pose } from "@/components/Cat"
import { artColor, CategoryArt } from "@/components/category"
import { CalendarIcon, RightIcon } from "@/components/icons"
import { PaceChart } from "@/components/PaceChart"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle, RowButton } from "@/components/ui/Card"
import { PesoField } from "@/components/ui/Field"
import { canAfford } from "@/lib/advice/afford"
import { againstUsual, factsOf, type Facts } from "@/lib/advice/facts"
import { advise, shortlist, verdict, type Card as Advice } from "@/lib/advice/rules"
import { monthBook, spentOn, type Book, type MonthBook } from "@/lib/book"
import { budgetPlan } from "@/lib/budget"
import { cx } from "@/lib/cx"
import { dayOf, monthName, monthOf, monthShort, pad, shiftMonth, shortDate } from "@/lib/dates"
import { formatPesoWhole as pesos } from "@/lib/format"
import { withVote } from "@/lib/ledger"
import type { Data } from "@/lib/model"
import { parseAmount } from "@/lib/parse"
import { change, useCategories } from "@/store/notebook"
import { goTo, openSheet, say } from "@/store/ui"

/** The month in one sentence, the first thing to do about it, then what it rests on. */
export function Insights({ data, today }: { data: Data; today: string }) {
  const { month, turn, show, current, header } = useMonth(today)
  const facts = useMemo(() => factsOf(data, today), [data, today])
  const m = monthBook(facts.book, month)

  return (
    <div className="overflow-x-clip pb-28">
      <ScreenHeader {...header} />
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
        <div key={month} className={cx("flex flex-col gap-3 px-4", turn)}>
          {current ? <Now data={data} facts={facts} /> : <Then data={data} month={m} today={today} />}
          {m.spends.length > 0 && (
            <>
              <Where month={m} facts={current ? facts : null} />
              <Days month={m} />
            </>
          )}
          <Months
            book={facts.book}
            month={month}
            today={today}
            onShow={(next) => {
              window.scrollTo(0, 0)
              show(next)
            }}
          />
        </div>
      )}
    </div>
  )
}

/** The sentence the screen is about, on the page itself, with the cat that says it. */
function Lead({ pose, over, headline, detail }: { pose: Pose; over: boolean; headline: string; detail: string }) {
  return (
    <section className="mb-1 flex items-center gap-2 pt-1.5">
      <div className="min-w-0 flex-1">
        <h2 className={cx("text-title font-semibold text-balance", over && "text-coral")}>{headline}</h2>
        <p className="mt-1 text-small text-muted money">{detail}</p>
      </div>
      <Cat pose={pose} size={96} className="-my-1 -mr-1.5" />
    </section>
  )
}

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
      <Lead pose={said.tone === "over" ? "reassurance" : "thinking"} over={said.tone === "over"} headline={said.headline} detail={said.detail} />
      {/* The one thing worth doing comes before the figures it's drawn from. The rest of the advice waits after them. */}
      {top.length > 0 && <AdviceCards top={top.slice(0, 1)} more={[]} votes={data.votes} onVote={vote} />}
      {/* Asked standing in a shop, so it's on the first screen. */}
      <Afford facts={facts} />
      <Card>
        <PaceChart month={month} daily={now.daily} day={dayOf(today)} budget={plan?.available ?? null} forecast={forecast} />
        <InOut month={now} going />
      </Card>
      {top.length > 1 && <AdviceCards top={top.slice(1)} more={more} votes={data.votes} onVote={vote} />}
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
  const over = !!plan && plan.left < 0
  return (
    <>
      <Lead
        pose={over ? "reassurance" : plan ? "celebration" : "thinking"}
        over={over}
        headline={plan ? `Finished ${pesos(Math.abs(plan.left))} ${over ? "over" : "under"}` : `${pesos(month.spent)} spent`}
        detail={plan ? `${pesos(month.spent)} of ${pesos(plan.available)}.` : `About ${pesos(month.spent / month.days)} a day.`}
      />
      <Card>
        <PaceChart month={month.key} daily={month.daily} day={month.days} budget={plan?.available ?? null} forecast={null} />
        <InOut month={month} />
      </Card>
    </>
  )
}

/**
 * Money in, out and aside, in one line. What a month left over is only known once it's finished: `going` ones say what was
 * spent instead, because before the last pay arrives almost every month looks short.
 */
function InOut({ month, going }: { month: MonthBook; going?: boolean }) {
  if (!month.income && !month.saved) return null
  const left = month.income - month.spent - month.saved
  return (
    <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-rule pt-3 text-small money">
      {[
        ["Came in", pesos(month.income), "text-mint"],
        ...(going ? [["Spent", pesos(month.spent), ""]] : []),
        ["Put aside", pesos(month.saved), month.saved > 0 ? "text-lime" : ""],
        ...(going ? [] : [[left < 0 ? "Short" : "Left over", pesos(Math.abs(left)), left < 0 ? "text-coral" : ""]]),
      ].map(([label, value, color]) => (
        <div key={label} className="flex-[1_0_4.5rem]">
          <dt className="text-faint">{label}</dt>
          <dd className={cx("text-row font-medium", color)}>{value}</dd>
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
  const rows = useCategories()
    .all.map((c) => ({ ...c, total: spentOn(month, c.key) }))
    .filter((r) => r.total !== 0)
    .sort((a, b) => b.total - a.total)
  // Beside a share of the month, the bar is that share of its track. Beside "above usual" there's no whole to fill, so it
  // has no track and only says which category is bigger.
  const compared = usual.size > 0
  const full = compared ? Math.max(...rows.map((r) => r.total), 1) : Math.max(month.spent, 1)
  return (
    <Card>
      <CardTitle>Where it went</CardTitle>
      {rows.map(({ key: category, name, art, total }) => {
        const gap = total - (usual.get(category) ?? 0)
        return (
          <RowButton key={category} onClick={() => openSheet({ kind: "search", category, text: `${monthName(month.key).toLowerCase()} ${month.key.slice(0, 4)}` })} className="min-h-12 py-1">
            <CategoryArt category={category} size={34} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate">{name}</span>
                <span className="shrink-0 font-medium money">{pesos(total)}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-2">
                <span className={cx("h-1.5 flex-1 overflow-hidden rounded-full", !compared && "bg-track")}>
                  <span className="block h-full animate-fill rounded-full" style={{ width: `${Math.max(0, (total / full) * 100)}%`, background: artColor(art) }} />
                </span>
                <span className="min-w-24 shrink-0 text-right text-small text-faint money">
                  {!compared ? `${Math.round((Math.max(0, total) / full) * 100)}%` : Math.abs(gap) < 20000 ? "about usual" : `${pesos(Math.abs(gap))} ${gap > 0 ? "above" : "below"}`}
                </span>
              </span>
            </span>
          </RowButton>
        )
      })}
      {compared && <p className="pt-1 text-small text-faint">Above or below is against your usual by this day of the month.</p>}
    </Card>
  )
}

/** The days, in one row that opens the calendar. */
function Days({ month }: { month: MonthBook }) {
  const most = Math.max(...month.daily)
  return (
    <Card className="py-1">
      <RowButton onClick={() => openSheet({ kind: "calendar", month: month.key })} className="min-h-12 py-1">
        <CalendarIcon className="mx-1.5 size-5.5 shrink-0 text-faint" />
        <span className="min-w-0 flex-1">
          <span className="block">Day by day</span>
          {most > 0 && (
            <span className="block text-small text-faint money">
              Busiest on {shortDate(`${month.key}-${pad(month.daily.indexOf(most) + 1)}`)}, {pesos(most)}
            </span>
          )}
        </span>
        <RightIcon className="size-4 shrink-0 text-faint" />
      </RowButton>
    </Card>
  )
}

/** Six months side by side. They stay where they are: a tap says what one came to, and offers to open it. */
function Months({ book, month, today, onShow }: { book: Book; month: string; today: string; onShow: (month: string) => void }) {
  const [tapped, setTapped] = useState<string | null>(null)
  const now = monthOf(today)
  const last = month < shiftMonth(now, -5) ? shiftMonth(month, 5) : now
  const all = Array.from({ length: 6 }, (_, i) => monthBook(book, shiftMonth(last, i - 5)))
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
  const picked = tapped ?? month
  const shown = monthBook(book, picked)
  return (
    <Card>
      <CardTitle
        action={
          picked !== month && (
            <Button kind="plain" size="small" onClick={() => onShow(picked)}>
              See {monthName(picked)}
            </Button>
          )
        }
      >
        Month by month
      </CardTitle>
      <p aria-live="polite" className="mb-3 text-small text-muted money">
        {tapped ? `${nameOf(picked, now)}: ${pesos(shown.income)} in, ${pesos(shown.spent)} spent` : (compare(book, known, month, today) ?? "Tap a month for its figures")}
      </p>
      <div className="grid auto-cols-fr grid-flow-col gap-1">
        {months.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setTapped(m.key)}
            aria-pressed={m.key === picked}
            className={cx("flex pressable flex-col items-center gap-1.5 rounded-control pt-2 pb-1.5 active:bg-press", m.key === picked && "bg-press")}
          >
            {/* An unfinished month is drawn lighter, and its name says "so far": it isn't the size it will be. */}
            <span aria-hidden className={cx("flex h-24 items-end gap-1", m.key === now && "opacity-70")}>
              <span className="w-[10px] rounded-t-full bg-mint" style={{ height: `${Math.max(m.income ? 3 : 0, (m.income / top) * 100)}%` }} />
              <span className="w-[10px] rounded-t-full bg-spent" style={{ height: `${Math.max(m.spent ? 3 : 0, (m.spent / top) * 100)}%` }} />
            </span>
            <span className={cx("text-small", m.key === picked ? "font-semibold text-ink" : "text-faint")}>{monthShort(m.key)}</span>
            <span className="sr-only">{`${m.key === now ? "so far, " : ""}${pesos(m.income)} in, ${pesos(m.spent)} spent`}</span>
          </button>
        ))}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-4 text-small text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-mint" /> Came in
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-spent" /> Spent
        </span>
        {last === now && <span className="ml-auto text-faint">{monthShort(now)} so far</span>}
      </p>
    </Card>
  )
}

const nameOf = (month: string, now: string) => (month === now ? `${monthName(month)} so far` : monthName(month))

/** The month showing against the one before it: days against the same days, because ten days say nothing next to a whole month. */
function compare(book: Book, known: MonthBook[], month: string, today: string): string | null {
  const before = known.findLast((m) => m.key < month)
  const current = month === monthOf(today)
  if (!before || (current && book.first && book.first > `${before.key}-07`)) return null
  const upTo = (m: MonthBook) => (current ? m.daily.slice(0, dayOf(today)).reduce((n, x) => n + x, 0) : m.spent)
  const gap = upTo(monthBook(book, month)) - upTo(before)
  return `${monthName(month)} is ${pesos(Math.abs(gap))} ${gap >= 0 ? "above" : "below"} ${monthName(before.key)}${current ? " by this day of the month" : ""}`
}
