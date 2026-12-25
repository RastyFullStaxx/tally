import type { CSSProperties } from "react"

import { cx } from "@/lib/cx"

/**
 * The one big figure on a screen, always on one line. The peso sign steps back, so the digits are what's read. `room` is
 * how much of the width it may use.
 */
export function Hero({ children, room, className }: { children: string; room?: string; className?: string }) {
  const sign = children.startsWith("₱")
  return (
    <span className={cx("block hero whitespace-nowrap", className)} style={{ "--long": children.length, ...(room ? { "--room": room } : {}) } as CSSProperties}>
      {sign && <span className="font-medium opacity-70">₱</span>}
      {sign ? children.slice(1) : children}
    </span>
  )
}
