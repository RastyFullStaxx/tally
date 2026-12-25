// Headlines about everyday costs, for whoever wants them. The list is the same for everyone and is fetched from Tally's own
// address; which three matter is worked out here, on the phone, from what the notebook holds. Nothing in it is trusted:
// titles are only ever shown as text, and a link has to go to the publisher it names.
import { between, bookOf } from "./book.ts"
import { shiftDay } from "./dates.ts"
import type { Data } from "./model.ts"

const TOPICS = ["scam", "benefits", "wages", "fuel", "power", "fares", "banks", "prices"] as const
export type NewsTopic = (typeof TOPICS)[number]
export type Headline = { id: string; topic: NewsTopic; title: string; url: string; source: string; at: string }
export type News = { at: string; items: Headline[] }

const PUBLISHERS: Record<string, string> = { "GMA News Online": "www.gmanetwork.com" }
const DAYS = 14
const DAY = 86_400_000

const linkOf = (text: string) => {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

const isHeadline = (x: unknown): x is Headline => {
  if (!x || typeof x !== "object") return false
  const h = x as Record<string, unknown>
  if (![h.id, h.title, h.url, h.source, h.at].every((v) => typeof v === "string") || !TOPICS.includes(h.topic as NewsTopic)) return false
  const link = linkOf(h.url as string)
  const host = Object.hasOwn(PUBLISHERS, h.source as string) ? PUBLISHERS[h.source as string] : undefined
  return !!host && link?.protocol === "https:" && link.host === host && !link.username && (h.title as string).length <= 200 && !Number.isNaN(Date.parse(h.at as string))
}

/** A list from outside, rebuilt from what checks out. Null when it isn't one. */
export function readNews(x: unknown): News | null {
  if (!x || typeof x !== "object") return null
  const { v, at, items } = x as { v?: unknown; at?: unknown; items?: unknown }
  if (v !== 1 || typeof at !== "string" || Number.isNaN(Date.parse(at)) || !Array.isArray(items)) return null
  return { at, items: items.filter(isHeadline).slice(0, 20).map(({ id, topic, title, url, source, at }) => ({ id, topic, title, url, source, at })) } // prettier-ignore
}

/** What each topic touches in a notebook. The others are for everyone. */
const TOUCHES: Partial<Record<NewsTopic, (s: { base: string; note: string }) => boolean>> = {
  fuel: (s) => /\b(gas|gasolina|gasoline|diesel|petron|shell|caltex|fuel)\b/i.test(s.note),
  fares: (s) => s.base === "transport",
  power: (s) => /\b(meralco|kuryente|electric\w*|maynilad|water|tubig)\b/i.test(s.note),
  prices: (s) => s.base === "food" || s.base === "groceries",
}

/** Up to three headlines, one a topic: what you spend on first, then the newest. */
export function pickNews(news: News, data: Pick<Data, "entries">, today: string, now: number): Headline[] {
  const spends = between(bookOf(data.entries).spends, shiftDay(today, -60), today)
  const matters = (topic: NewsTopic) => {
    const is = TOUCHES[topic]
    return !is ? 1 : spends.filter(is).length >= 3 ? 2 : 0
  }
  const seen = new Set<NewsTopic>()
  return news.items
    .filter((h) => now - Date.parse(h.at) < DAYS * DAY)
    .map((h) => ({ h, score: matters(h.topic) }))
    .sort((a, b) => b.score - a.score || (a.h.at < b.h.at ? 1 : -1))
    .filter(({ h }) => !seen.has(h.topic) && seen.add(h.topic))
    .slice(0, 3)
    .map(({ h }) => h)
}
