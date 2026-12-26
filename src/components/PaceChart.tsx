import { useState, type PointerEvent } from "react"

import { cx } from "@/lib/cx"
import { pad, shortDate } from "@/lib/dates"
import { formatPesoWhole as pesos, formatShort } from "@/lib/format"
import type { Forecast } from "@/lib/forecast"

type Props = {
  month: string
  daily: readonly number[] // spending by day
  day: number // days gone
  from?: number // the day the notebook begins, when that's in this month: the days before it weren't free, they weren't written
  budget: number | null
  forecast: Forecast | null // only for this month
}

/**
 * The month as one line: what's been spent, the budget as a dashed line across, and where it's likely to end. Drag along
 * it to read any day. Straight segments, because spending happens in steps, not curves.
 */
export function PaceChart({ month, daily, day, from = 1, budget, forecast }: Props) {
  const [at, setAt] = useState<number | null>(null)
  const days = daily.length
  const spent: number[] = []
  for (const n of daily.slice(0, day)) spent.push((spent.at(-1) ?? 0) + n)
  const last = spent.at(-1) ?? 0
  const going = day < days
  const range = forecast?.trust === "range" && going ? forecast : null
  const point = forecast && forecast.trust !== "none" && going ? forecast.total : null
  const top = Math.max(budget ?? 0, last, range?.high ?? 0, point ?? 0, 100) * 1.06
  const x = (d: number) => ((d - 1) / Math.max(1, days - 1)) * 100
  const y = (n: number) => 100 - (Math.max(0, n) / top) * 100
  const line = spent
    .slice(from - 1)
    .map((n, i) => `${x(i + from).toFixed(2)},${y(n).toFixed(2)}`)
    .join(" L")
  const shown = Math.min(at ?? day, day)
  const value = spent[shown - 1] ?? 0

  const read = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setAt(Math.min(day, Math.max(from, Math.round(((event.clientX - box.left) / box.width) * (days - 1)) + 1)))
  }

  const says = `${pesos(last)} spent by day ${day}${budget ? ` of a ${pesos(budget)} budget` : ""}${point ? `, likely to end near ${pesos(point)}` : ""}`
  return (
    <figure>
      {/* The right side says where the dashed line is going, until a finger asks about one day. */}
      <figcaption className="mb-2 flex items-baseline justify-between gap-3 text-small text-muted money">
        <span className="min-w-0">
          <span className="text-row font-semibold text-ink">{pesos(value)}</span> {at || going ? `by ${shortDate(`${month}-${pad(shown)}`)}` : "in all"}
        </span>
        <span className="text-right">{at ? `${pesos(daily[at - 1])} that day` : point ? `likely about ${pesos(Math.round(point / 10000) * 10000)}` : ""}</span>
      </figcaption>
      <div
        role="img"
        aria-label={says}
        onPointerDown={read}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons > 0) && read(e)}
        onPointerLeave={() => setAt(null)}
        onPointerUp={() => setAt(null)}
        onPointerCancel={() => setAt(null)}
        className="relative h-24 touch-pan-y"
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <path d="M0,100 L100,100" stroke="var(--rule)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          {range && <path d={`M${x(day)},${y(last)} L100,${y(range.high)} L100,${y(range.low)} Z`} fill="var(--spent)" opacity="0.12" />}
          {line && <path d={`M${x(from)},100 L${line} L${x(day)},100 Z`} fill="var(--spent)" opacity="0.18" />}
          {budget && <path d={`M0,${y(budget)} L100,${y(budget)}`} stroke="var(--faint)" strokeWidth="1.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
          {point && (
            <path d={`M${x(day)},${y(last)} L100,${y(point)}`} stroke="var(--spent)" strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" opacity="0.7" vectorEffect="non-scaling-stroke" />
          )}
          {line && <path d={`M${line}`} fill="none" stroke="var(--spent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {at && <path d={`M${x(shown)},0 L${x(shown)},100`} stroke="var(--rule)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        </svg>
        {day > 0 && <span aria-hidden className="absolute size-3 -translate-1/2 rounded-full border-2 border-card bg-spent" style={{ left: `${x(shown)}%`, top: `${y(value)}%` }} />}
        {/* At the left, where the month's own line is still low. */}
        {budget && (
          <span aria-hidden className={cx("absolute left-0 text-tiny text-faint", y(budget) < 20 ? "pt-1" : "-translate-y-full pb-0.5")} style={{ top: `${y(budget)}%` }}>
            Budget {formatShort(budget)}
          </span>
        )}
      </div>
      <div aria-hidden className="relative mt-1.5 flex justify-between text-tiny text-faint money">
        <span>1</span>
        {going && day > 3 && day < days - 2 && (
          <span className="absolute -translate-x-1/2 font-medium text-gold" style={{ left: `${x(day)}%` }}>
            {day}
          </span>
        )}
        <span>{days}</span>
      </div>
    </figure>
  )
}
