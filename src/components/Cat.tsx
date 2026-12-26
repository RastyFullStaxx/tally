// Tally's cat. Still pictures for moments, and one that lives on the notebook's top edge and moves a little.
import { useEffect, useState, useSyncExternalStore } from "react"

import { cx } from "@/lib/cx"

export type Pose = "hello" | "ready" | "thinking" | "saving" | "celebration" | "reassurance" | "peeking" | "backup" | "resting" | "planning" | "sharing"

/** A still picture. The text beside it says everything, so it's hidden from screen readers. */
export function Cat({ pose, size = 96, className }: { pose: Pose; size?: number; className?: string }) {
  return (
    <img
      src={`/art/cat-${pose}.webp`}
      alt=""
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className={cx("cat shrink-0 object-contain select-none", className)}
      style={{ width: size, height: size }}
    />
  )
}

const CLIPS = { idle: { frames: 16, ms: 1600 }, wave: { frames: 16, ms: 1200 } } as const
const IDLE_AFTER = 9000

function watchMotion(change: () => void) {
  const media = matchMedia("(prefers-reduced-motion: reduce)")
  media.addEventListener("change", change)
  document.addEventListener("visibilitychange", change)
  return () => {
    media.removeEventListener("change", change)
    document.removeEventListener("visibilitychange", change)
  }
}

/**
 * The cat that sits on the notebook. It blinks now and then, waves when tapped, and keeps still while you type, while a
 * sheet is open, when the app is in the background, and for anyone who asked for less motion.
 */
export function LiveCat({ still, moves, size = 84 }: { still: boolean; moves: boolean; size?: number }) {
  const awake = useSyncExternalStore(watchMotion, () => !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches)
  const [clip, setClip] = useState<keyof typeof CLIPS | null>(null)
  const [ready, setReady] = useState<string | null>(null)
  const quiet = still || !moves || !awake
  const playing = quiet ? null : clip

  useEffect(() => {
    if (quiet || clip) return
    const timer = setTimeout(() => setClip("idle"), IDLE_AFTER)
    return () => clearTimeout(timer)
  }, [quiet, clip])

  return (
    <button
      type="button"
      aria-label="Say hello to Tally"
      onClick={() => moves && setClip("wave")}
      className="cat relative block shrink-0 overflow-hidden outline-offset-0"
      style={{ width: size, height: size }}
    >
      <img src="/art/cat-sit.webp" alt="" draggable={false} className={cx("absolute inset-0 size-full object-contain", playing && ready === playing && "invisible")} />
      {playing && (
        <img
          key={playing}
          src={`/art/cat-${playing}-strip.webp`}
          alt=""
          draggable={false}
          onLoad={() => setReady(playing)}
          onError={() => setClip(null)}
          onAnimationEnd={() => setClip(null)}
          className={cx("strip absolute inset-y-0 left-0", ready !== playing && "invisible")}
          style={{ width: size * CLIPS[playing].frames, animation: ready === playing ? `strip ${CLIPS[playing].ms}ms steps(${CLIPS[playing].frames}) 1 both` : "none" }}
        />
      )}
    </button>
  )
}
