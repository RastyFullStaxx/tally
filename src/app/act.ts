// What an advice card's button does. Apart from the other actions, so it comes with Insights and not with the first line typed.
import { removeMany } from "@/app/actions"
import type { Action } from "@/lib/advice/rules"
import { billsOf } from "@/lib/bills"
import { localDate, monthOf } from "@/lib/dates"
import { formatPeso } from "@/lib/format"
import { addEntries, editEntry, outOfGoal, withBill, withoutPlanned, withPlanned } from "@/lib/ledger"
import { markLoans, oldLoans } from "@/lib/tidy"
import { change, currentData } from "@/store/notebook"
import { askTally, hush, openSheet, say, writeLine } from "@/store/ui"

/** A subscription you said you stopped: it's no longer counted on, and what was paid stays as it is. */
function stopBill(key: string) {
  const data = currentData()
  const bill = billsOf(data, localDate()).find((b) => b.key === key)
  if (!bill) return
  const plan = bill.source === "planned" ? data.planned?.find((p) => p.name === bill.name) : undefined
  change((d) => (plan ? withoutPlanned(d, plan.id, Date.now()) : withBill(d, key, "not", Date.now())))
  say(`${bill.name} won't be counted on any more.`, {
    label: "Undo",
    run: () => {
      change((d) => (plan ? withPlanned(d, { ...plan, at: Date.now() }) : withBill(d, key, null, Date.now())))
      hush()
    },
  })
}

/** Does what an advice card's button says. */
export function act(action: Action) {
  switch (action.type) {
    case "budget":
      return openSheet({ kind: "budget", month: monthOf(localDate()), amount: action.amount, limits: action.limits })
    case "write":
      return writeLine(action.text)
    case "search":
      return openSheet({ kind: "search", text: action.text, category: action.category })
    case "person":
      return openSheet({ kind: "person", who: action.key })
    case "loans": {
      const { entries } = currentData()
      const marked = new Set(oldLoans(entries).map((e) => e.id))
      const before = entries.filter((e) => marked.has(e.id))
      change((d) => markLoans(d, Date.now()))
      const undo = () => (change((d) => before.reduce((next, e) => editEntry(next, e, Date.now()), d)), hush())
      return say(`${before.length} marked as lent. See who owes you in Budget.`, { label: "Undo", run: undo })
    }
    case "ask":
      return askTally(action.id)
    case "loosen": {
      const goal = currentData().goals?.find((g) => g.id === action.id)
      if (!goal) return
      const moved = outOfGoal(goal.id, action.amount, localDate(), [crypto.randomUUID(), crypto.randomUUID()], Date.now())
      change((d) => addEntries(d, moved))
      return say(`${formatPeso(action.amount)} taken off ${goal.name}. It stays in your savings.`, { label: "Undo", run: () => removeMany(moved) })
    }
    case "entry": {
      const entry = currentData().entries.find((e) => e.id === action.id)
      return entry && openSheet({ kind: "entry", entry })
    }
    case "goals":
      return openSheet({ kind: "goals", id: action.id, add: !!action.goal || !currentData().goals?.length, goal: action.goal })
    case "stop":
      return stopBill(action.key)
    default:
      return openSheet({ kind: action.type })
  }
}
