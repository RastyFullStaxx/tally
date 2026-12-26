import { useMemo } from "react"

import { useMonth } from "@/app/useMonth"
import { Cat } from "@/components/Cat"
import { Art, artColor } from "@/components/category"
import { DateTile } from "@/components/DateTile"
import { GoalRow } from "@/components/GoalRow"
import { RightIcon } from "@/components/icons"
import { HistoryIcon, PeopleIcon, PlusIcon } from "@/components/icons-more"
import { ScreenHeader } from "@/components/ScreenHeader"
import { Bar } from "@/components/ui/Bar"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle, RowButton } from "@/components/ui/Card"
import { Hero } from "@/components/ui/Hero"
import { payLine } from "@/lib/advice/card"
import { factsOf, type Facts } from "@/lib/advice/facts"
import { billId, billWord, comingBills, maybeBills } from "@/lib/bills"
import { dueIn } from "@/lib/bills-ahead"
import { blankDays, total } from "@/lib/book"
import { budgetFor, budgetPlan, carryable, fromTomorrow, type BudgetPlan, type LimitRow } from "@/lib/budget"
import { leftFrom } from "@/lib/set-budget"
import { cx } from "@/lib/cx"
import { dayOf, daysBetween, daysIn, localDate, monthName, shiftMonth, shortDate } from "@/lib/dates"
import { capitalize, count, formatPeso, formatPesoWhole as pesos, roundDown } from "@/lib/format"
import { addEntries, newEntry, removeEntries } from "@/lib/ledger"
import { withBill, withCarry } from "@/lib/changes"
import type { Data, Entry } from "@/lib/model"
import { change, currentData, useCategories } from "@/store/notebook"
import { openSheet, say, undo, writeLine } from "@/store/ui"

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
            {plan ? <Left plan={plan} current={current} likely={facts.forecast.likely} /> : <NoBudget facts={facts} month={month} current={current} />}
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

type Closing = { left: number; moves: number; blank: number }

/**
 * What the last month left behind, and how much of it can move, while that's still yours to decide. Null when there's nothing
 * to ask. Days nobody wrote down can only have cost something, so then it's asked also when carrying over is automatic.
 */
function leftToDecide(data: Data, month: string): Closing | null {
  const left = leftFrom(data, month)
  const budget = budgetFor(data, month)
  if (left === null || !budget || Math.abs(left) < 10000 || data.carry?.months?.[month]) return null
  const blank = left > 0 ? blankDays(data, shiftMonth(month, -1)) : 0
  return data.carry?.auto && !blank ? null : { left, moves: Math.abs(carryable(left, budget.amount)), blank }
}

/** What to do with it: a card in the first days, then a quiet line until answered. */
function CloseMonth({ month, left, moves, blank, early }: Closing & { month: string; early: boolean }) {
  const before = monthName(shiftMonth(month, -1))
  const name = monthName(month)
  /** Keeps the answer, with an entry when money moves, and says what it did. Undo asks the question again. */
  const answer = (what: "carry" | "fresh", said: string, entry?: Entry) => {
    const was = currentData().carry
    change((d) => {
      const next = withCarry(d, { ...d.carry, auto: !!d.carry?.auto, months: { ...d.carry?.months, [month]: what } }, Date.now())
      return entry ? addEntries(next, [entry]) : next
    })
    say(
      said,
      undo(() =>
        change((d) => {
          const back = withCarry(d, was ?? { auto: false }, Date.now())
          return entry ? removeEntries(back, [entry.id], Date.now()).data : back
        })
      )
    )
  }
  const carry = () => answer("carry", `${pesos(moves)} ${left > 0 ? "added to" : "taken from"} ${name}.`)
  // Dated today, when the money moves: a balance typed earlier this month doesn't have it yet.
  const save = () =>
    answer("fresh", `${pesos(left)} moved to savings.`, newEntry({ amount: left, income: false, note: `left from ${before}`, category: "savings" }, localDate(), crypto.randomUUID(), Date.now()))
  if (!early)
    return (
      <RowButton onClick={carry} className="mx-0 w-full px-4 text-muted">
        <HistoryIcon className="size-5 text-gold" />
        <span className="flex-1">
          {left > 0 ? `Carry over ${pesos(moves)} left from ${before}${blank ? `, which has ${blank} blank days` : ""}` : `Take back ${pesos(moves)} overspent in ${before}`}
        </span>
      </RowButton>
    )
  return (
    <Card className="animate-rise">
      <div className="flex items-center gap-3">
        <Cat pose={blank ? "thinking" : left > 0 ? "celebration" : "reassurance"} size={84} className="-my-1 -ml-2" />
        <div className="min-w-0 flex-1">
          <h2 className="text-body font-semibold">{blank ? `${before} has ${blank} blank days` : `${before} closed ${pesos(Math.abs(left))} ${left > 0 ? "under" : "over"}`}</h2>
          <p className="text-small text-muted">
            {blank ? `${pesos(left)} is left by what's written, so it may really be less.` : left > 0 ? "Where should it go?" : `You can take it from ${name}, or let it go.`}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {blank > 0 && (
          <Button size="small" onClick={() => openSheet({ kind: "calendar", month: shiftMonth(month, -1) })}>
            Fill them in
          </Button>
        )}
        <Button kind={blank ? "quiet" : "primary"} size="small" onClick={carry}>
          {left > 0 ? (moves < left ? `Carry over ${pesos(moves)}` : blank ? "Carry over" : "Carry it over") : moves < -left ? `Take ${pesos(moves)} from ${name}` : `Take it from ${name}`}
        </Button>
        {left > 0 && !blank && (
          <Button kind="quiet" size="small" onClick={save}>
            Save it
          </Button>
        )}
        <Button kind="quiet" size="small" onClick={() => answer("fresh", `${name} starts fresh.`)}>
          Start fresh
        </Button>
      </div>
    </Card>
  )
}

/** The month in one figure, on the page itself: the same one Today gives. The line under it says what of that is spoken for. */
function Left({ plan, current, likely }: { plan: BudgetPlan; current: boolean; likely: number }) {
  const { left, due, spent, available, carried, kept, blank } = plan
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
        : due > left
          ? `of ${pesos(available)}, and ${pesos(due)} of ${billWord(due, likely)} are still to come`
          : `of ${pesos(available)}. ${pesos(due)} is for ${billWord(due, likely)}, so ${pesos(left - due)} is free to spend`
  return (
    <section className="mb-2 pt-1.5">
      <div className={cx(!current && "min-h-22 pr-24")}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0">
            <Hero room="66vw" className={over ? "text-coral" : undefined}>
              {pesos(Math.abs(left))}
            </Hero>
            <span className="block text-row">{over ? "over budget" : current ? `left in ${monthName(plan.month)}` : blank.days ? "left by what's written" : "left at the end"}</span>
          </h2>
          {current && (
            <Button kind="plain" size="small" onClick={() => openSheet({ kind: "budget", month: plan.month })} className="-mr-3">
              Edit
            </Button>
          )}
        </div>
        <p className="text-small text-muted money">{state}</p>
        {blank.days > 0 && (
          <p className="text-small text-muted">{current ? `${blank.days} days are blank. What a day can take leaves room for them.` : `${blank.days} days are blank, so it may have cost more.`}</p>
        )}
        {carried !== 0 && (
          <p className="text-small text-muted money">
            {carried > 0 ? `${pesos(plan.amount)} + ${pesos(carried)} from ${before}` : `${pesos(plan.amount)} less ${pesos(-carried)} overspent in ${before}`}
          </p>
        )}
        {kept > 0 && (
          <p className="text-small text-muted money">
            {pesos(kept)} {current ? "is" : "was"} kept for your goals first
          </p>
        )}
      </div>
      <div className="relative mt-3 mb-3">
        {/* It sits on the bar, however many lines there are beside it. */}
        {!current && <Cat pose={over ? "reassurance" : blank.days ? "thinking" : "celebration"} size={96} className="absolute right-0 bottom-[calc(100%-3px)]" />}
        <Bar thick label="Spent of the budget" text={`${pesos(spent)} spent of ${pesos(available)}`} value={spent} max={available} ahead={due} mark={current ? plan.pace : undefined} />
      </div>
      {current && !over && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1.5 text-small money">
          <Fact label={next === null ? "For today" : "From tomorrow"} value={roundDown(each) > 0 ? `${pesos(roundDown(each))}${next === null ? "" : " a day"}` : "Nothing to spare"} />
          <Fact label="Days to go" value={String(plan.daysLeft)} />
          {Math.abs(ahead) >= available * 0.02 && <Fact label={ahead >= 0 ? "Below even pace" : "Above even pace"} value={pesos(Math.abs(ahead))} />}
        </dl>
      )}
      {current && over && <p className="text-small text-muted money">{`${count(plan.daysLeft, "day")} to go${due ? `, and ${pesos(due)} in ${billWord(due, likely)}` : ""}`}</p>}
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
  const due = dueIn(comingBills(facts.data, facts.today), month).filter((d) => d.amount > 0)
  const bills = total(due)
  const name = monthName(month)
  // An overspent month takes from this one, the bills it still has to pay included. What a good one leaves isn't promised
  // before it's over.
  const ends = facts.plan && facts.data.carry?.auto ? facts.plan.left - facts.plan.due : 0
  const back = plan && ends < 0 ? -carryable(ends, plan.amount) : 0
  const amount = plan ? plan.amount - back : 0
  const each = plan ? (amount - plan.kept - bills) / daysIn(month) : 0
  const takes = [bills > 0 && `bills take ${pesos(bills)}`, !!plan?.kept && `your goals ${bills > 0 ? "" : "take "}${pesos(plan.kept)}`].filter((x) => typeof x === "string")
  return (
    <>
      <section className="mb-2 flex items-end justify-between gap-3 pt-1.5">
        <div className="min-w-0 flex-1">
          {plan ? (
            <>
              <h2>
                <Hero room="62vw">{pesos(amount)}</Hero>
                <span className="block text-row">to spend in {name}</span>
              </h2>
              <p className="text-small text-muted money">
                {!takes.length ? `${pesos(roundDown(each))} a day.` : `${capitalize(takes.join(" and "))}. ${each > 0 ? `That leaves ${pesos(roundDown(each))} a day.` : "That's all of it."}`}
                {back > 0
                  ? ` That's ${pesos(plan.amount)} less ${pesos(back)}, if ${monthName(facts.month)} ends like this.`
                  : facts.data.carry?.auto && ` What ${monthName(facts.month)} leaves is added on the 1st.`}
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
              <li key={billId(bill) + date}>
                <RowButton onClick={() => openSheet({ kind: "bills", ...(bill.sure ? { bill: billId(bill) } : {}) })} className="min-h-12 py-1">
                  <DateTile date={date} />
                  <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3">
                    <span className="min-w-0 flex-[1_1_4rem] truncate">
                      {capitalize(bill.name)}
                      {!bill.sure && <span className="text-small text-faint">, likely</span>}
                    </span>
                    <span className="font-medium money">{pesos(amount)}</span>
                  </span>
                </RowButton>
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
          onOpen={() => openSheet({ kind: "search", text: when, category: row.category ?? undefined, limitIn: current && row.category ? plan.month : undefined })}
        />
      ))}
    </Card>
  )
}

function ComingUp({ facts }: { facts: Facts }) {
  const { data, due, today, bills, forecast } = facts
  const asked = maybeBills(data, today)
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
      {shown.map(({ bill, date, held }) => {
        // A missed payment is listed under today, and the same bill may come again later this month.
        const late = bill.late && date === today
        const away = daysBetween(today, date)
        const day = late ? `Expected ${shortDate(bill.due)}` : away === 0 ? "Today" : away === 1 ? "Tomorrow" : null
        const when = [day, held > 0 && `${held < bill.amount ? `${pesos(held)} ` : ""}from its goal`].filter(Boolean).join(", ")
        return (
          <RowButton key={`${bill.key}${date}`} onClick={() => writeLine(payLine(bill, data.entries))} className="min-h-12">
            <DateTile date={late ? bill.due : date} late={late} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3">
              <span className="min-w-0 flex-[1_1_4rem]">
                <span className="block truncate">{capitalize(bill.name)}</span>
                {when && <span className={cx("block text-small", late ? "text-coral" : "text-faint")}>{capitalize(when)}</span>}
              </span>
              <span className="font-medium money">{pesos(bill.amount)}</span>
              <span className="text-small font-medium text-gold">Log it</span>
            </span>
          </RowButton>
        )
      })}
      {due.length > shown.length && (
        <p className="pt-1.5 text-small text-faint money">
          And {due.length - shown.length} more this month, {pesos(total(due.slice(shown.length).map((d) => d.bill)))}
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
            {forecast.likely > 0 && ` About ${pesos(forecast.likely)} is likely still to come this month.`}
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
  const { pots, now, today, plan } = facts
  const open = pots.goals.filter((g) => !g.goal.done)
  const usual = open.find((g) => g.need > g.put)
  return (
    <Card>
      <CardTitle
        action={
          <Button kind="plain" size="small" onClick={() => openSheet({ kind: "goals", add: !pots.goals.length })}>
            {pots.goals.length ? "All" : "Set a goal"}
          </Button>
        }
      >
        Savings
      </CardTitle>
      {open.length ? (
        <>
          {open.slice(0, 3).map((g) => (
            <GoalRow key={g.goal.id} state={g} today={today} onOpen={() => openSheet({ kind: "goals", id: g.goal.id })} />
          ))}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-2.5">
            <p className="text-small text-muted money">
              {plan?.kept ? `${pesos(plan.kept)} is kept out of this month's budget` : now.saved > 0 ? `${pesos(now.saved)} put aside this month` : "Nothing put aside this month yet"}
            </p>
            {usual && (
              <Button kind="soft" size="small" onClick={() => writeLine(`save ${Math.round((usual.need - usual.put) / 100)} ${usual.goal.name.toLowerCase()}`)}>
                Put in {pesos(usual.need - usual.put)}
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="flex items-center gap-3">
          {cat && <Cat pose="saving" size={92} className="-my-1 -ml-2" />}
          <div className="min-w-0 flex-1">
            <p className="text-title font-semibold money">{pesos(Math.max(0, pots.total))}</p>
            <p className="text-small text-muted">{now.saved > 0 ? `${pesos(now.saved)} added this month` : "A laptop, a trip, a rainy day. Name it and Tally does the sums."}</p>
            <Button kind="soft" size="small" className="mt-2.5" onClick={() => writeLine("save 500")}>
              Put some aside
            </Button>
          </div>
        </div>
      )}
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
