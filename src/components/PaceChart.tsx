import { useState, type PointerEvent } from "react"

import { formatPesoWhole as pesos, formatShort } from "@/lib/format"
import type { Forecast } from "@/lib/forecast"

type Props = {
  daily: readonly number[] // spending by day
  day: number // days gone
  budget: number | null
  forecast: Forecast | null // only for this month
  monthLabel: string
}

/**
 * The month as one line: what's been spent, the budget as a dashed line across, and where it's likely to end. Drag along
 * it to read any day. Straight segments, because spending happens in steps, not curves.
 */
export function PaceChart({ daily, day, budget, forecast, monthLabel }: Props) {
  const [at, setAt] = useState<number | null>(null)
  const days = daily.length
  const spent: number[] = []
  for (const n of daily.slice(0, day)) spent.push((spent.at(-1) ?? 0) + n)
  const last = spent.at(-1) ?? 0
  const range = forecast?.trust === "range" && day < days ? forecast : null
  const point = forecast && forecast.trust !== "none" && day < days ? forecast.total : null
  const top = Math.max(budget ?? 0, last, range?.high ?? 0, point ?? 0, 100) * 1.06
  const x = (d: number) => ((d - 1) / Math.max(1, days - 1)) * 100
  const y = (n: number) => 100 - (Math.max(0, n) / top) * 100
  const line = spent.map((n, i) => `${x(i + 1).toFixed(2)},${y(n).toFixed(2)}`).join(" L")
  const shown = at ?? day
  const value = spent[Math.min(shown, day) - 1] ?? 0

  const read = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setAt(Math.min(day, Math.max(1, Math.round(((event.clientX - box.left) / box.width) * (days - 1)) + 1)))
  }

  const says = `${pesos(last)} spent by day ${day}${budget ? ` of a ${pesos(budget)} budget` : ""}${point ? `, likely to end near ${pesos(point)}` : ""}`
  return (
    <figure>
      <figcaption className="mb-1 flex h-5 items-center justify-between text-small text-muted money">
        <span>
          {monthLabel} {Math.min(shown, day)}: <span className="font-medium text-ink">{pesos(value)}</span>
        </span>
        {at && daily[at - 1] !== 0 && <span>{pesos(daily[at - 1])} that day</span>}
      </figcaption>
      <div
        role="img"
        aria-label={says}
        onPointerDown={read}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons > 0) && read(e)}
        onPointerLeave={() => setAt(null)}
        onPointerUp={() => setAt(null)}
        onPointerCancel={() => setAt(null)}
        className="relative h-32 touch-pan-y"
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <defs>
            <linearGradient id="spent-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--spent)" stopOpacity="0.26" />
              <stop offset="1" stopColor="var(--spent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {range && <path d={`M${x(day)},${y(last)} L100,${y(range.high)} L100,${y(range.low)} Z`} fill="var(--spent)" opacity="0.14" />}
          {line && <path d={`M${x(1)},100 L${line} L${x(day)},100 Z`} fill="url(#spent-fill)" />}
          {budget && <path d={`M0,${y(budget)} L100,${y(budget)}`} stroke="var(--faint)" strokeWidth="1.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
          {point && (
            <path d={`M${x(day)},${y(last)} L100,${y(point)}`} stroke="var(--spent)" strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" opacity="0.7" vectorEffect="non-scaling-stroke" />
          )}
          {line && <path d={`M${line}`} fill="none" stroke="var(--spent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {at && <path d={`M${x(shown)},0 L${x(shown)},100`} stroke="var(--rule)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        </svg>
        {day > 0 && <span aria-hidden className="absolute size-3 -translate-1/2 rounded-full border-2 border-card bg-spent" style={{ left: `${x(shown)}%`, top: `${y(value)}%` }} />}
        {budget && (
          <span aria-hidden className="absolute right-0 -translate-y-full pb-0.5 text-tiny text-faint" style={{ top: `${y(budget)}%` }}>
            Budget {formatShort(budget)}
          </span>
        )}
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between text-tiny text-faint">
        <span>1</span>
        <span>{Math.round(days / 2)}</span>
        <span>{days}</span>
      </div>
    </figure>
  )
}
