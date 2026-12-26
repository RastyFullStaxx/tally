import { useId, useState, type FormEvent } from "react"

import { DateTile } from "@/components/DateTile"
import { RightIcon } from "@/components/icons"
import { PlusIcon } from "@/components/icons-more"
import { Button } from "@/components/ui/Button"
import { Field, PesoField, Select } from "@/components/ui/Field"
import { billsOf, type Bill } from "@/lib/bills"
import { cx } from "@/lib/cx"
import { localDate, shortDate } from "@/lib/dates"
import { capitalize, formatPeso, formatPesoWhole as pesos } from "@/lib/format"
import { withBill, withoutPlanned, withPlanned } from "@/lib/ledger"
import { filedUnder } from "@/lib/categories"
import { CADENCES, isDay, notBills, type Cadence, type Data } from "@/lib/model"
import { keywordCategory } from "@/lib/words"
import { parseAmount } from "@/lib/line/amounts"
import { CategorySelect } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { change, useCategories } from "@/store/notebook"
import { closeSheet, hush, say } from "@/store/ui"

const PER_MONTH: Record<Cadence, number> = { week: 52 / 12, fortnight: 26 / 12, halfmonth: 2, month: 1, quarter: 1 / 3, year: 1 / 12 }

/** When a bill comes, in words. The date itself is on its tile. */
const rhythm = (b: Bill) => (b.left === 0 ? `All ${b.times} payments done` : b.times ? `Payment ${b.times - b.left! + 1} of ${b.times}` : `Every ${CADENCES[b.every]}`)

/** Every bill Tally counts on: the ones it found, and the ones you added. Adding or changing one takes the whole sheet. */
export function BillsSheet({ data, today, add }: { data: Data; today: string; add?: boolean }) {
  // The bill being changed, by its place in the list; "new" for one being added.
  const [editing, setEditing] = useState<string | null>(add ? "new" : null)
  const bills = billsOf(data, today)
  const edited = bills.find((b) => editing === b.source + b.key)
  if (editing === "new" || edited) return <BillForm data={data} today={today} bill={edited} onDone={() => setEditing(null)} onBack={add && !bills.length ? closeSheet : () => setEditing(null)} />
  const ignored = notBills(data).filter((item) => !bills.some((b) => b.key === item || b.item === item))
  // A bill with a single payment isn't something a month costs.
  const monthly = bills.reduce((n, b) => n + (b.left === 0 || b.times === 1 ? 0 : b.amount * PER_MONTH[b.every]), 0)

  return (
    <Frame title="Bills" tall>
      {bills.length > 0 ? (
        <>
          {monthly > 0 && <p className="mb-1 text-center text-small text-muted money">About {pesos(monthly)} a month in all</p>}
          <ul>
            {bills.map((b) => (
              <li key={b.source + b.key} className="border-b border-rule">
                <button
                  type="button"
                  onClick={() => setEditing(b.source + b.key)}
                  className="-mx-2 flex min-h-15 w-[calc(100%+1rem)] flex-wrap items-center justify-end gap-x-3 rounded-control px-2 py-2 text-left active:bg-press"
                >
                  <span className="flex min-w-0 flex-[1_1_9.5rem] items-center gap-3">
                    <DateTile date={b.due} late={b.late} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-row font-medium">{capitalize(b.name)}</span>
                      <span className={cx("block text-small", b.late ? "text-coral" : "text-faint")}>{b.late ? `Expected ${shortDate(b.due)}` : rhythm(b)}</span>
                    </span>
                  </span>
                  <span className="text-right money">
                    <span className="block text-row font-medium">{formatPeso(b.amount)}</span>
                    {!b.fixed && <span className="block text-small text-faint">about</span>}
                    {!!b.left && <span className="block text-small text-faint">{pesos(b.amount * b.left)} to go</span>}
                  </span>
                  <span className="sr-only">Change it</span>
                  <RightIcon className="size-4 shrink-0 text-faint" />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="py-3 text-center text-row text-muted">Tally spots a bill after a few payments. Add the ones you know now, and the daily amount leaves room for them.</p>
      )}
      <Button kind="soft" className="mt-4" full onClick={() => setEditing("new")}>
        <PlusIcon className="size-5" />
        Add a bill
      </Button>
      {ignored.length > 0 && (
        <div className="mt-6">
          <h3 className="text-small text-faint">Not bills. Tap to count again</h3>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {ignored.map((item) => (
              <Button key={item} kind="quiet" size="small" onClick={() => change((d) => withBill(d, item, null, Date.now()))}>
                {capitalize(item)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </Frame>
  )
}

/** Takes a bill off the list: one you added is removed, one Tally found is remembered as not a bill. Either can be undone. */
function drop(data: Data, bill: Bill) {
  const planned = data.planned?.find((p) => p.name.toLowerCase() === bill.name.toLowerCase())
  if (bill.source === "planned" && planned) {
    // Without the plan, Tally would find the same bill in the entries again.
    const today = localDate()
    const found = (d: Data) => billsOf(d, today).filter((b) => b.source === "found")
    const had = new Set(found(data).map((b) => b.key))
    const again = found(withoutPlanned(data, planned.id, Date.now())).filter((b) => !had.has(b.key))
    change((d) => again.reduce((next, b) => withBill(next, b.key, "not", Date.now()), withoutPlanned(d, planned.id, Date.now())))
    const undo = () => (change((d) => again.reduce((next, b) => withBill(next, b.key, null, Date.now()), withPlanned(d, { ...planned, at: Date.now() }))), hush())
    say(`${bill.name} removed.`, { label: "Undo", run: undo })
  } else {
    const before = Object.hasOwn(data.bills ?? {}, bill.key) ? data.bills![bill.key] : null
    change((d) => withBill(d, bill.key, "not", Date.now()))
    say(`${capitalize(bill.name)} won't be counted as a bill.`, { label: "Undo", run: () => (change((d) => withBill(d, bill.key, before, Date.now())), hush()) })
  }
}

/** Adds a bill, or changes one. Changing one that Tally found makes it yours: from then on it's what you say it is. */
function BillForm({ data, today, bill, onDone, onBack }: { data: Data; today: string; bill?: Bill; onDone: () => void; onBack: () => void }) {
  const id = useId()
  const categories = useCategories()
  const plan = bill?.source === "planned" ? data.planned?.find((p) => p.name === bill.name) : undefined
  const [name, setName] = useState(bill ? capitalize(bill.name) : "")
  const [text, setText] = useState(bill ? String(bill.amount / 100) : "")
  const [every, setEvery] = useState<Cadence>(bill?.every ?? "month")
  const [from, setFrom] = useState(plan?.from ?? bill?.due ?? today)
  const [picked, setPicked] = useState<string | null>(bill?.category ?? null)
  const [many, setMany] = useState(plan?.times ? String(plan.times) : "")
  const guess = keywordCategory(name)
  const category = picked ?? (guess === "other" ? "bills" : guess)
  const amount = parseAmount(text)
  const twice = data.planned?.some((p) => p.id !== plan?.id && p.name.trim().toLowerCase() === name.trim().toLowerCase())
  const times = many.trim() ? Number(many) : undefined
  const counted = times === undefined || (Number.isInteger(times) && times >= 1 && times <= 600)
  const ready = !!name.trim() && !!amount && isDay(from) && !twice && counted
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!ready || !amount) return
    // A found bill keeps being paid by the entries it was found in, whatever it's called now.
    const item = bill?.source === "found" ? bill.key : plan?.item
    change((d) =>
      withPlanned(d, {
        id: plan?.id ?? crypto.randomUUID(),
        name: name.trim(),
        amount,
        ...filedUnder(category, categories),
        every,
        from,
        ...(times ? { times } : {}),
        ...(item ? { item } : {}),
        at: Date.now(),
      })
    )
    onDone()
  }
  return (
    <Frame title={bill ? capitalize(bill.name) : "Add a bill"} back={onBack} action={{ label: "Save", form: id, off: !ready }} tall>
      <form id={id} onSubmit={save} className="space-y-4">
        <Field
          label="What it is"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Rent"
          autoComplete="off"
          enterKeyHint="done"
          error={twice ? "You already have a bill with that name" : null}
        />
        <div className="flex flex-wrap gap-3">
          <div className="min-w-0 flex-[1_1_7rem]">
            <span className="mb-1 block text-small text-muted">How much</span>
            <PesoField label="How much" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="min-w-0 flex-[1_1_7rem]">
            <label htmlFor={`${id}-every`} className="mb-1 block text-small text-muted">
              Every
            </label>
            <Select id={`${id}-every`} value={every} onChange={(e) => setEvery(e.target.value as Cadence)}>
              {Object.entries(CADENCES).map(([k, label]) => (
                <option key={k} value={k}>
                  {capitalize(label)}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Field label={times ? "First payment on" : "A day it falls on"} type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="flex-[1_1_7rem]" />
          <div className="min-w-0 flex-[1_1_7rem]">
            <span className="mb-1 block text-small text-muted">Category</span>
            <CategorySelect label="Category" value={category} onChange={setPicked} />
          </div>
        </div>
        <Field
          label="How many payments, if it ends"
          inputMode="numeric"
          value={many}
          onChange={(e) => setMany(e.target.value)}
          placeholder="Goes on"
          autoComplete="off"
          enterKeyHint="done"
          error={counted ? null : "A whole number, like 12"}
          hint={times && counted && amount ? `${pesos(amount * times)} in all` : null}
        />
        {bill && (
          <Button kind="danger" className="-ml-4" onClick={() => (drop(data, bill), onDone())}>
            {plan ? "Remove this bill" : "It isn't a bill"}
          </Button>
        )}
      </form>
    </Frame>
  )
}
