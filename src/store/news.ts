// Money news, for whoever switches it on. The choice and the last list stay on this phone, apart from the notebook and out
// of backups. It asks at most every six hours, only while Insights is open, and a failure is silent: the last list stays.
import { useEffect, useState } from "react"

import { readNews, type News } from "@/lib/news"

const [ON, KEPT] = ["tally:news-on", "tally:news"]
const FRESH = 6 * 3_600_000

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

export const newsOn = () => read(ON) === "1"
export function setNews(on: boolean) {
  write(ON, on ? "1" : null)
  if (!on) write(KEPT, null)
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
  const [news, setList] = useState(() => (newsOn() ? kept() : null))
  useEffect(() => {
    if (!newsOn()) return
    const last = kept()
    if (last && Date.now() - Date.parse(last.at) < FRESH) return
    let here = true
    // The same request for everyone: no parameters, no cookies, no page it came from.
    fetch("/api/news", { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(6000) })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        const next = readNews(body)
        if (!next) return
        write(KEPT, JSON.stringify({ v: 1, ...next }))
        if (here) setList(next)
      })
      .catch(() => {})
    return () => void (here = false)
  }, [])
  return news
}
