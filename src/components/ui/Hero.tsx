import type { CSSProperties } from "react"

import { cx } from "@/lib/cx"

/** The one big figure on a screen, always on one line. `room` is how much of the width it may use. */
export function Hero({ children, room, className }: { children: string; room?: string; className?: string }) {
  return (
    <span className={cx("block hero whitespace-nowrap", className)} style={{ "--long": children.length, ...(room ? { "--room": room } : {}) } as CSSProperties}>
      {children}
    </span>
  )
}
