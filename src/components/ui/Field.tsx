import { useId, type ComponentProps, type CSSProperties, type ReactNode } from "react"

import { cx } from "@/lib/cx"

const BOX = "h-11 w-full min-w-0 rounded-control bg-press px-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-gold"

/** A labelled text field. The label stays visible, so what a filled field means never has to be remembered. */
export function Field({ label, hint, error, className, ...props }: ComponentProps<"input"> & { label: string; hint?: ReactNode; error?: string | null }) {
  const id = useId()
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block text-small text-muted">
        {label}
      </label>
      <input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-help` : undefined} className={BOX} {...props} />
      {(error || hint) && (
        <p id={`${id}-help`} className={cx("mt-1 text-small", error ? "text-coral" : "text-faint")}>
          {error || hint}
        </p>
      )}
    </div>
  )
}

/** Pesos in a field: the sign stays put, the keyboard is the number one. */
export function PesoField({ label, className, ...props }: Omit<ComponentProps<"input">, "type" | "inputMode"> & { label: string }) {
  return (
    <label className={cx("flex h-11 min-w-0 items-center gap-1 rounded-control bg-press px-3 focus-within:outline-2 focus-within:outline-gold", className)}>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="text-faint">
        ₱
      </span>
      <input inputMode="decimal" autoComplete="off" enterKeyHint="done" className="w-full min-w-0 bg-transparent text-ink money outline-none" {...props} />
    </label>
  )
}

/** "34000" shown as "34,000". Anything that isn't a plain number yet is shown as typed. */
const grouped = (text: string) => (/^\d{4,}(\.\d*)?$/.test(text) ? text.replace(/\d(?=(\d{3})+(\.|$))/g, "$&,") : text)

type BigProps = Omit<ComponentProps<"input">, "value" | "onChange"> & { value: string; onText: (text: string) => void; label: string; invalid?: boolean }

/** The one big amount a sheet is about. It grows with what's typed and keeps its thousands apart. */
export function BigPeso({ value, onText, label, invalid, placeholder = "0", ...props }: BigProps) {
  const shown = grouped(value)
  return (
    <label className="flex min-h-16 items-center justify-center gap-1 text-hero font-semibold">
      <span aria-hidden className="text-faint">
        ₱
      </span>
      <input
        value={shown}
        onChange={(e) => onText(e.target.value.replaceAll(",", ""))}
        aria-label={label}
        aria-invalid={invalid}
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="done"
        placeholder={placeholder}
        style={{ width: `${Math.max(shown.length || placeholder.length, 1) + 0.4}ch`, "--long": Math.max(shown.length, 6) + 1 } as CSSProperties}
        className={cx("max-w-[74vw] bg-transparent hero outline-none", invalid && "text-coral")}
        {...props}
      />
    </label>
  )
}
