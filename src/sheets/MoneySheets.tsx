import { useId, useState, type FormEvent } from "react"

import { saveReading } from "@/app/actions"
import { Cat } from "@/components/Cat"
import { EntryRow } from "@/components/EntryRow"
import { ShareIcon } from "@/components/icons"
import { Button } from "@/components/ui/Button"
import { BigPeso, Field, PesoField } from "@/components/ui/Field"
import { Hero } from "@/components/ui/Hero"
import { localDate, shortDate } from "@/lib/dates"
import { formatPeso } from "@/lib/format"
import { withGoal } from "@/lib/ledger"
import { MAX_AMOUNT, parseAmount } from "@/lib/parse"
import type { Data } from "@/lib/model"
import { peopleOf } from "@/lib/people"
import { Frame } from "@/sheets/Frame"
import { change } from "@/store/notebook"
import { closeSheet, openSheet } from "@/store/ui"

export function GoalSheet({ data }: { data: Data }) {
  const form = useId()
  const [name, setName] = useState(data.goal?.name ?? "")
  const [text, setText] = useState(data.goal ? String(data.goal.amount / 100) : "")
  const amount = parseAmount(text)
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!amount || !name.trim()) return
    change((d) => withGoal(d, { name: name.trim(), amount }, Date.now()))
    closeSheet()
  }
  return (
    <Frame title="Savings goal" action={{ label: "Save", form, off: !amount || !name.trim() }}>
      <form id={form} onSubmit={save} className="space-y-3">
        <Cat pose="saving" size={120} className="mx-auto" />
        <BigPeso label="Goal amount in pesos" value={text} placeholder="50,000" onText={setText} />
        <Field
          label="What it's for"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Emergency fund"
          autoComplete="off"
          hint="Naming it helps: people save more toward a thing than toward a number."
        />
        {data.goal && (
          <Button
            kind="danger"
            className="-ml-4"
            onClick={() => {
              change((d) => withGoal(d, undefined, Date.now()))
              closeSheet()
            }}
          >
            Remove the goal
          </Button>
        )}
      </form>
    </Frame>
  )
}

/** What's open between you and one person, and settling it. */
export function PersonSheet({ data, personKey }: { data: Data; personKey: string }) {
  const person = peopleOf(data.entries).find((p) => p.key === personKey)
  const open = Math.abs(person?.balance ?? 0)
  const [text, setText] = useState(String(open / 100))
  const amount = parseAmount(text)
  if (!person) return <Frame title="All settled">{null}</Frame>
  const name = person.name || "The others"
  const theirs = person.balance > 0
  const settle = () => {
    if (!amount) return
    // Money they return isn't income, and money you return isn't spending: all of it belongs to this balance.
    const draft = {
      amount,
      income: theirs,
      note: theirs ? `${name.toLowerCase()} paid back` : `paid back ${name.toLowerCase()}`,
      category: theirs ? ("income" as const) : ("other" as const),
      people: [{ name: person.name, amount: Math.min(amount, open) }],
    }
    closeSheet()
    saveReading({ kind: "entry", draft, date: null }, localDate())
  }
  const remind = () => {
    const last = person.lines.find((l) => l.amount > 0)
    void navigator.share?.({ text: `Hi ${name}! Small reminder about the ${formatPeso(open)}${last ? ` from ${shortDate(last.entry.date)}` : ""}. Whenever you can, thank you!` }).catch(() => {})
  }
  return (
    <Frame title={name}>
      <div className="text-center">
        <Cat pose="sharing" size={120} className="mx-auto" />
        <Hero>{formatPeso(open)}</Hero>
        <p className="text-row text-muted">{open === 0 ? "All settled" : theirs ? "to get back" : "you still owe"}</p>
      </div>
      {open > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          <PesoField label="How much was paid back" value={text} onChange={(e) => setText(e.target.value)} className="flex-[1_1_7rem]" />
          <Button onClick={settle} disabled={!amount || amount > MAX_AMOUNT}>
            {theirs ? "Got it back" : "Paid it back"}
          </Button>
        </div>
      )}
      {theirs && person.name && "share" in navigator && (
        <Button kind="plain" full className="mt-1" onClick={remind}>
          <ShareIcon className="size-5" />
          Send a friendly reminder
        </Button>
      )}
      <ul className="mt-4 border-t border-rule">
        {person.lines.map(({ entry, amount: moved }) => (
          <li key={entry.id} className="border-b border-rule">
            <EntryRow entry={entry} onOpen={(e) => openSheet({ kind: "entry", entry: e })} note={shortDate(entry.date)} amount={`${moved > 0 ? "+" : "-"}${formatPeso(Math.abs(moved))}`} />
          </li>
        ))}
      </ul>
    </Frame>
  )
}
