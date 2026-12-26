import { useState } from "react"

import { LinkIcon } from "@/components/icons-more"
import { Switch } from "@/components/ui/Choice"
import { TOPICS, type Topic } from "@/lib/advice/rules"
import { fact, FACT_GROUPS } from "@/lib/advice/sources"
import { fullDate } from "@/lib/dates"
import { withMuted } from "@/lib/changes"
import type { Data } from "@/lib/model"
import { Frame } from "@/sheets/Frame"
import { newsOn, setNews } from "@/store/news"
import { change } from "@/store/notebook"

/** What the advisor may bring up, the news, and the official rules it cites. */
export function WatchSheet({ data, today }: { data: Data; today: string }) {
  const [news, setOn] = useState(newsOn)
  const muted = data.muted ?? []
  const toggle = (topic: Topic, on: boolean) => change((d) => withMuted(d, on ? (d.muted ?? []).filter((t) => t !== topic) : [...(d.muted ?? []), topic], Date.now()))
  const groups = FACT_GROUPS.map(([title, ids]) => ({ title, facts: ids.map((id) => fact(id, today)).filter((f) => f !== null) })).filter((g) => g.facts.length)
  return (
    <Frame title="What Tally watches" tall>
      <div className="divide-y divide-rule rounded-card bg-press px-3">
        {(Object.keys(TOPICS) as Topic[]).map((topic) => (
          <Switch key={topic} checked={!muted.includes(topic)} onChange={(on) => toggle(topic, on)} hint={TOPICS[topic][1]}>
            {TOPICS[topic][0]}
          </Switch>
        ))}
      </div>
      <p className="mt-2 text-small text-faint">
        If you've typed what's in hand, Tally always says when it won't last until payday. Mark a category as a need under Categories, and Tally won't suggest spending less on it.
      </p>

      <div className="mt-5 rounded-card bg-press px-3">
        <Switch checked={news} onChange={(on) => (setOn(on), setNews(on))} hint="Up to three headlines about prices, fares, power and pay, at the end of Insights">
          Money news
        </Switch>
      </div>
      <p className="mt-2 text-small text-faint">
        The list comes from Tally's own site and is the same for everyone. Nothing from your notebook is sent. As with any site, the host sees that a phone asked. Opening a headline takes you to its
        publisher.
      </p>

      {groups.length > 0 && (
        <section className="mt-6">
          <h3 className="text-row font-semibold">Official rules and figures</h3>
          <p className="text-small text-muted">For the Philippines. General information, not advice about your case.</p>
          {groups.map(({ title, facts }) => (
            <div key={title} className="mt-3">
              <h4 className="text-small text-faint">{title}</h4>
              <ul className="divide-y divide-rule">
                {facts.map((f) => (
                  <li key={f.url + f.line}>
                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 py-2 active:opacity-70">
                      <span className="min-w-0 flex-1">
                        <span className="block text-row">{f.line}</span>
                        <span className="block text-small text-faint">
                          {f.source}, checked {fullDate(f.checked, today)}
                        </span>
                      </span>
                      <LinkIcon className="size-4 shrink-0 text-faint" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </Frame>
  )
}
