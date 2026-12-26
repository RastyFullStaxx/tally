import type { ComponentProps, ReactNode } from "react"

import { cx } from "@/lib/cx"

/** One subject on one surface, lifted a little off the page. */
export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section className={cx("rounded-card bg-card px-4 py-3.5 shadow-card", className)} {...props} />
}

/** A card's title, with room for one quiet action beside it. A long title takes more lines before the action gives way. */
export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="-mt-1 -mr-3 flex min-h-9 flex-wrap items-center justify-between gap-x-2">
      <h2 className="min-w-0 flex-[1_1_4rem] text-row font-semibold">{children}</h2>
      {action}
    </div>
  )
}

/** A full-width row that opens something. It stays one row: its text takes more lines instead. */
export function RowButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cx("-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-x-3 rounded-control px-2 text-left text-row transition-colors active:bg-press", className)}
      {...props}
    />
  )
}
