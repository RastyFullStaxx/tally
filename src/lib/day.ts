// The two lines at the top of Today: what's left for the day showing, and for its month. Small on purpose: it loads
// with the app, before anything else.
import { billsOf, dueTotal } from "./bills.ts"
import { between, bookOf, total } from "./book.ts"
import { budgetPlan } from "./budget.ts"
import { monthName, monthOf, shiftDay } from "./dates.ts"
import { count, formatPesoWhole as pesos, roundDown } from "./format.ts"
import type { Data } from "./model.ts"

export type DayLine = { main: string; amount: string | null; detail: string; tone: "good" | "plain" | "over" }

export function dayLine(data: Data, date: string, today: string): DayLine {
  const book = bookOf(data.entries)
  const spent = total(between(book.spends, date, date))
  if (date !== today) {
    // A past day against your usual one: the middle of the 28 days before it, bills apart.
    const before = new Map<string, number>()
    for (const s of between(book.spends, shiftDay(date, -28), shiftDay(date, -1))) if (s.category !== "bills") before.set(s.date, (before.get(s.date) ?? 0) + s.amount)
    const days = [...before.values()].sort((a, b) => a - b)
    const usual = days.length >= 7 ? days[days.length >> 1] : 0
    const detail = !spent
      ? "Nothing spent"
      : !usual
        ? "That day"
        : spent >= usual * 1.5
          ? `About ${Math.round((spent / usual) * 2) / 2} times a usual day`
          : spent <= usual * 0.6
            ? "Lighter than a usual day"
            : "About a usual day"
    return { main: spent ? "spent" : "", amount: spent ? pesos(spent) : null, detail, tone: "plain" }
  }
  const month = monthName(today)
  const plan = budgetPlan(data, monthOf(today), today, dueTotal(billsOf(data, today), today))
  if (!plan) return { main: `spent in ${month}`, amount: pesos(book.months.get(monthOf(today))?.spent ?? 0), detail: "Set a budget to see what's safe each day", tone: "plain" }
  const rest = `${pesos(Math.abs(plan.left))} ${plan.left < 0 ? "over" : "left"} in ${month}`
  if (plan.left < 0) return { main: `over ${month}'s budget`, amount: pesos(-plan.left), detail: `${count(plan.daysLeft, "day")} to go. Basics only keeps it from growing`, tone: "over" }
  const left = plan.perDay - total(between(book.spends, date, date).filter((s) => s.category !== "bills"))
  const due = plan.due ? `, ${pesos(plan.due)} of it for bills` : ""
  if (left >= 0) return { main: "left for today", amount: pesos(roundDown(left)), detail: `${rest}${due}`, tone: "good" }
  // Over the day's share isn't over the budget: say what tomorrow looks like instead of scolding.
  const after = plan.daysLeft - 1
  const next = after > 0 ? Math.max(0, (plan.left - plan.due) / after) : 0
  return { main: "more than today's share", amount: pesos(-left), detail: after > 0 ? `${pesos(roundDown(next))} a day from tomorrow still works` : rest, tone: "plain" }
}
