import { useMemo, useState } from "react"

import { Cat } from "@/components/Cat"
import { CategoryArt } from "@/components/category"
import { HistoryIcon, PeopleIcon, PlusIcon, RightIcon } from "@/components/icons"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Bar } from "@/components/ui/Bar"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle, RowButton } from "@/components/ui/Card"
import { Hero } from "@/components/ui/Hero"
import { factsOf, type Facts } from "@/lib/advice/facts"
import { savingPace } from "@/lib/advice/rules"
import { maybeBills } from "@/lib/bills"
import { budgetFor, budgetPlan, carryable, leftFrom, type BudgetPlan, type LimitRow } from "@/lib/budget"
import { cx } from "@/lib/cx"
import { dayLabel, dayOf, daysBetween, monthName, monthOf, shiftMonth, shortDate } from "@/lib/dates"
import { capitalize, count, formatPeso, formatPesoWhole as pesos, roundDown } from "@/lib/format"
import { addEntries, newEntry, withBill, withCarry } from "@/lib/ledger"
import { CATEGORIES, type Data } from "@/lib/model"
import { change } from "@/store/notebook"
import { hush, openSheet, say, writeLine } from "@/store/ui"

export function Budget({ data, today }: { data: Data; today: string }) {
  const thisMonth = monthOf(today)
  const [picked, setPicked] = useState(thisMonth)
  const month = picked > thisMonth ? thisMonth : picked
  const current = month === thisMonth
  const facts = useMemo(() => factsOf(data, today), [data, today])
  const plan = current ? facts.plan : budgetPlan(data, month, today)

  return (
    <div className="pb-28">
      <ScreenHeader
        over={month.slice(0, 4)}
        title={<h1 className="text-title font-semibold">{monthName(month)}</h1>}
        previous={{ label: "Previous month", go: () => setPicked(shiftMonth(month, -1)) }}
        next={{ label: "Next month", go: current ? null : () => setPicked(shiftMonth(month, 1)) }}
        home={current ? null : { label: "This month", go: () => setPicked(thisMonth) }}
      />
      <div className="flex flex-col gap-3 px-4">
        {current && <CloseMonth data={data} month={month} early={dayOf(today) <= 10} />}
        {plan ? <Left plan={plan} current={current} /> : <NoBudget facts={facts} month={month} current={current} />}
        {plan && plan.limits.length > 0 && <Limits plan={plan} current={current} />}
        {plan && !plan.limits.length && current && (
          <RowButton onClick={() => openSheet({ kind: "budget", month })} className="mx-0 w-full px-4 text-muted">
            <PlusIcon className="size-5 text-gold" />
            <span className="flex-1">Give a category its own limit</span>
          </RowButton>
        )}
        {current && (
          <>
            <ComingUp facts={facts} />
            <Owed facts={facts} />
            <Savings facts={facts} />
            <InHand facts={facts} />
          </>
        )}
      </div>
    </div>
  )
}

/** What the last month left behind, and what to do with it: a card in the first days, then a quiet line until answered. */
function CloseMonth({ data, month, early }: { data: Data; month: string; early: boolean }) {
  const left = leftFrom(data, month)
  const budget = budgetFor(data, month)
  if (left === null || !budget || Math.abs(left) < 10000 || data.carry?.auto || data.carry?.months?.[month]) return null
  const moves = Math.abs(carryable(left, budget.amount))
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

function Left({ plan, current }: { plan: BudgetPlan; current: boolean }) {
  const over = plan.left < 0
  const before = monthName(shiftMonth(plan.month, -1))
  const ahead = plan.pace - plan.spent
  return (
    <Card>
      <CardTitle
        action={
          current && (
            <Button kind="plain" size="small" onClick={() => openSheet({ kind: "budget", month: plan.month })}>
              Edit
            </Button>
          )
        }
      >
        {over ? "Over budget" : current ? "Left to spend" : "Left at the end"}
      </CardTitle>
      <Hero className={over ? "text-coral" : undefined}>{pesos(Math.abs(plan.left))}</Hero>
      <p className="text-small text-muted money">
        {over ? `${pesos(plan.spent)} spent of` : "of"} {pesos(plan.amount)}
        {plan.carried !== 0 && (
          <span className={plan.carried > 0 ? "text-mint" : "text-coral"}>
            {" "}
            {plan.carried > 0 ? "+" : "-"} {pesos(Math.abs(plan.carried))} from {before}
          </span>
        )}
      </p>
      <div className="mt-3 mb-2.5">
        <Bar
          thick
          label="Spent of the budget"
          text={`${pesos(plan.spent)} spent of ${pesos(plan.available)}`}
          value={plan.spent}
          max={plan.available}
          ahead={plan.due}
          mark={current ? plan.pace : undefined}
        />
      </div>
      {current && !over ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-small money">
          <Fact label="A day from today" value={plan.perDay > 0 ? pesos(roundDown(plan.perDay)) : "Nothing to spare"} />
          <Fact label="Days to go" value={String(plan.daysLeft)} />
          <Fact label="Kept for bills" value={pesos(plan.due)} />
          <Fact label={ahead >= 0 ? "Below an even pace" : "Above an even pace"} value={pesos(Math.abs(ahead))} />
        </dl>
      ) : (
        <p className="text-small text-muted money">{current ? `${count(plan.daysLeft, "day")} to go${plan.due ? `, and ${pesos(plan.due)} in bills` : ""}` : `${pesos(plan.spent)} spent`}</p>
      )}
    </Card>
  )
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-2">
    <dt className="text-faint">{label}</dt>
    <dd className="font-medium">{value}</dd>
  </div>
)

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
  const name = row.category ? CATEGORIES[row.category] : "Everything else"
  return (
    <RowButton onClick={onOpen} className="min-h-15 py-1.5">
      {row.category ? <CategoryArt category={row.category} size={36} /> : <span aria-hidden className="size-9 shrink-0 rounded-control bg-track" />}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="min-w-0 truncate font-medium">{name}</span>
          <span className={cx("font-medium money", over && "text-coral")}>
            {pesos(Math.abs(row.left))} <span className={cx("text-small font-normal", !over && "text-faint")}>{over ? "over" : "left"}</span>
          </span>
        </span>
        <span className="my-1.5 block">
          <Bar
            label={name}
            text={`${pesos(row.spent)} of ${pesos(row.limit)}`}
            value={row.spent}
            max={row.limit}
            mark={pace === undefined ? undefined : row.limit * pace}
            color={row.category ? `var(--cat-${row.category})` : undefined}
          />
        </span>
        <span className="block text-small text-faint money">
          {pesos(row.spent)} of {pesos(row.limit)}
        </span>
      </span>
    </RowButton>
  )
}

function Limits({ plan, current }: { plan: BudgetPlan; current: boolean }) {
  // What needs a look comes first: over, then the least left for its size. Everything else closes the list.
  const rows = [...plan.limits].sort((a, b) => Number(!a.category) - Number(!b.category) || a.left / Math.max(a.limit, 1) - b.left / Math.max(b.limit, 1))
  const when = `${monthName(plan.month).toLowerCase()} ${plan.month.slice(0, 4)}`
  return (
    <Card>
      <CardTitle>Limits</CardTitle>
      {rows.map((row) => (
        <LimitLine
          key={row.category ?? "rest"}
          row={row}
          pace={current ? plan.day / plan.days : undefined}
          onOpen={() => openSheet({ kind: "search", text: row.category ? `${row.category} ${when}` : when })}
        />
      ))}
    </Card>
  )
}

function ComingUp({ facts }: { facts: Facts }) {
  const { data, due, today, bills } = facts
  const [asked] = maybeBills(data, today)
  const answer = (decision: "bill" | "not") => change((d) => withBill(d, asked.key, decision, Date.now()))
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
      {due.slice(0, 4).map(({ bill, date, amount }) => {
        // A missed payment is listed under today, and the same bill may come again later this month.
        const late = bill.late && date === today
        const away = daysBetween(today, date)
        return (
          <RowButton key={`${bill.key}${date}`} onClick={() => writeLine(`${bill.name.toLowerCase()} ${Math.round(amount / 100)}`)}>
            <span className="min-w-0 flex-[1_1_6rem] truncate">{capitalize(bill.name)}</span>
            <span className={cx("shrink-0 text-small", late ? "text-coral" : "text-faint")}>
              {late ? `Expected ${shortDate(bill.due)}` : away === 0 ? "Today" : away === 1 ? "Tomorrow" : dayLabel(date)}
            </span>
            <span className="min-w-20 text-right font-medium money">{pesos(amount)}</span>
            <span className="sr-only">Log it</span>
          </RowButton>
        )
      })}
      {due.length > 4 && <p className="py-1 text-small text-faint">And {count(due.length - 4, "more", "more")} this month</p>}
      {!due.length && <p className="pb-1 text-small text-muted">{bills.length ? "Nothing more this month." : "Tally spots bills after a few payments, or you can add them yourself."}</p>}
      {asked && (
        <div className="mt-2 rounded-control bg-press px-3 py-2.5">
          <p className="text-small">
            Is {capitalize(asked.name)} a regular bill? <span className="text-muted money">About {pesos(asked.amount)}.</span>
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="small" onClick={() => answer("bill")}>
              Yes
            </Button>
            <Button kind="quiet" size="small" onClick={() => answer("not")}>
              No
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

function Owed({ facts }: { facts: Facts }) {
  if (!facts.people.length) return null
  const toYou = facts.people.filter((p) => p.balance > 0).reduce((n, p) => n + p.balance, 0)
  return (
    <Card>
      <CardTitle>{toYou > 0 ? `${pesos(toYou)} to get back` : "Between you and others"}</CardTitle>
      {facts.people.slice(0, 5).map((p) => (
        <RowButton key={p.key} onClick={() => openSheet({ kind: "person", who: p.key })}>
          <PeopleIcon className="size-5 shrink-0 text-faint" />
          <span className="min-w-0 flex-[1_1_6rem] truncate">{p.name || "The others"}</span>
          <span className="shrink-0 text-small text-faint">{p.balance > 0 ? "owes you" : "you owe"}</span>
          <span className="min-w-20 text-right font-medium money">{pesos(Math.abs(p.balance))}</span>
        </RowButton>
      ))}
    </Card>
  )
}

function Savings({ facts }: { facts: Facts }) {
  const { savings, now } = facts
  const goal = facts.data.goal
  const saved = Math.max(0, savings.amount)
  const pace = savingPace(facts)
  const months = goal && pace > 0 ? Math.ceil((goal.amount - saved) / pace) : 0
  const done = goal && saved >= goal.amount
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Cat pose={done ? "celebration" : "saving"} size={92} className="-my-1 -ml-2" />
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
