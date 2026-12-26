// What bills come to over time: in a month that's planned ahead, and in any month. Apart from `bills.ts`, which Today needs.
import { dateAt, payable, type Bill, type Due } from "./bills.ts"
import { monthOf } from "./dates.ts"
import { PER_YEAR } from "./model.ts"

/** What each takes in a month, a weekly one four times and a third. One with a single payment isn't something a month costs. */
export const aMonth = (bills: readonly Bill[]) => bills.filter((b) => b.left !== 0 && b.times !== 1).map((bill) => ({ bill, amount: (bill.amount * PER_YEAR[bill.every]) / 12 }))

/** Every payment that falls in a later month. Payments due before it count as made, so an installment stops when it should. */
export function dueIn(bills: readonly Bill[], month: string): Due[] {
  const list: { bill: Bill; date: string }[] = []
  for (const bill of bills) {
    let left = bill.left ?? Infinity
    for (let k = 0, date = bill.due; left > 0 && monthOf(date) <= month; date = dateAt(bill.every, bill.due, ++k), left--) list.push({ bill, date })
  }
  return payable(list).filter((d) => monthOf(d.date) === month)
}
