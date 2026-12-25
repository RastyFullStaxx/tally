// Who owes whom. Each entry may say part of its money is someone else's; adding those up per person gives a balance:
// above zero they owe you, below zero you owe them. Nothing here is spending or income.
import { mine, type Entry, type Share } from "./model.ts"
import { fold } from "./words.ts"

export type Person = {
  key: string // the name, folded: "Ana" and "ana" are one person
  name: string
  balance: number
  lines: { entry: Entry; amount: number }[] // newest first; the signed change to the balance
}

const personKey = (name: string) => fold(name.trim())

/** Everyone you've shared or lent money with, biggest balance first; settled people come last. */
export function peopleOf(entries: readonly Entry[]): Person[] {
  const people = new Map<string, Person>()
  for (const entry of entries) {
    for (const share of entry.people ?? []) {
      const key = personKey(share.name)
      const person = people.get(key) ?? { key, name: share.name.trim(), balance: 0, lines: [] }
      const amount = entry.income ? -share.amount : share.amount
      person.balance += amount
      person.lines.push({ entry, amount })
      people.set(key, person)
    }
  }
  for (const p of people.values()) p.lines.sort((a, b) => (a.entry.date < b.entry.date ? 1 : a.entry.date > b.entry.date ? -1 : b.entry.createdAt - a.entry.createdAt))
  return [...people.values()].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name))
}

/** Splits a bill evenly between you and `others`, to the centavo. You take what doesn't divide. */
export function shareEvenly(amount: number, others: string[]): Share[] {
  const each = Math.floor(amount / (others.length + 1))
  return each > 0 ? others.map((name) => ({ name, amount: each })) : []
}

/** The same split without names: one share holding everyone else's part. */
export const shareWith = (amount: number, count: number): Share[] => {
  const each = Math.floor(amount / count)
  return each > 0 && count > 1 ? [{ name: "", amount: each * (count - 1) }] : []
}

/** Marks what came back from a person as theirs, up to what they owe. Anything above it stays your income. */
export function payback(entry: Entry, person: Pick<Person, "name" | "balance">): Entry {
  const amount = Math.min(entry.amount, Math.max(0, person.balance))
  return amount ? { ...entry, income: true, category: "income", people: [{ name: person.name, amount }] } : entry
}

/** "₱400 of ₱1,200" only when some of the money was someone else's. */
export const isShared = (e: Entry) => !!e.people?.length && mine(e) > 0
