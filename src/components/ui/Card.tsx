import type { ComponentProps, ReactNode } from "react"

import { cx } from "@/lib/cx"

/** One subject on one surface. */
export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section className={cx("rounded-card bg-card px-4 py-3.5", className)} {...props} />
}

/** A card's title, with room for one quiet action beside it. */
export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="-mt-1 -mr-2 flex min-h-9 flex-wrap items-center justify-between gap-x-2">
      <h2 className="min-w-0 text-row font-semibold">{children}</h2>
      {action}
    </div>
  )
}

/** A full-width row that opens something. */
export function RowButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cx("-mx-2 flex min-h-11 w-[calc(100%+1rem)] flex-wrap items-center gap-x-3 rounded-control px-2 text-left text-row transition-colors active:bg-press", className)}
      {...props}
    />
  )
}
