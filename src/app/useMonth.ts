import { useState } from "react"

import { monthName, monthOf, shiftMonth } from "@/lib/dates"
import { tell } from "@/store/ui"

/**
 * The month a screen shows, with the header that steps through them. `turn` is the motion for what's under it, so another
 * month comes in from its own side. `ahead` is how many months past this one it can go.
 */
export function useMonth(today: string, ahead = 0) {
  const now = monthOf(today)
  const last = shiftMonth(now, ahead)
  const [{ picked, turn }, set] = useState<{ picked: string | null; turn: string }>({ picked: null, turn: "" }) // null: this month, whichever that is
  const month = picked && picked <= last ? picked : now
  const show = (next: string) => {
    set({ picked: next === now ? null : next, turn: next > month ? "animate-ahead" : "animate-back" })
    tell(`${monthName(next)} ${next.slice(0, 4)}`)
  }
  return {
    month,
    turn,
    show,
    current: month === now,
    header: {
      over: month.slice(0, 4),
      title: monthName(month),
      previous: { label: "Previous month", go: () => show(shiftMonth(month, -1)) },
      next: { label: "Next month", go: month < last ? () => show(shiftMonth(month, 1)) : null },
      home: month === now ? null : { label: "This month", go: () => show(now), ahead: month > now },
    },
  }
}
