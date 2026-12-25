import { useId, useState, type FormEvent } from "react"

import { CategoryArt } from "@/components/category"
import { CloseIcon, PlusIcon } from "@/components/icons"
import { Button, IconButton } from "@/components/ui/Button"
import { Field, PesoField } from "@/components/ui/Field"
import { billsOf, type Bill } from "@/lib/bills"
import { cx } from "@/lib/cx"
import { shortDate } from "@/lib/dates"
import { capitalize, formatPeso, formatPesoWhole as pesos } from "@/lib/format"
import { withBill, withoutPlanned, withPlanned } from "@/lib/ledger"
import { filedUnder } from "@/lib/categories"
import { CADENCES, isDay, notBills, type Cadence, type Data } from "@/lib/model"
import { keywordCategory, parseAmount } from "@/lib/parse"
import { CategorySelect } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { change, useCategories } from "@/store/notebook"
import { hush, say } from "@/store/ui"

const PER_MONTH: Record<Cadence, number> = { week: 52 / 12, fortnight: 26 / 12, halfmonth: 2, month: 1, quarter: 1 / 3, year: 1 / 12 }

/** Every bill Tally counts on: the ones it found, and the ones you added. */
export function BillsSheet({ data, today, add }: { data: Data; today: string; add?: boolean }) {
  // The bill being changed, by its place in the list; "new" for one being added.
  const [editing, setEditing] = useState<string | null>(add ? "new" : null)
  const bills = billsOf(data, today)
  const ignored = notBills(data)
  const monthly = bills.reduce((n, b) => n + (b.left === 0 || b.times === 1 ? 0 : b.amount * PER_MONTH[b.every]), 0)

  const drop = (bill: Bill) => {
    const planned = data.planned?.find((p) => p.name.toLowerCase() === bill.name.toLowerCase())
    if (bill.source === "planned" && planned) {
      change((d) => withoutPlanned(d, planned.id, Date.now()))
      say(`${bill.name} removed.`, { label: "Undo", run: () => (change((d) => withPlanned(d, { ...planned, at: Date.now() })), hush()) })
    } else {
      const before = Object.hasOwn(data.bills ?? {}, bill.key) ? data.bills![bill.key] : null
      change((d) => withBill(d, bill.key, "not", Date.now()))
      say(`${capitalize(bill.name)} won't be counted as a bill.`, { label: "Undo", run: () => (change((d) => withBill(d, bill.key, before, Date.now())), hush()) })
    }
  }

  return (
    <Frame title="Bills" tall>
      {bills.length > 0 && (
        <>
          {monthly > 0 && <p className="mb-1 text-center text-small text-muted money">About {pesos(monthly)} a month in all</p>}
          <ul>
            {bills.map((b) =>
              editing === b.source + b.key ? (
                <li key={b.source + b.key}>
                  <BillForm data={data} today={today} bill={b} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <li key={b.source + b.key} className="flex min-h-15 flex-wrap items-center justify-end gap-x-3 border-b border-rule py-1.5">
                  <button
                    type="button"
                    onClick={() => setEditing(b.source + b.key)}
                    className="-mx-2 flex min-w-0 flex-[1_1_11rem] flex-wrap items-center justify-end gap-x-3 rounded-control px-2 py-1 text-left active:bg-press"
                  >
                    <CategoryArt category={b.category} size={34} />
                    <span className="min-w-0 flex-[1_1_6rem]">
                      <span className="block truncate text-row font-medium">{capitalize(b.name)}</span>
                      <span className={cx("block text-small", b.late ? "text-coral" : "text-faint")}>
                        {b.left === 0
                          ? `All ${b.times} payments done`
                          : `${b.times ? `Payment ${b.times - b.left! + 1} of ${b.times}` : `Every ${CADENCES[b.every]}`}, ${b.late ? "expected" : "next"} ${shortDate(b.due)}`}
                      </span>
                    </span>
                    <span className="text-right money">
                      <span className="block text-row font-medium">{formatPeso(b.amount)}</span>
                      {!b.fixed && <span className="block text-small text-faint">about</span>}
                      {!!b.left && <span className="block text-small text-faint">{pesos(b.amount * b.left)} to go</span>}
                    </span>
                    <span className="sr-only">Change it</span>
                  </button>
                  <IconButton label={b.source === "planned" ? `Remove ${b.name}` : `${b.name} isn't a bill`} onClick={() => drop(b)} className="-mr-3">
                    <CloseIcon />
                  </IconButton>
                </li>
              )
            )}
          </ul>
        </>
      )}
      {!bills.length && !editing && (
        <p className="py-3 text-center text-row text-muted">Tally spots a bill after a few payments. Add the ones you know now, and the daily amount leaves room for them.</p>
      )}
      {editing === "new" ? (
        <BillForm data={data} today={today} onDone={() => setEditing(null)} />
      ) : (
        !editing && (
          <Button kind="quiet" className="mt-4" full onClick={() => setEditing("new")}>
            <PlusIcon className="size-5" />
            Add a bill
          </Button>
        )
      )}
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

/** Adds a bill, or changes one. Changing one that Tally found makes it yours: from then on it's what you say it is. */
function BillForm({ data, today, bill, onDone }: { data: Data; today: string; bill?: Bill; onDone: () => void }) {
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
    event.stopPropagation()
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
    <form id={id} onSubmit={save} className="mt-4 space-y-3 rounded-card bg-press p-3">
      <Field label="What it is" value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent" autoComplete="off" error={twice ? "You already have a bill with that name" : null} />
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1">
          <span className="mb-1 block text-small text-muted">How much</span>
          <PesoField label="How much" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-every`} className="mb-1 block text-small text-muted">
            Every
          </label>
          <select id={`${id}-every`} value={every} onChange={(e) => setEvery(e.target.value as Cadence)} className="h-11 w-full appearance-none rounded-control bg-press px-3 text-ink">
            {Object.entries(CADENCES).map(([k, label]) => (
              <option key={k} value={k}>
                {capitalize(label)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Field label={times ? "First payment on" : "A day it falls on"} type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="flex-[1_1_7rem]" />
        <div className="flex min-w-0 flex-1 flex-col">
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
        error={counted ? null : "A whole number, like 12"}
        hint={times && counted && amount ? `${pesos(amount * times)} in all` : null}
      />
      <div className="flex justify-end gap-2">
        <Button kind="quiet" size="small" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="small" disabled={!ready}>
          {bill ? "Save" : "Add"}
        </Button>
      </div>
    </form>
  )
}
