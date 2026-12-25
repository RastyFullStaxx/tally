import { cx } from "@/lib/cx"

type Props = {
  /** What it measures, read aloud with `text`. */
  label: string
  text: string
  value: number
  max: number
  /** Money already spoken for (bills still to come), drawn as an outline after `value`. */
  ahead?: number
  /** Where even spending would be by now. */
  mark?: number
  color?: string
  thick?: boolean
}

const percent = (n: number) => `${Math.min(100, Math.max(0, n * 100))}%`

/** A budget bar: solid for spent, an outline for what's coming, a tick for the pace. Past the end it turns to stripes. */
export function Bar({ label, text, value, max, ahead = 0, mark, color = "var(--spent)", thick }: Props) {
  const over = value > max
  const share = max > 0 ? value / max : value > 0 ? 1 : 0
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(max, 1)}
      aria-valuenow={Math.min(Math.max(value, 0), Math.max(max, 1))}
      aria-valuetext={text}
      className={cx("relative w-full", thick ? "h-3" : "h-1.5")}
    >
      <div className="absolute inset-0 overflow-hidden rounded-full bg-track">
        {ahead > 0 && !over && max > 0 && (
          <div className="absolute inset-y-0 rounded-r-full border border-l-0 border-spent/70" style={{ left: percent(share), width: percent(Math.min(ahead / max, 1 - share)) }} />
        )}
        <div
          className={cx("h-full animate-fill rounded-full transition-transform duration-300", over && "over-stripes")}
          style={{ transform: `translateX(calc(${percent(share)} - 100%))`, background: over ? undefined : color }}
        />
      </div>
      {mark !== undefined && max > 0 && !over && (
        <div aria-hidden className={cx("absolute w-0.5 -translate-x-1/2 rounded-full bg-gold", thick ? "-inset-y-1" : "-inset-y-0.5")} style={{ left: percent(mark / max) }} />
      )}
    </div>
  )
}
