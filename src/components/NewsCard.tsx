import { useMemo, useState } from "react"

import { LinkIcon } from "@/components/icons-more"
import { Card, CardTitle } from "@/components/ui/Card"
import { shortDate, localDate } from "@/lib/dates"
import type { Data } from "@/lib/model"
import { pickNews } from "@/lib/news"
import { useNews } from "@/store/news"

/** Up to three headlines as their publisher wrote them. Nothing shows while it's switched off, or when there's none. */
export function NewsCard({ data, today }: { data: Data; today: string }) {
  const news = useNews()
  const [now] = useState(Date.now)
  const items = useMemo(() => (news ? pickNews(news, data, today, now) : []), [news, data, today, now])
  if (!news || !items.length) return null
  return (
    <Card>
      <CardTitle>In the news</CardTitle>
      <ul className="divide-y divide-rule">
        {items.map((h) => (
          <li key={h.id}>
            <a href={h.url} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 py-2 active:opacity-70">
              <span className="min-w-0 flex-1">
                <span className="block text-row">{h.title}</span>
                <span className="block text-small text-faint">
                  {h.source}, {shortDate(localDate(new Date(h.at)))}
                </span>
              </span>
              <LinkIcon className="size-4 shrink-0 text-faint" />
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-small text-faint">Headlines from GMA News Online, GMA Network. Tally doesn't write or check them.</p>
    </Card>
  )
}
