import { useId, useMemo, useState, type FormEvent } from "react"

import { removeEntry, repeatEntry, saveEdit } from "@/app/edits"
import { CloseIcon } from "@/components/icons"
import { PeopleIcon, PlusIcon, RepeatIcon, TrashIcon } from "@/components/icons-more"
import { Button, IconButton } from "@/components/ui/Button"
import { Segments } from "@/components/ui/Choice"
import { BigPeso, Field, PesoField, Select } from "@/components/ui/Field"
import { formatPeso } from "@/lib/format"
import { filedUnder, keyOf } from "@/lib/categories"
import { savingsOf } from "@/lib/goals"
import { fromSavings, isDay, isExpenseId, isRefund, isSaving, type Data, type Entry } from "@/lib/model"
import { parseAmount } from "@/lib/line/amounts"
import { peopleOf } from "@/lib/people"
import { CategoryList, CategorySelect } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { useCategories } from "@/store/notebook"
import { closeSheet } from "@/store/ui"

type Kind = "expense" | "income" | "savings"
const KINDS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "savings", label: "Savings" },
] as const

type PartRow = { key: number; category: string; text: string; note?: string }
type ShareRow = { key: number; name: string; text: string }
let keys = 0
const pesosText = (centavos: number) => String(centavos / 100)

/** Everything about one entry. The category holds what the parts and the shares leave, so it always adds up. */
export function EntrySheet({ entry, data, today }: { entry: Entry; data: Data; today: string }) {
  const form = useId()
  const categories = useCategories()
  const nameOf = (key: string) => categories.get(key).name
  const names = useMemo(() => peopleOf(data.entries).map((p) => p.name).filter(Boolean), [data.entries]) // prettier-ignore
  const [text, setText] = useState(pesosText(entry.amount))
  const [note, setNote] = useState(entry.note)
  const first: Kind = isSaving(entry) ? "savings" : entry.category === "income" ? "income" : "expense"
  const [kind, setKind] = useState<Kind>(first)
  const [back, setBack] = useState(isRefund(entry) || (isSaving(entry) && entry.income)) // a refund, or taken out of savings
  const [category, setCategory] = useState(isExpenseId(entry.category) ? keyOf(entry) : "other")
  const [date, setDate] = useState(entry.date)
  const [parts, setParts] = useState<PartRow[]>(() => (entry.parts ?? []).map((p) => ({ key: keys++, category: keyOf(p), text: pesosText(p.amount), note: p.note })))
  const [people, setPeople] = useState<ShareRow[]>(() => (entry.people ?? []).map((p) => ({ key: keys++, name: p.name, text: pesosText(p.amount) })))

  // What's put aside without this entry, so changing it never counts it twice.
  const pots = useMemo(() => savingsOf({ ...data, entries: data.entries.filter((e) => e.id !== entry.id) }, today), [data, entry.id, today])
  // The goal savings go to or come from. On an expense it's what paid for it: "" is savings in general, null is this month.
  const was = entry.goal === undefined ? null : pots.goals.some((g) => g.goal.id === entry.goal) ? entry.goal : isSaving(entry) ? null : ""
  const [pot, setPot] = useState<string | null>(was)
  const [from, setFrom] = useState(entry.covered ? pesosText(entry.covered) : "") // how much came from there. Empty is as much as there is
  const choices = pots.goals.filter(({ goal }) => !goal.done || goal.id === entry.goal).map(({ goal }) => goal)

  const amount = parseAmount(text)
  const splits = kind === "expense" && !back ? parts : []
  const shares = kind === "savings" || (kind === "expense" && back) ? [] : people
  const inParts = splits.reduce((n, p) => n + (parseAmount(p.text) ?? 0), 0)
  const inShares = shares.reduce((n, p) => n + (parseAmount(p.text) ?? 0), 0)
  const rest = (amount ?? 0) - inShares - inParts
  // Someone else's share may be all of it (a loan). Parts may not: the entry's own category keeps at least a centavo.
  const problem = !amount
    ? "Add an amount"
    : !isDay(date) || date > today
      ? "Pick today or an earlier day"
      : [...splits, ...shares].some((r) => !parseAmount(r.text))
        ? "Every part needs an amount"
        : rest < 0
          ? `The parts are ${formatPeso(-rest)} more than ${formatPeso(amount)}`
          : splits.length && rest === 0
            ? `Leave something for ${nameOf(category)}`
            : kind === "expense" && !back && pot !== null && from && !parseAmount(from)
              ? "Type how much came from savings, or leave it empty"
              : kind === "expense" && !back && pot !== null && parseAmount(from)! > amount
                ? `From savings can't be more than ${formatPeso(amount)}`
                : null

  /** How much savings paid when nobody says: all of it, or what's there when that's less. What was said before stays as it was. */
  const there = pot ? pots.goals.find((g) => g.goal.id === pot)!.saved : pots.total
  const paid = !amount ? 0 : pot === was && amount === entry.amount && fromSavings(entry) && !entry.covered ? amount : there > 0 ? Math.min(there, amount) : amount

  function save(event: FormEvent) {
    event.preventDefault()
    if (problem || !amount) return
    const covered = parseAmount(from) ?? paid
    const ofSavings = kind === "savings" ? !!pot : kind === "expense" && !back && pot !== null
    saveEdit({
      id: entry.id,
      createdAt: entry.createdAt,
      amount,
      note: note.trim(),
      date,
      income: kind === "income" || back,
      ...(kind === "expense" ? filedUnder(category, categories) : { category: kind }),
      ...(splits.length ? { parts: splits.map((p) => ({ ...filedUnder(p.category, categories), amount: parseAmount(p.text)!, ...(p.note ? { note: p.note } : {}) })) } : {}),
      ...(shares.length ? { people: shares.map((p) => ({ name: p.name.trim(), amount: parseAmount(p.text)! })) } : {}),
      ...(ofSavings ? { goal: pot!, ...(kind === "expense" && covered < amount ? { covered } : {}) } : {}),
    })
    closeSheet()
  }

  const free = categories.shown.map((c) => c.key).filter((c) => c !== category && !parts.some((p) => p.category === c))
  const evenly = () => amount && setPeople(people.map((p) => ({ ...p, text: pesosText(Math.floor(amount / (people.length + 1))) })))

  return (
    <Frame title="Edit entry" action={{ label: "Save", form, off: !!problem }} tall>
      <form id={form} onSubmit={save} className="space-y-4">
        <div>
          <BigPeso label="Amount in pesos" value={text} onText={setText} invalid={!amount} />
          <p aria-live="polite" className="min-h-5 text-center text-small text-coral money">
            {text && problem}
          </p>
        </div>

        <Segments label="Kind" value={kind} options={KINDS} onChange={(k) => (setKind(k), setBack(false), setPot(k === first ? was : null), setFrom(""))} />

        <div className="flex flex-wrap gap-2">
          <Field label="What it was" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoComplete="off" enterKeyHint="done" className="flex-[1_1_7rem]" />
          <Field label="Day" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="w-37 shrink-0" />
        </div>

        {kind === "savings" && (
          <Segments
            label="Direction"
            value={back ? "out" : "in"}
            options={[
              { value: "in", label: "Put aside" },
              { value: "out", label: "Taken out" },
            ]}
            onChange={(v) => setBack(v === "out")}
          />
        )}
        {kind === "savings" && choices.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-small text-muted">{back ? "Out of" : "For"}</span>
            <Select value={pot ?? ""} onChange={(e) => setPot(e.target.value || null)}>
              <option value="">No goal in particular</option>
              {choices.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </label>
        )}

        {kind === "expense" && (
          <section aria-label="Category">
            <CategoryList value={category} onPick={(c) => (setCategory(c), setParts(parts.filter((p) => p.category !== c)))} />
            {splits.length > 0 && (
              <div className="mt-3 space-y-2">
                <p className="flex justify-between text-row money">
                  <span className="text-muted">{nameOf(category)} keeps</span>
                  <span className="font-medium">{formatPeso(Math.max(0, rest))}</span>
                </p>
                {splits.map((p) => (
                  <div key={p.key} className="flex flex-wrap items-center gap-2">
                    <CategorySelect
                      label="Category of this part"
                      value={p.category}
                      options={[p.category, ...free]}
                      onChange={(c) => setParts(parts.map((x) => (x.key === p.key ? { ...x, category: c, note: undefined } : x)))}
                    />
                    <PesoField
                      label={`Amount for ${nameOf(p.category)}`}
                      value={p.text}
                      onChange={(e) => setParts(parts.map((x) => (x.key === p.key ? { ...x, text: e.target.value } : x)))}
                      className="flex-[1_1_5rem]"
                    />
                    <IconButton label={`Remove the ${nameOf(p.category)} part`} onClick={() => setParts(parts.filter((x) => x.key !== p.key))} className="-mx-1.5">
                      <CloseIcon />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {kind === "expense" && !back && (choices.length > 0 || pots.total > 0 || pot !== null) && (
          <div className="flex flex-wrap gap-2">
            <label className="flex-[1_1_9rem]">
              <span className="mb-1 block text-small text-muted">Paid from</span>
              <Select value={pot ?? "month"} onChange={(e) => (setPot(e.target.value === "month" ? null : e.target.value), setFrom(""))}>
                <option value="month">This month's money</option>
                <option value="">Savings</option>
                {choices.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </label>
            {pot !== null && (
              <div className="flex-[1_1_7rem]">
                <span aria-hidden className="mb-1 block text-small text-muted">
                  How much of it
                </span>
                <PesoField label="How much of it came from savings" value={from} placeholder={amount && paid < amount ? formatPeso(paid).slice(1) : "All"} onChange={(e) => setFrom(e.target.value)} />
              </div>
            )}
          </div>
        )}

        {shares.length > 0 && (
          <section aria-label="Other people" className="space-y-2">
            <p className="flex justify-between text-row money">
              <span className="text-muted">{kind === "income" ? "Yours to keep" : "Your share"}</span>
              <span className="font-medium">{formatPeso(Math.max(0, (amount ?? 0) - inShares))}</span>
            </p>
            {shares.map((p) => (
              <div key={p.key} className="flex items-center gap-2">
                <input
                  aria-label="Name"
                  list={`${form}-names`}
                  value={p.name}
                  placeholder="Name"
                  autoComplete="off"
                  onChange={(e) => setPeople(people.map((x) => (x.key === p.key ? { ...x, name: e.target.value } : x)))}
                  className="h-11 min-w-0 flex-1 rounded-control bg-press px-3"
                />
                <PesoField
                  label={`Amount for ${p.name || "this person"}`}
                  value={p.text}
                  onChange={(e) => setPeople(people.map((x) => (x.key === p.key ? { ...x, text: e.target.value } : x)))}
                  className="w-32 min-w-0"
                />
                <IconButton label={`Remove ${p.name || "this person"}`} onClick={() => setPeople(people.filter((x) => x.key !== p.key))} className="-mx-1.5">
                  <CloseIcon />
                </IconButton>
              </div>
            ))}
            <datalist id={`${form}-names`}>
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            {kind === "expense" && (
              <Button kind="plain" size="small" onClick={evenly} className="-ml-3">
                Split evenly
              </Button>
            )}
          </section>
        )}

        <div className="flex flex-wrap gap-2">
          {kind === "expense" && !back && free.length > 0 && (
            <Button kind="quiet" size="small" onClick={() => setParts([...parts, { key: keys++, category: free[0], text: "" }])}>
              <PlusIcon className="size-4" />
              {parts.length ? "Another part" : "Split across categories"}
            </Button>
          )}
          {kind !== "savings" && !back && (
            <Button kind="quiet" size="small" onClick={() => setPeople([...people, { key: keys++, name: "", text: "" }])}>
              <PeopleIcon className="size-4" />
              {kind === "income" ? "It was owed to me" : people.length ? "Someone else" : "Share or lend"}
            </Button>
          )}
          {kind === "expense" && !parts.length && !people.length && (
            <Button kind={back ? "soft" : "quiet"} size="small" aria-pressed={back} onClick={() => setBack(!back)}>
              {back ? "It's money back" : "Mark as money back"}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap justify-between border-t border-rule pt-2">
          <Button kind="danger" onClick={() => (closeSheet(), removeEntry(entry))} className="-ml-4">
            <TrashIcon className="size-5" />
            Delete
          </Button>
          <Button kind="plain" onClick={() => (closeSheet(), repeatEntry(entry))} className="-mr-4">
            <RepeatIcon className="size-5" />
            Log it again
          </Button>
        </div>
      </form>
    </Frame>
  )
}
