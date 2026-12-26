import { useState } from "react"

import { act } from "@/app/act"
import { AlertIcon, DownIcon } from "@/components/icons"
import { BulbIcon, CalendarIcon, CheckCircleIcon, LinkIcon, ThumbDownIcon, ThumbUpIcon } from "@/components/icons-more"
import { Button } from "@/components/ui/Button"
import { Card } from "@/components/ui/Card"
import { isSafety, type Card as Advice } from "@/lib/advice/rules"
import { fact } from "@/lib/advice/sources"
import { cx } from "@/lib/cx"
import { shortDate } from "@/lib/dates"
import type { TipVote } from "@/lib/model"

const LOOK = {
  now: { icon: AlertIcon, color: "text-coral", word: "Do now" },
  soon: { icon: CalendarIcon, color: "text-faint", word: "Coming up" },
  look: { icon: BulbIcon, color: "text-faint", word: "Worth a look" },
  good: { icon: CheckCircleIcon, color: "text-mint", word: "Going well" },
}

type Props = { card: Advice; today: string; vote?: 1 | -1; onVote: (card: Advice, vote: 1 | -1) => void }

/** One piece of advice: one figure, one reason, one thing to do. How it was worked out waits behind "Why?". */
function AdviceCard({ card, today, vote, onVote }: Props) {
  const [open, setOpen] = useState(false)
  const { icon: Icon, color, word } = LOOK[card.group]
  const source = card.fact && fact(card.fact, today)
  return (
    <Card>
      <p className={cx("flex items-center gap-1.5 text-small", color)}>
        <Icon className="size-4" />
        {word}
      </p>
      <h3 className="mt-1 text-body font-semibold">{card.headline}</h3>
      <p className="mt-0.5 text-row text-muted">{card.reason}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-1">
        {card.action && (
          <Button kind={card.group === "now" ? "primary" : "soft"} size="small" onClick={() => act(card.action!.do)}>
            {card.action.label}
          </Button>
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cx("relative flex h-9 items-center gap-1 rounded-control px-3 text-row text-muted after:absolute after:-inset-1 active:bg-press", card.action ? "-mr-3 ml-auto" : "-ml-3")}
        >
          Why?
          <DownIcon className={cx("size-4 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      <div className={cx("grid transition-[grid-template-rows] duration-200", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden" inert={!open}>
          <dl className="mt-3 space-y-1.5 border-t border-rule pt-3 text-small money">
            {card.why.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt className="text-muted">{label}</dt>
                <dd className="text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {source && (
            <p className="mt-3 text-small text-muted">
              {source.line}{" "}
              <a href={source.url} target="_blank" rel="noopener noreferrer" className="relative inline-flex items-center gap-1 text-gold after:absolute after:-inset-3">
                {source.source}, checked {shortDate(source.checked)}
                <LinkIcon className="size-3.5" />
              </a>
            </p>
          )}
          {/* What keeps you out of trouble always shows, so it isn't asked about. */}
          {!isSafety(card.kind) && (
            <div className="mt-2 flex items-center justify-between text-small text-faint">
              <span>{vote === 1 ? "Thanks, noted" : "Was this useful?"}</span>
              <span className="-mr-2 flex">
                <button
                  type="button"
                  aria-label="Useful"
                  aria-pressed={vote === 1}
                  onClick={() => onVote(card, 1)}
                  className={cx("flex size-11 pressable items-center justify-center rounded-full active:bg-press", vote === 1 && "text-gold")}
                >
                  <ThumbUpIcon className="size-4.5" />
                </button>
                <button type="button" aria-label="Not useful" onClick={() => onVote(card, -1)} className="flex size-11 pressable items-center justify-center rounded-full active:bg-press">
                  <ThumbDownIcon className="size-4.5" />
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}

export function AdviceCards({ top, more, today, votes = [], onVote }: { top: Advice[]; more: Advice[]; today: string; votes?: TipVote[]; onVote: Props["onVote"] }) {
  const [all, setAll] = useState(false)
  const mine = new Map(votes.map((v) => [v.id, v.vote]))
  return (
    <>
      {[...top, ...(all ? more : [])].map((card) => (
        <AdviceCard key={card.id} card={card} today={today} vote={mine.get(card.id)} onVote={onVote} />
      ))}
      {more.length > 0 && !all && (
        <Button kind="plain" size="small" onClick={() => setAll(true)} className="self-center">
          {more.length} more
        </Button>
      )}
    </>
  )
}
