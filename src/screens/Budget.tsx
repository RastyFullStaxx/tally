import { useMemo } from "react"

import { useMonth } from "@/app/useMonth"
import { Cat } from "@/components/Cat"
import { Art, artColor } from "@/components/category"
import { DateTile } from "@/components/DateTile"
import { HistoryIcon, PeopleIcon, PlusIcon, RightIcon } from "@/components/icons"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Bar } from "@/components/ui/Bar"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle, RowButton } from "@/components/ui/Card"
import { Hero } from "@/components/ui/Hero"
import { factsOf, type Facts } from "@/lib/advice/facts"
import { savingPace } from "@/lib/advice/rules"
import { dueIn, dueThisMonth, maybeBills } from "@/lib/bills"
import { total } from "@/lib/book"
import { budgetFor, budgetPlan, carryable, fromTomorrow, leftFrom, type BudgetPlan, type LimitRow } from "@/lib/budget"
import { cx } from "@/lib/cx"
import { dayOf, daysBetween, daysIn, monthName, shiftMonth, shortDate } from "@/lib/dates"
import { capitalize, count, formatPeso, formatPesoWhole as pesos, roundDown } from "@/lib/format"
import { addEntries, newEntry, withBill, withCarry } from "@/lib/ledger"
import type { Data } from "@/lib/model"
import { change, useCategories } from "@/store/notebook"
import { hush, openSheet, say, writeLine } from "@/store/ui"

/** What's free to spend, then what it's held to. One month ahead can be planned; the ones behind say how they ended. */
export function Budget({ data, today }: { data: Data; today: string }) {
  const { month, turn, current, header } = useMonth(today, 1)
  const facts = useMemo(() => factsOf(data, today), [data, today])
  const plan = current ? facts.plan : budgetPlan(data, month, today)
  const closing = current ? leftToDecide(data, month) : null
  const early = dayOf(today) <= 10

  return (
    <div className="overflow-x-clip pb-28">
      <ScreenHeader {...header} />
      <div key={month} className={cx("flex flex-col gap-3 px-4", turn)}>
        {month > facts.month ? (
          <Next facts={facts} month={month} plan={plan} />
        ) : (
          <>
            {closing && early && <CloseMonth month={month} {...closing} early />}
            {plan ? <Left plan={plan} current={current} /> : <NoBudget facts={facts} month={month} current={current} />}
            {closing && !early && <CloseMonth month={month} {...closing} early={false} />}
            {plan && plan.limits.length > 0 && <Limits plan={plan} current={current} />}
            {plan && !plan.limits.length && current && (
              <RowButton onClick={() => openSheet({ kind: "budget", month })} className="mx-0 w-full px-4 text-muted">
                <PlusIcon className="size-5 text-gold" />
                <span className="flex-1">Give a category its own limit</span>
              </RowButton>
            )}
          </>
        )}
        {current && (
          <>
            <ComingUp facts={facts} />
            <Owed facts={facts} />
            <Savings facts={facts} cat={!!plan && !(closing && early)} />
            <InHand facts={facts} />
          </>
        )}
      </div>
    </div>
  )
}

/** What the last month left behind, and how much of it can move, while that's still yours to decide. Null when there's nothing to ask. */
function leftToDecide(data: Data, month: string): { left: number; moves: number } | null {
  const left = leftFrom(data, month)
  const budget = budgetFor(data, month)
  if (left === null || !budget || Math.abs(left) < 10000 || data.carry?.auto || data.carry?.months?.[month]) return null
  return { left, moves: Math.abs(carryable(left, budget.amount)) }
}

/** What to do with it: a card in the first days, then a quiet line until answered. */
function CloseMonth({ month, left, moves, early }: { month: string; left: number; moves: number; early: boolean }) {
  const before = monthName(shiftMonth(month, -1))
  const name = monthName(month)
  const answer = (what: "carry" | "fresh", auto = false) => change((d) => withCarry(d, { auto: auto || !!d.carry?.auto, months: { ...d.carry?.months, [month]: what } }, Date.now()))
  const carry = () => {
    answer("carry")
    say(`${pesos(moves)} ${left > 0 ? "added to" : "taken from"} ${name}.`, {
      label: "Do it every month",
      run: () => {
        answer("carry", true)
        hush()
      },
    })
  }
  const save = () => {
    change((d) => addEntries(d, [newEntry({ amount: left, income: false, note: `left from ${before}`, category: "savings" }, `${month}-01`, crypto.randomUUID(), Date.now())]))
    answer("fresh")
    say(`${pesos(left)} moved to savings.`)
  }
  if (!early)
    return (
      <RowButton onClick={carry} className="mx-0 w-full px-4 text-muted">
        <HistoryIcon className="size-5 text-gold" />
        <span className="flex-1">{left > 0 ? `Carry over ${pesos(moves)} left from ${before}` : `Take back ${pesos(moves)} overspent in ${before}`}</span>
      </RowButton>
    )
  return (
    <Card className="animate-rise">
      <div className="flex items-center gap-3">
        <Cat pose={left > 0 ? "celebration" : "reassurance"} size={84} className="-my-1 -ml-2" />
        <div className="min-w-0 flex-1">
          <h2 className="text-body font-semibold">
            {before} closed {pesos(Math.abs(left))} {left > 0 ? "under" : "over"}
          </h2>
          <p className="text-small text-muted">{left > 0 ? "Where should it go?" : `You can take it from ${name}, or let it go.`}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="small" onClick={carry}>
          {left > 0 ? (moves < left ? `Carry over ${pesos(moves)}` : "Carry it over") : moves < -left ? `Take ${pesos(moves)} from ${name}` : `Take it from ${name}`}
        </Button>
        {left > 0 && (
          <Button kind="quiet" size="small" onClick={save}>
            Save it
          </Button>
        )}
        <Button kind="quiet" size="small" onClick={() => answer("fresh")}>
          Start fresh
        </Button>
      </div>
    </Card>
  )
}

/** The month in one figure, on the page itself. It leads with what's really free: the bills to come are already out of it. */
function Left({ plan, current }: { plan: BudgetPlan; current: boolean }) {
  const { left, due, spent, available, carried } = plan
  const over = left < 0
  const before = monthName(shiftMonth(plan.month, -1))
  const ahead = plan.pace - spent
  const next = fromTomorrow(plan)
  const each = next ?? Math.max(0, left - due)
  const state =
    over || !current
      ? `${pesos(spent)} spent of ${pesos(available)}`
      : !due
        ? `of ${pesos(available)}`
        : `${pesos(left)} left of ${pesos(available)}, ${due > left ? `and ${pesos(due)} of bills to come` : `${pesos(due)} of it for bills`}`
  return (
    <section className="mb-2 pt-1.5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0">
          <Hero room="66vw" className={over ? "text-coral" : undefined}>
            {pesos(over ? -left : current ? Math.max(0, left - due) : left)}
          </Hero>
          <span className="block text-row">{over ? "over budget" : current ? "free to spend" : "left at the end"}</span>
        </h2>
        {current ? (
          <Button kind="plain" size="small" onClick={() => openSheet({ kind: "budget", month: plan.month })} className="-mr-2">
            Edit
          </Button>
        ) : (
          <Cat pose={over ? "reassurance" : "celebration"} size={96} className="-mb-9" />
        )}
      </div>
      <p className="text-small text-muted money">{state}</p>
      {carried !== 0 && (
        <p className="text-small text-muted money">
          {carried > 0 ? `${pesos(plan.amount)} + ${pesos(carried)} from ${before}` : `${pesos(plan.amount)} less ${pesos(-carried)} overspent in ${before}`}
        </p>
      )}
      <div className="mt-3 mb-3">
        <Bar thick label="Spent of the budget" text={`${pesos(spent)} spent of ${pesos(available)}`} value={spent} max={available} ahead={due} mark={current ? plan.pace : undefined} />
      </div>
      {current && !over && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1.5 text-small money">
          <Fact label={next === null ? "For today" : "From tomorrow"} value={each > 0 ? `${pesos(roundDown(each))}${next === null ? "" : " a day"}` : "Nothing to spare"} />
          <Fact label="Days to go" value={String(plan.daysLeft)} />
          {Math.abs(ahead) >= available * 0.02 && <Fact label={ahead >= 0 ? "Below even pace" : "Above even pace"} value={pesos(Math.abs(ahead))} />}
        </dl>
      )}
      {current && over && <p className="text-small text-muted money">{`${count(plan.daysLeft, "day")} to go${due ? `, and ${pesos(due)} in bills` : ""}`}</p>}
    </section>
  )
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex-[1_0_5rem]">
    <dt className="text-faint">{label}</dt>
    <dd className="text-row font-medium">{value}</dd>
  </div>
)

/** Next month before it starts: the budget it will open with, what its bills already take, and what that leaves a day. */
function Next({ facts, month, plan }: { facts: Facts; month: string; plan: BudgetPlan | null }) {
  const due = dueIn(facts.bills, month)
  const bills = total(due)
  const name = monthName(month)
  const each = plan ? (plan.amount - bills) / daysIn(month) : 0
  return (
    <>
      <section className="mb-2 flex items-end justify-between gap-3 pt-1.5">
        <div className="min-w-0 flex-1">
          {plan ? (
            <>
              <h2>
                <Hero room="62vw">{pesos(plan.amount)}</Hero>
                <span className="block text-row">to spend in {name}</span>
              </h2>
              <p className="text-small text-muted money">
                {!bills
                  ? `${pesos(roundDown(each))} a day.`
                  : each > 0
                    ? `Bills take ${pesos(bills)} of it. That leaves ${pesos(roundDown(each))} a day.`
                    : `The bills Tally knows of come to ${pesos(bills)}.`}
                {facts.data.carry?.auto && ` What ${monthName(facts.month)} leaves is added on the 1st.`}
              </p>
            </>
          ) : (
            <>
              <h2 className="text-body font-semibold">Give {name} a budget</h2>
              <p className="text-small text-muted">Set it now, and the month starts ready.</p>
            </>
          )}
          <Button kind={plan ? "soft" : "primary"} size="small" className="mt-3" onClick={() => openSheet({ kind: "budget", month })}>
            {plan ? `Change ${name}'s budget` : "Set a budget"}
          </Button>
        </div>
        <Cat pose="planning" size={104} className="-mr-1" />
      </section>
      {due.length > 0 && (
        <Card>
          <CardTitle>{pesos(bills)} in bills</CardTitle>
          <ul>
            {due.map(({ bill, date, amount }) => (
              <li key={bill.source + bill.key + date} className="flex min-h-12 items-center gap-3 text-row">
                <DateTile date={date} />
                <span className="min-w-0 flex-1 truncate">{capitalize(bill.name)}</span>
                <span className="font-medium money">{pesos(amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}

function NoBudget({ facts, month, current }: { facts: Facts; month: string; current: boolean }) {
  const spent = facts.book.months.get(month)?.spent ?? 0
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Cat pose="planning" size={112} className="-ml-3" />
        <div className="min-w-0 flex-1">
          <h2 className="text-body font-semibold">{current ? `Give ${monthName(month)} a budget` : "No budget that month"}</h2>
          <p className="text-small text-muted">{current ? "One number for the month. Tally works out each day from it." : `${pesos(spent)} was spent.`}</p>
          {current && (
            <Button size="small" className="mt-2.5" onClick={() => openSheet({ kind: "budget", month })}>
              Set a budget
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}

function LimitLine({ row, pace, onOpen }: { row: LimitRow; pace?: number; onOpen: () => void }) {
  const over = row.left < 0
  const category = useCategories().get(row.category ?? "other")
  const name = row.category ? category.name : "Everything else"
  return (
    <RowButton onClick={onOpen} className="min-h-13 py-1.5">
      <Art art={category.art} size={34} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="min-w-0 truncate font-medium">{name}</span>
          <span className="money">
            <span className={cx("font-medium", over && "text-coral")}>{pesos(Math.abs(row.left))}</span>
            <span className="text-small text-faint">
              {" "}
              {over ? "over" : "left"}
              <span className="max-[359px]:hidden">
                {over ? "" : " of"} {pesos(row.limit)}
              </span>
            </span>
          </span>
        </span>
        <span className="mt-1.5 block">
          <Bar
            label={name}
            text={`${pesos(row.spent)} of ${pesos(row.limit)}`}
            value={row.spent}
            max={row.limit}
            mark={pace === undefined ? undefined : row.limit * pace}
            color={row.category ? artColor(category.art) : undefined}
          />
        </span>
      </span>
    </RowButton>
  )
}

function Limits({ plan, current }: { plan: BudgetPlan; current: boolean }) {
  const { get } = useCategories()
  // What needs a look comes first: over, then the least left for its size. Everything else closes the list.
  const rows = [...plan.limits].sort((a, b) => Number(!a.category) - Number(!b.category) || a.left / Math.max(a.limit, 1) - b.left / Math.max(b.limit, 1))
  const when = `${monthName(plan.month).toLowerCase()} ${plan.month.slice(0, 4)}`
  // Bills aren't spread over a month, so a row that can hold them has no even pace to show.
  const steady = (row: LimitRow) => row.category !== null && get(row.category).base !== "bills"
  return (
    <Card>
      <CardTitle>Limits</CardTitle>
      {rows.map((row) => (
        <LimitLine
          key={row.category ?? "rest"}
          row={row}
          pace={current && steady(row) ? plan.day / plan.days : undefined}
          onOpen={() => openSheet({ kind: "search", text: when, category: row.category ?? undefined })}
        />
      ))}
    </Card>
  )
}

function ComingUp({ facts }: { facts: Facts }) {
  const { data, due, today, bills } = facts
  const asked = maybeBills(data, today)
  const waiting = total(dueThisMonth(asked, today))
  // Four at most. With more than that, a line for the rest takes the room of the fourth.
  const shown = due.slice(0, due.length > 4 ? 3 : 4)
  const answer = (key: string, decision: "bill" | "not") => change((d) => withBill(d, key, decision, Date.now()))
  return (
    <Card>
      <CardTitle
        action={
          <Button kind="plain" size="small" onClick={() => openSheet(bills.length ? { kind: "bills" } : { kind: "bills", add: true })}>
            {bills.length ? "All bills" : "Add a bill"}
          </Button>
        }
      >
        Bills to come
      </CardTitle>
      {shown.map(({ bill, date, amount }) => {
        // A missed payment is listed under today, and the same bill may come again later this month.
        const late = bill.late && date === today
        const away = daysBetween(today, date)
        const when = late ? `Expected ${shortDate(bill.due)}` : away === 0 ? "Today" : away === 1 ? "Tomorrow" : null
        return (
          <RowButton key={`${bill.key}${date}`} onClick={() => writeLine(`${bill.name.toLowerCase()} ${Math.round(amount / 100)}`)} className="min-h-12">
            <DateTile date={late ? bill.due : date} late={late} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3">
              <span className="min-w-0 flex-[1_1_4rem]">
                <span className="block truncate">{capitalize(bill.name)}</span>
                {when && <span className={cx("block text-small", late ? "text-coral" : "text-faint")}>{when}</span>}
              </span>
              <span className="font-medium money">{pesos(amount)}</span>
              <span className="text-small font-medium text-gold">Log it</span>
            </span>
          </RowButton>
        )
      })}
      {due.length > shown.length && (
        <p className="pt-1.5 text-small text-faint money">
          And {due.length - shown.length} more this month, {pesos(total(due.slice(shown.length)))}
        </p>
      )}
      {!due.length && (bills.length > 0 || !asked.length) && (
        <p className="pb-1 text-small text-muted">
          {!bills.length ? "Tally spots bills after a few payments, or you can add them yourself." : asked.length ? "Nothing more that you've confirmed." : "Nothing more this month."}
        </p>
      )}
      {asked.length > 0 && (
        <div className="mt-2 rounded-control bg-press px-3 py-2">
          <p className="text-small text-muted money">
            {asked.length === 1 ? "Is this a regular bill?" : "Are these regular bills?"}
            {waiting > 0 && ` About ${pesos(waiting)} is still to come this month.`}
          </p>
          {asked.map((b) => (
            <div key={b.key} className="flex min-h-12 items-center gap-x-2">
              <p className="min-w-0 flex-1 text-row">
                {capitalize(b.name)} <span className="text-small whitespace-nowrap text-faint money">about {pesos(b.amount)}</span>
              </p>
              <Button kind="soft" size="small" aria-label={`Yes, ${capitalize(b.name)} is a bill`} onClick={() => answer(b.key, "bill")}>
                Yes
              </Button>
              <Button kind="quiet" size="small" aria-label={`No, ${capitalize(b.name)} isn't a bill`} onClick={() => answer(b.key, "not")}>
                No
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

/** Who has your money, then whose you have. The rows under each title add up to it. */
function Owed({ facts }: { facts: Facts }) {
  const sides = [
    { title: "to get back", says: "owes you", people: facts.people.filter((p) => p.balance > 0) },
    { title: "you owe", says: "you owe", people: facts.people.filter((p) => p.balance < 0) },
  ].filter((side) => side.people.length)
  if (!sides.length) return null
  return (
    <Card>
      {sides.map(({ title, says, people }, i) => (
        <div key={title} className={i ? "mt-2 border-t border-rule pt-3" : undefined}>
          <CardTitle>
            <span className="money">{pesos(Math.abs(people.reduce((n, p) => n + p.balance, 0)))}</span> {title}
          </CardTitle>
          {people.map((p) => (
            <RowButton key={p.key} onClick={() => openSheet({ kind: "person", who: p.key })}>
              <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-chip bg-press text-small font-semibold text-muted">
                {p.name ? [...p.name][0].toUpperCase() : <PeopleIcon className="size-4.5" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3">
                <span className="min-w-0 flex-[1_1_4rem] truncate">{p.name || "The others"}</span>
                <span className="sr-only">{says}</span>
                <span className="font-medium money">{pesos(Math.abs(p.balance))}</span>
              </span>
              <RightIcon className="size-4 shrink-0 text-faint" />
            </RowButton>
          ))}
        </div>
      ))}
    </Card>
  )
}

/** `cat`: whether this card may show one. A screen has one cat, and a month that just closed has it first. */
function Savings({ facts, cat }: { facts: Facts; cat: boolean }) {
  const { savings, now } = facts
  const goal = facts.data.goal
  const saved = Math.max(0, savings.amount)
  const pace = savingPace(facts)
  const months = goal && pace > 0 ? Math.ceil((goal.amount - saved) / pace) : 0
  const done = goal && saved >= goal.amount
  return (
    <Card>
      <div className="flex items-center gap-3">
        {cat && <Cat pose={done ? "celebration" : "saving"} size={92} className="-my-1 -ml-2" />}
        <div className="min-w-0 flex-1">
          <CardTitle
            action={
              <Button kind="plain" size="small" onClick={() => openSheet({ kind: "goal" })}>
                {goal ? "Edit goal" : "Set a goal"}
              </Button>
            }
          >
            {goal ? <span className="line-clamp-1">{goal.name}</span> : "Savings"}
          </CardTitle>
          <p className="text-title font-semibold money">
            {pesos(saved)}
            {goal && <span className="text-small font-normal text-faint"> of {pesos(goal.amount)}</span>}
          </p>
          {goal && (
            <div className="my-2">
              <Bar label={goal.name} text={`${pesos(saved)} of ${pesos(goal.amount)}`} value={Math.min(saved, goal.amount)} max={goal.amount} color="var(--lime)" />
            </div>
          )}
          <p className="text-small text-muted">
            {done
              ? "You made it."
              : goal && months > 0 && months <= 60
                ? `At your pace, ${monthName(shiftMonth(facts.month, months))} ${shiftMonth(facts.month, months).slice(0, 4)}`
                : now.saved > 0
                  ? `${pesos(now.saved)} added this month`
                  : "Type save 500 to put some aside"}
          </p>
        </div>
      </div>
    </Card>
  )
}

/** What's in your pocket and accounts, once you've said so. Never asked for: it's an offer. */
function InHand({ facts }: { facts: Facts }) {
  const { cash } = facts
  return (
    <Card className="py-1.5">
      <RowButton onClick={() => writeLine(cash.known ? `balance ${Math.max(0, Math.round(cash.amount / 100))}` : "balance ")}>
        <span className="min-w-0 flex-1">
          <span className="block">In hand</span>
          <span className="block text-small text-faint">{cash.known ? `Counted from ${shortDate(cash.since!)}. Tap to correct it` : "Type balance and what you have, and Tally keeps count"}</span>
        </span>
        {cash.known ? <span className={cx("text-body font-medium money", cash.amount < 0 && "text-coral")}>{formatPeso(cash.amount)}</span> : <RightIcon className="size-5 text-faint" />}
      </RowButton>
    </Card>
  )
}
