import { cx } from "@/lib/cx"
import { monthName, pad, weekday } from "@/lib/dates"
import { formatShort } from "@/lib/format"
import type { MonthBook } from "@/lib/book"

const DAYS = ["S", "M", "T", "W", "T", "F", "S"] // Sunday first, as calendars are in the Philippines
// How strong each step of the shade is over the card. The text on top keeps its contrast on all of them.
const STEPS = [0, 13, 26, 42]

type Props = {
  month: MonthBook
  today: string
  selected?: string
  /** Days marked "nothing spent". */
  quiet?: readonly string[]
  onPick: (date: string) => void
}

/** A month of days. Each one's shade says how much went out without bills, its number how much in all. */
export function Heatmap({ month, today, selected, quiet = [], onPick }: Props) {
  const everyday = [...month.daily]
  for (const s of month.spends) if (s.base === "bills") everyday[Number(s.date.slice(8, 10)) - 1] -= s.amount
  // Quarters of this month's own spending days, so the shades mean something for any budget.
  const sorted = everyday.filter((n) => n > 0).sort((a, b) => a - b)
  const cut = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0
  const shade = (n: number) => (n <= 0 ? 0 : n >= cut(0.8) ? 3 : n >= cut(0.4) ? 2 : 1)

  return (
    <div>
      <div aria-hidden className="grid grid-cols-7 pb-1 text-center text-tiny text-faint">
        {DAYS.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: weekday(`${month.key}-01`) }, (_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {month.daily.map((amount, i) => {
          const date = `${month.key}-${pad(i + 1)}`
          const isToday = date === today
          return (
            <button
              key={date}
              type="button"
              disabled={date > today}
              onClick={() => onPick(date)}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={selected === undefined ? undefined : date === selected}
              className={cx(
                "flex h-12 pressable flex-col items-center justify-center rounded-chip disabled:text-faint disabled:opacity-40",
                date === selected && "outline-2 -outline-offset-2 outline-gold"
              )}
              style={{ background: `color-mix(in oklab, var(--heat) ${STEPS[shade(everyday[i])]}%, transparent)` }}
            >
              <span className={cx("text-small", isToday ? "rounded-full bg-gold-fill px-1 font-semibold text-on-gold" : amount ? "font-medium" : "text-muted")}>{i + 1}</span>
              <span className="sr-only"> {monthName(month.key)}, </span>
              <span className="h-3.5 text-[length:min(var(--text-tiny),3vw)] leading-[1.27] money">
                {amount ? formatShort(amount) : quiet.includes(date) ? "0" : ""}
                <span className="sr-only">{amount || quiet.includes(date) ? " pesos spent" : "nothing logged"}</span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
