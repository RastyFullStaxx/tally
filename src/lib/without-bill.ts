// Stopping a bill. Apart from `bills.ts`, which Today needs, because only the Bills sheet and a card's button do it.
import { foundBills, type Bill } from "./bills.ts"
import { withoutPlanned, withPlanned } from "./ledger.ts"
import { withBill } from "./changes.ts"
import type { Data } from "./model.ts"

/**
 * The notebook without a bill, and the way back. One you added is removed, and what Tally would then find in its payments isn't
 * a bill either. One it found is remembered as not a bill.
 */
export function withoutBill(data: Data, bill: Bill, today: string, now: number): { data: Data; back: (data: Data, now: number) => Data } {
  const { plan } = bill
  const before = new Map(Object.entries(data.bills ?? {}))
  const found = (d: Data) => foundBills(d, today).map((b) => b.key)
  const had = new Set(found(data))
  const without = plan ? withoutPlanned(data, plan.id, now) : data
  const not = plan ? found(without).filter((key) => !had.has(key)) : [bill.key]
  return {
    data: not.reduce((d, key) => withBill(d, key, "not", now), without),
    back: (d, at) => not.reduce((all, key) => withBill(all, key, before.get(key) ?? null, at), plan ? withPlanned(d, { ...plan, at }) : d),
  }
}
