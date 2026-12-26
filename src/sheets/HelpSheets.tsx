import { useState, type ReactNode } from "react"

import { exportAll } from "@/app/actions"
import { Cat } from "@/components/Cat"
import { AddSquareIcon, ShareIcon } from "@/components/icons-more"
import { Button } from "@/components/ui/Button"
import { count } from "@/lib/format"
import type { Data } from "@/lib/model"
import { Frame } from "@/sheets/Frame"
import { halfTyped, isInstalled, isIPhone } from "@/store/device"
import { openSheet, startLine, writeLine } from "@/store/ui"

/** Something to type. Tapping it tries it out on the line; nothing is saved until return. */
const Try = ({ children }: { children: string }) => (
  <button
    type="button"
    onClick={() => writeLine(children)}
    className="relative min-h-9 max-w-full pressable rounded-chip bg-press px-2.5 text-left text-row font-medium text-ink after:absolute after:-inset-1"
  >
    {children}
  </button>
)

const EXAMPLES: [title: string, lines: string[], says: string][] = [
  ["Spend", ["jollibee 245", "lunch 150, coffee 90"], "What it was and how much, one or several. Tally picks the category, and learns when you correct it."],
  ["Earn", ["+25000 salary"], "A plus means money came in."],
  ["Save", ["save 1000", "withdraw 500"], "Put aside or taken back. Neither counts as spending."],
  ["Say it", ["lunch 150 pesos, coffee 90 pesos"], "Tap the microphone on the keyboard and talk. Check the line, then return."],
  ["Another day", ["yesterday grab 120", "dentist next friday 1500"], "Start or end the line with the day. One still to come is kept with your bills until you log it."],
  ["Save for something", ["save 500 laptop", "laptop 45000 from savings"], "Set a goal in Budget, and its name in a line is enough. What savings pay for stays out of the month's budget."],
  ["Split a receipt", ["puregold 2000: food 1500, health 500"], "One line, several categories."],
  ["Share a bill", ["dinner 1200 split 3", "dinner 1200 split with ana", "dinner 1200 split 3 ana paid"], "Only your share counts. Tally remembers who owes the rest, or who you owe when they paid."],
  ["Add up a trip", ["dinner baguio 890"], "Put the same word in every line, and Search adds them up."],
  ["Lend and borrow", ["ana borrowed 500", "borrowed 500 from mama", "grab 350 abono sa work"], "Neither spending nor income, and paid back the same way: ana paid 500."],
  ["Money back", ["refund 500 lazada"], "Comes off what you spent there."],
  ["Set a budget", ["budget 20000", "food budget 5000"], "Opens the month's budget with it filled in, to check and save."],
  ["Start from the truth", ["balance 12000"], "What you really have in hand. Tally counts from it and tells you what wasn't logged."],
]

/** How to write a line. The `first` time there's only what a first line needs, with the way in at the end of it. */
export function HelpSheet({ first }: { first?: boolean }) {
  const [all, setAll] = useState(!first)
  const write = () => (writeLine(halfTyped()?.text ?? ""), startLine())
  // What's typed in a tab stays in the tab, so the way to the home screen comes before the first line.
  const install = first && isIPhone() && !isInstalled()
  return (
    <Frame
      title="How to use Tally"
      tall={all}
      foot={
        <>
          <Button full size="large" onClick={install ? () => openSheet({ kind: "install" }) : write}>
            {install ? "Put it on your home screen" : "Start writing"}
          </Button>
          {(install || !all) && (
            <Button full kind="plain" onClick={install ? write : () => setAll(true)}>
              {install ? "Try it here first" : "More ways to write"}
            </Button>
          )}
        </>
      }
    >
      <div className="flex items-center gap-3">
        <Cat pose="hello" size={124} className="-mb-2 -ml-3" />
        <p className="text-row text-muted">
          <span className="block text-title font-semibold text-ink">Type it like a note</span>
          One line, then return. Tap any example to try it.
        </p>
      </div>
      <dl className="mt-2 divide-y divide-rule">
        {(all ? EXAMPLES : EXAMPLES.slice(0, 3)).map(([title, lines, says]) => (
          <div key={title} className="py-3">
            <dt className="text-row font-semibold">{title}</dt>
            <dd>
              <span className="my-2 flex flex-wrap gap-2">
                {lines.map((l) => (
                  <Try key={l}>{l}</Try>
                ))}
              </span>
              <span className="block text-small text-muted">{says}</span>
            </dd>
          </div>
        ))}
      </dl>
      {all && <p className="rounded-card bg-press p-3 text-small text-muted">Everything stays on this phone, so make a backup now and then: tap the cat at the top right, then Back up.</p>}
    </Frame>
  )
}

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <li className="flex items-start gap-3 text-row">
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-press text-small font-semibold">{n}</span>
    <span className="pt-1">{children}</span>
  </li>
)

export function InstallSheet({ data }: { data: Data }) {
  return (
    <Frame title="Put Tally on your home screen">
      {data.entries.length > 0 && (
        // The installed app starts with its own empty notebook: what's here has to be carried over by hand.
        <div className="mb-4 rounded-card bg-press p-3">
          <p className="text-row">
            <span className="font-semibold">First, back up the {count(data.entries.length, "entry", "entries")} in this tab.</span> The installed app starts empty. Restore the file there: tap the cat,
            then Restore a backup.
          </p>
          <Button size="small" className="mt-2" onClick={() => void exportAll()}>
            Back up
          </Button>
        </div>
      )}
      <ol className="space-y-3">
        <Step n={1}>
          In Safari, tap <ShareIcon className="inline size-5 align-[-4px] text-gold" /> <b>Share</b>. It may be inside the <b>•••</b> button. Opened from a chat? Choose <b>Open in Safari</b> in its
          menu first.
        </Step>
        <Step n={2}>
          Scroll down and tap <AddSquareIcon className="inline size-5 align-[-4px] text-gold" /> <b>Add to Home Screen</b>.
        </Step>
        <Step n={3}>
          Keep <b>Open as Web App</b> on, tap <b>Add</b>, then open Tally from its icon.
        </Step>
      </ol>
      <p className="mt-4 text-small text-muted">
        From then on, always use the icon. It keeps its own notebook, apart from this page, and works without internet. If you already have the icon, your entries are there.
      </p>
    </Frame>
  )
}
