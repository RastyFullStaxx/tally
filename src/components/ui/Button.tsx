import type { ComponentProps, ReactNode } from "react"

import { cx } from "@/lib/cx"

const KIND = {
  primary: "bg-gold-fill text-on-gold font-semibold",
  quiet: "bg-press text-ink font-medium",
  soft: "bg-press text-gold font-medium",
  plain: "text-gold font-medium active:bg-press",
  danger: "text-coral font-medium active:bg-press",
}
const SIZE = {
  // 44px is the smallest anything pressable gets. A small button looks smaller and reaches past its edges.
  large: "min-h-12 px-5 text-body",
  medium: "min-h-11 px-4 text-row",
  small: "relative min-h-9 px-3 text-row after:absolute after:-inset-1",
}

type Props = ComponentProps<"button"> & { kind?: keyof typeof KIND; size?: keyof typeof SIZE; full?: boolean }

export function Button({ kind = "primary", size = "medium", full, className, ...props }: Props) {
  return (
    <button
      type="button"
      className={cx("inline-flex max-w-full shrink-0 pressable items-center justify-center gap-1.5 rounded-control disabled:opacity-45", KIND[kind], SIZE[size], full && "w-full", className)}
      {...props}
    />
  )
}

/** A 44px target around one icon. The label is what it does, and is read aloud. */
export function IconButton({ label, className, children, ...props }: Omit<ComponentProps<"button">, "aria-label"> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx("flex size-11 shrink-0 pressable items-center justify-center rounded-full text-title text-muted active:bg-press disabled:opacity-35", className)}
      {...props}
    >
      {children}
    </button>
  )
}
