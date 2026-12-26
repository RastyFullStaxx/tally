import { useMemo, useState } from "react"

import { useMonth } from "@/app/useMonth"
import { AdviceCards } from "@/components/AdviceCards"
import { AskTally } from "@/components/AskTally"
import { Cat, type Pose } from "@/components/Cat"
import { artColor, CategoryArt } from "@/components/category"
import { RightIcon } from "@/components/icons"
import { CalendarIcon } from "@/components/icons-more"
import { NewsCard } from "@/components/NewsCard"
import { PaceChart } from "@/components/PaceChart"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle, RowButton } from "@/components/ui/Card"
import { againstUsual, factsOf, type Facts } from "@/lib/advice/facts"
import { advise, shortlist, verdict, type Card as Advice } from "@/lib/advice/rules"
import type { Categories } from "@/lib/categories"
import { bookOf, daysKept, monthBook, spentOn, type Book, type MonthBook } from "@/lib/book"
import { budgetPlan } from "@/lib/budget"
import { cx } from "@/lib/cx"
import { dayOf, monthName, monthOf, monthShort, pad, shiftMonth, shortDate } from "@/lib/dates"
import { capitalize, formatPesoWhole as pesos } from "@/lib/format"
import { withoutVote, withVote } from "@/lib/changes"
import type { Data } from "@/lib/model"
import { halfTyped } from "@/store/device"
import { change, useCategories } from "@/store/notebook"
import { openSheet, say, startLine, undo, writeLine } from "@/store/ui"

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
          <Button className="mt-4" onClick={() => (writeLine(halfTyped()?.text ?? ""), startLine())}>
            Write the first line
          </Button>
        </div>
      ) : (
        <div key={month} className={cx("flex flex-col gap-3 px-4", turn)}>
          {current ? <Now data={data} facts={facts} /> : <Then data={data} month={m} today={today} />}
          {(m.spends.length > 0 || m.paid > 0) && (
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
          {current && (
            <>
              <NewsCard data={data} today={today} />
              <Button kind="plain" size="small" onClick={() => openSheet({ kind: "watch" })} className="self-center">
                Choose what Tally watches
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** The sentence the screen is about, on the page itself, with the cat that says it. */
function Lead({ pose, over, headline, detail }: { pose: Pose; over: boolean; headline: string; detail: string }) {
  return (
    <section className="-mx-4 mb-1 flex items-end gap-2 border-b border-margin px-4 pt-1">
      <div className="min-w-0 flex-1 pb-3">
        <h2 className={cx("text-title font-semibold text-balance min-[360px]:text-lead", over && "text-coral")}>{headline}</h2>
        <p className="mt-1 text-small text-balance text-muted money">{detail}</p>
      </div>
      {/* Its picture has a little air under the feet. */}
      <Cat pose={pose} size={96} className="-mr-1.5 -mb-1" />
    </section>
  )
}

/** The day of this month the notebook begins, or the 1st. */
const begins = (data: Data, month: string) => {
  const { first } = bookOf(data.entries)
  return first && monthOf(first) === month ? dayOf(first) : 1
}

/** This month: where it's heading in one sentence, then what to do about it. */
function Now({ data, facts }: { data: Data; facts: Facts }) {
  const { now, plan, forecast, today, month } = facts
  const said = verdict(facts)
  const { top, more } = useMemo(() => shortlist(advise(facts, data.votes, Date.now()), today), [facts, data.votes, today]) // eslint-disable-line react-hooks/purity
  const vote = (card: Advice, value: 1 | -1) => {
    const before = data.votes?.find((v) => v.id === card.id)
    change((d) => withVote(d, { id: card.id, kind: card.kind, vote: value, at: Date.now(), features: {} }))
    if (value < 0)
      say(
        "Got it. You'll see less of this.",
        undo(() => change((d) => (before ? withVote(d, { ...before, at: Date.now() }) : withoutVote(d, card.id, Date.now()))))
      )
  }
  return (
    <>
      <Lead pose={said.tone === "over" ? "reassurance" : "thinking"} over={said.tone === "over"} headline={said.headline} detail={said.detail} />
      {/* The one thing worth doing comes before the figures it's drawn from. The rest of the advice waits after them. */}
      {top.length > 0 && <AdviceCards top={top.slice(0, 1)} more={[]} today={today} votes={data.votes} onVote={vote} />}
      {/* Asked standing in a shop, so it's on the first screen. */}
      <AskTally facts={facts} />
      <Card>
        <PaceChart month={month} daily={now.daily} day={dayOf(today)} budget={plan?.available ?? null} forecast={said.ahead ? forecast : null} from={begins(data, month)} />
        <InOut month={now} going />
      </Card>
      {(top.length > 1 || more.length > 0) && <AdviceCards top={top.slice(1)} more={more} today={today} votes={data.votes} onVote={vote} />}
    </>
  )
}

/** A finished month: how it ended. Advice is only for days still ahead. */
function Then({ data, month, today }: { data: Data; month: MonthBook; today: string }) {
  const plan = budgetPlan(data, month.key, today)
  if (!month.spends.length && !month.incomes.length && !month.saved && !month.paid)
    return (
      <Card className="flex items-center gap-3">
        <Cat pose="resting" size={96} className="-ml-2" />
        <p className="text-row text-muted">Nothing was logged in {monthName(month.key)}.</p>
      </Card>
    )
  const over = !!plan && plan.left < 0
  // Forgotten days can only have cost something, so a month with a gap isn't said to have ended under.
  const blank = plan?.blank.days ?? 0
  return (
    <>
      <Lead
        pose={over ? "reassurance" : plan && !blank ? "celebration" : "thinking"}
        over={over}
        headline={!plan ? `${pesos(month.spent)} spent` : blank ? `${pesos(month.spent)} written down` : `Finished ${pesos(Math.abs(plan.left))} ${over ? "over" : "under"}`}
        detail={
          !plan
            ? `About ${pesos(month.spent / daysKept(bookOf(data.entries), month.key, today))} a day.`
            : `${blank ? "Of" : `${pesos(month.spent)} of`} ${pesos(plan.available)}.${blank ? ` ${blank} days are blank, so ${monthName(month.key)} may have cost more.` : ""}`
        }
      />
      <Card>
        <PaceChart month={month.key} daily={month.daily} day={month.days} budget={plan?.available ?? null} forecast={null} from={begins(data, month.key)} />
        <InOut month={month} going={blank > 0} />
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

function Where({ month, facts }: { month: MonthBook; facts: Facts | null }) {
  const gaps = useMemo(() => new Map((facts ? againstUsual(facts) : []).map((c) => [c.category, c.spent - c.usual])), [facts])
  const rows = useCategories()
    .all.map((c) => ({ ...c, total: spentOn(month, c.key) }))
    .filter((r) => r.total !== 0)
    .sort((a, b) => b.total - a.total)
  // Beside a share of the month, the bar is that share of its track. Beside "above usual" there's no whole to fill, so it
  // has no track and only says which category is bigger.
  const compared = gaps.size > 0
  const above = rows.map((r) => Math.max(0, r.total))
  const full = Math.max(1, compared ? Math.max(...above) : above.reduce((n, x) => n + x, 0))
  return (
    <Card>
      <CardTitle>Where it went</CardTitle>
      {rows.map(({ key: category, name, art, total }) => {
        const gap = gaps.get(category) ?? 0
        return (
          <RowButton key={category} onClick={() => openSheet({ kind: "search", category, text: `${monthName(month.key).toLowerCase()} ${month.key.slice(0, 4)}` })} className="min-h-12 py-1">
            <CategoryArt category={category} size={34} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="max-w-full truncate">{name}</span>
                <span className="shrink-0 font-medium money">{pesos(total)}</span>
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2">
                <span className={cx("h-1.5 min-w-16 flex-1 overflow-hidden rounded-full", !compared && "bg-track")}>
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
      {month.paid > 0 && <p className="pt-1 text-small text-muted money">{pesos(month.paid)} more was paid from savings, so it isn't counted here.</p>}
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
  const categories = useCategories()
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
        {tapped ? `${nameOf(picked, now)}: ${pesos(shown.income)} in, ${pesos(shown.spent)} spent` : (compare(book, known, month, today, categories) ?? "Tap a month for its figures")}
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
function compare(book: Book, known: MonthBook[], month: string, today: string, categories: Categories): string | null {
  const before = known.findLast((m) => m.key < month)
  const current = month === monthOf(today)
  if (!before || (current && book.first && book.first > `${before.key}-07`)) return null
  const upTo = (m: MonthBook) => (current ? m.daily.slice(0, dayOf(today)).reduce((n, x) => n + x, 0) : m.spent)
  const gap = upTo(monthBook(book, month)) - upTo(before)
  const same = Math.abs(gap) < 20000
  const by = `${monthName(month)} is ${same ? "about the same as" : `${pesos(Math.abs(gap))} ${gap >= 0 ? "above" : "below"}`} ${monthName(before.key)}`
  if (current) return `${by} by this day of the month`
  // What moved most says more than the difference, which can hide a month that was nothing like the one before.
  const shown = monthBook(book, month)
  const moved = categories.all
    .map(({ key, name, own }) => ({ name: own ? name : name.toLowerCase(), by: spentOn(shown, key) - spentOn(before, key) }))
    .filter((c) => Math.abs(c.by) >= 20000)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    .slice(0, 2)
  return moved.length ? `${by}. ${moved.map((c, i) => `${i ? c.name : `${capitalize(c.name)} is`} ${pesos(Math.abs(c.by))} ${c.by > 0 ? "more" : "less"}`).join(", ")}.` : by
}
