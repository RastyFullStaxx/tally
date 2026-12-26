import type { ReactNode } from "react"

import { cx } from "@/lib/cx"

/** A segmented control: a few exclusive choices, all visible. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid rounded-control bg-press p-0.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(5em, 100%), 1fr))" }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <label
            key={o.value}
            className={cx(
              "flex min-h-11 items-center justify-center rounded-control py-1 text-center text-row leading-tight transition-colors has-focus-visible:outline-2 has-focus-visible:outline-gold",
              on ? "bg-chosen font-semibold text-ink ring-1 ring-rule" : "text-muted active:text-ink"
            )}
          >
            <input type="radio" name={label} value={o.value} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
            <span className="min-w-0 px-1">{o.label}</span>
          </label>
        )
      })}
    </div>
  )
}

/** An on/off setting. The real control is a native checkbox switch, which gives iPhone its own tap feedback. */
export function Switch({ checked, onChange, children, hint }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode; hint?: string }) {
  return (
    <label className="flex min-h-12 items-center justify-between gap-4 py-1.5">
      <span className="min-w-0">
        <span className="block text-row">{children}</span>
        {hint && <span className="block text-small text-faint">{hint}</span>}
      </span>
      <span className="relative h-7 w-12 shrink-0">
        <input type="checkbox" {...{ switch: "" }} checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0" />
        <span
          aria-hidden
          className="absolute inset-0 rounded-full bg-off transition-colors peer-checked:bg-gold-fill peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold"
        />
        <span aria-hidden className="absolute top-0.5 left-0.5 size-6 rounded-full bg-knob transition-transform peer-checked:translate-x-5 peer-checked:bg-on-gold" />
      </span>
    </label>
  )
}
