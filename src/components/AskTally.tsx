import { useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { Card, CardTitle } from "@/components/ui/Card"
import { PesoField } from "@/components/ui/Field"
import { canAfford } from "@/lib/advice/afford"
import { questions } from "@/lib/advice/ask"
import type { Line } from "@/lib/advice/card"
import type { Facts } from "@/lib/advice/facts"
import { cx } from "@/lib/cx"
import { parseAmount } from "@/lib/line/amounts"
import { openSheet, useUi } from "@/store/ui"

const VERDICT = { yes: "text-mint", tight: "text-ink", no: "text-coral", unknown: "text-muted" }

/** An answer, with the sums it was worked out from. */
function Answer({ headline, detail, sums, color }: { headline: string; detail: string; sums: Line[]; color?: string }) {
  return (
    <div className="animate-fade pt-3">
      <p className={cx("text-body font-semibold money", color)}>{headline}</p>
      <p className="text-row text-muted money">{detail}</p>
      {sums.length > 0 && (
        <dl className="mt-2.5 space-y-1.5 border-t border-rule pt-2.5 text-small money">
          {sums.map(([label, value], i) => (
            <div key={i} className="flex items-baseline justify-between gap-4">
              <dt className="min-w-0 text-muted">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** A price to check, and the questions this notebook can answer today. One answer shows at a time. */
export function AskTally({ facts }: { facts: Facts }) {
  const [text, setText] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const price = parseAmount(text)
  const answer = useMemo(() => (price ? canAfford(price, facts) : null), [price, facts])
  const asked = useMemo(() => questions(facts), [facts])
  const chosen = asked.find((q) => q.id === open)

  // A card can ask one of these for you ("What could give?").
  const sent = useUi((ui) => ui.ask)
  const [taken, setTaken] = useState(sent?.key)
  if (sent && sent.key !== taken) {
    setTaken(sent.key)
    setOpen(sent.id)
    setText("")
  }
  useEffect(() => {
    if (!sent) return
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    document.getElementById(`ask-${sent.id}`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "auto" })
    card.current?.scrollIntoView({ block: "start", behavior })
  }, [sent])

  return (
    <div ref={card} className="scroll-mt-4">
      <Card>
        <CardTitle>Can I afford it?</CardTitle>
        <PesoField
          label="Price of what you're thinking of buying"
          placeholder="2,500"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(null)
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <div aria-live="polite">{answer && <Answer {...answer} color={VERDICT[answer.verdict]} />}</div>
        {/* Worth a plan when it's more than a week of your days. */}
        {answer && price && (answer.verdict === "no" || answer.verdict === "tight") && facts.forecast.rate > 0 && price > facts.forecast.rate * 7 && (
          <Button kind="soft" size="small" className="mt-3" onClick={() => openSheet({ kind: "goals", add: true, goal: { name: "", amount: price } })}>
            Save up for it
          </Button>
        )}
        {asked.length > 0 && (
          // One row that runs off the edge, so there's plainly more of it.
          <div className="-mx-4 mt-3 no-bar flex gap-2 overflow-x-auto px-4 py-1" role="group" aria-label="Or ask">
            {asked.map((q) => (
              <button
                key={q.id}
                id={`ask-${q.id}`}
                type="button"
                aria-expanded={q.id === open}
                onClick={() => {
                  setOpen(q.id === open ? null : q.id)
                  setText("")
                }}
                className={cx(
                  "relative h-9 shrink-0 pressable rounded-full px-3.5 text-row after:absolute after:inset-x-0 after:-inset-y-1",
                  q.id === open ? "bg-gold-fill font-medium text-on-gold" : "bg-press"
                )}
              >
                {q.ask}
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite">{chosen && <Answer key={chosen.id} {...chosen.reply} />}</div>
      </Card>
    </div>
  )
}
