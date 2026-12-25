// Money news, for whoever switches it on. The choice and the last list stay on this phone, apart from the notebook and out
// of backups. It asks at most every six hours, only while Insights is open, and a failure is silent: the last list stays.
import { useEffect, useState, useSyncExternalStore } from "react"

import { readNews, type News } from "@/lib/news"

const [ON, KEPT, TRIED] = ["tally:news-on", "tally:news", "tally:news-tried"]
const FRESH = 6 * 3_600_000
const AGAIN = 1_800_000 // after an answer that was no use

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Full or blocked: news is the last thing worth keeping.
  }
}

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const newsOn = () => read(ON) === "1"
export function setNews(on: boolean) {
  write(ON, on ? "1" : null)
  write(TRIED, null)
  if (!on) write(KEPT, null)
  for (const listener of listeners) listener()
}

/** Whether to ask now. By this phone's clock, not the list's date: a list can be a day old when it gets here. */
function isDue(now: number) {
  const tried = Number(read(TRIED))
  return !(tried > 0 && tried <= now && now - tried < FRESH)
}

function kept(): News | null {
  try {
    return readNews(JSON.parse(read(KEPT) ?? "null"))
  } catch {
    return null
  }
}

/** The last list, refreshed when it's due. Null while it's off, or before there is one. */
export function useNews(): News | null {
  const on = useSyncExternalStore(subscribe, newsOn)
  const [news, setList] = useState(kept)
  useEffect(() => {
    const now = Date.now()
    if (!on || !isDue(now)) return
    let here = true
    write(TRIED, String(now))
    // The same request for everyone: no parameters, no cookies, no page it came from.
    fetch("/api/news", { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000) })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        const next = readNews(body)
        if (!next) throw new Error("not a list")
        // Switched off while it was on its way, or nothing in it: what's here stays as it is.
        if (!newsOn() || (!next.items.length && kept()?.items.length)) return
        write(KEPT, JSON.stringify({ v: 1, ...next }))
        if (here) setList(next)
      })
      .catch(() => newsOn() && write(TRIED, String(now - FRESH + AGAIN)))
    return () => void (here = false)
  }, [on])
  return on ? news : null
}
