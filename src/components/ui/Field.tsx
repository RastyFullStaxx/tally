import { useId, type ChangeEvent, type ComponentProps, type CSSProperties, type FocusEvent, type ReactNode } from "react"

import { DownIcon } from "@/components/icons"
import { cx } from "@/lib/cx"

const BOX = "h-11 w-full min-w-0 rounded-control bg-press px-3 text-ink focus-visible:outline-2 focus-visible:outline-gold"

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

/** The phone's own picker, with the arrow that tells it from a text field. */
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <span className={cx("relative block min-w-0", className)}>
      <select className={cx(BOX, "appearance-none truncate pr-9")} {...props} />
      <DownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-faint" />
    </span>
  )
}

/** "34000" shown as "34,000". Anything that isn't a plain number yet is shown as typed. */
const grouped = (text: string) => (/^\d{4,}(\.\d*)?$/.test(text) ? text.replace(/\d(?=(\d{3})+(\.|$))/g, "$&,") : text)

/** A tap on an amount selects all of it, so typing replaces it. The next tap places the cursor. */
const selectAll = ({ currentTarget: input }: FocusEvent<HTMLInputElement>) => requestAnimationFrame(() => input.setSelectionRange(0, input.value.length))

/**
 * Takes the commas back out of what was typed. They return when it's shown, and the cursor stays where it was, counted from
 * the end. Deleting just after a comma deletes the digit before it: the comma itself would only come back.
 */
function withoutCommas({ currentTarget: input, nativeEvent }: ChangeEvent<HTMLInputElement>, before: string): string {
  const cursor = input.selectionEnd ?? input.value.length
  const after = input.value.length - cursor
  const onlyComma = input.value.replaceAll(",", "") === before && (nativeEvent as InputEvent).inputType === "deleteContentBackward"
  input.value = (onlyComma ? input.value.slice(0, cursor - 1) + input.value.slice(cursor) : input.value).replaceAll(",", "")
  if (after) requestAnimationFrame(() => input.setSelectionRange(input.value.length - after, input.value.length - after))
  return input.value
}

const AMOUNT = { inputMode: "decimal", autoComplete: "off", enterKeyHint: "done", onFocus: selectAll } as const

/** Pesos in a field: the sign stays put, the keyboard is the number one. What `onChange` hands on has no commas. */
export function PesoField({ label, className, value, onChange, ...props }: Omit<ComponentProps<"input">, "type" | "inputMode" | "value"> & { label: string; value: string }) {
  return (
    <label className={cx("flex h-11 min-w-0 items-center gap-1 rounded-control bg-press px-3 focus-within:outline-2 focus-within:outline-gold", className)}>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="text-faint">
        ₱
      </span>
      <input
        {...AMOUNT}
        value={grouped(value)}
        onChange={(e) => {
          withoutCommas(e, value)
          onChange?.(e)
        }}
        className="w-full min-w-0 bg-transparent text-ink money outline-none"
        {...props}
      />
    </label>
  )
}

type BigProps = Omit<ComponentProps<"input">, "value" | "onChange"> & { value: string; onText: (text: string) => void; label: string; invalid?: boolean }

/** The one big amount a sheet is about. It grows with what's typed, and says what to do while it's empty. */
export function BigPeso({ value, onText, label, invalid, ...props }: BigProps) {
  const shown = grouped(value)
  return (
    <div>
      <label className="flex min-h-16 items-center justify-center hero" style={{ "--long": Math.max(shown.length, 6) + 1 } as CSSProperties}>
        <span aria-hidden className="font-medium opacity-70">
          ₱
        </span>
        {/* As wide as what's in it, which only text can say: a hidden copy of it sets the width. */}
        <span className={cx("relative max-w-[74vw] border-b-2", shown ? "border-transparent" : "border-gold")}>
          <span aria-hidden className="invisible whitespace-pre">
            {shown || "0"}
          </span>
          <input
            aria-label={label}
            aria-invalid={invalid}
            {...props}
            {...AMOUNT}
            value={shown}
            onChange={(e) => onText(withoutCommas(e, value))}
            placeholder="0"
            className={cx("absolute inset-y-0 left-0 w-[calc(100%+4px)] bg-transparent text-[length:inherit] tracking-[inherit] caret-gold outline-none", invalid && "text-coral")}
          />
        </span>
      </label>
      {!shown && (
        <p aria-hidden className="text-center text-small text-muted">
          Tap to type an amount
        </p>
      )}
    </div>
  )
}
