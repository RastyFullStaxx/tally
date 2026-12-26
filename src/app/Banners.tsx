import { useState } from "react"

import { exportAll, worthBackingUp } from "@/app/actions"
import { Button, IconButton } from "@/components/ui/Button"
import { AlertIcon, CloseIcon, ShieldIcon } from "@/components/icons"
import { cx } from "@/lib/cx"
import { count } from "@/lib/format"
import { isInsideAnotherApp, isInstalled, isIPhone, lastBackup, snooze, snoozed } from "@/store/device"
import { dismissRecovered, dismissSkipped, type Notebook } from "@/store/notebook"
import { openSheet } from "@/store/ui"

const TWO_WEEKS = 14 * 86_400_000

/** What the notebook needs you to know, most serious first, one at a time. */
export function Banners({ notebook }: { notebook: Notebook }) {
  const [now, setNow] = useState(() => Date.now())
  const { data, saved, full, fill, aside, recovered, skipped, ready } = notebook
  const later = (name: string, days: number) => {
    snooze(name, days)
    setNow(Date.now())
  }

  if (!saved) return <Banner tone="alert" text="Couldn't save. The phone's storage is full or blocked. Back up now so nothing is lost." action={{ label: "Back up", run: () => void exportAll() }} />
  if (full)
    return (
      <Banner
        tone="alert"
        text="This phone's storage for Tally is full or blocked. New entries are only in its second copy, so back up now."
        action={{ label: "Back up", run: () => void exportAll() }}
      />
    )
  if (recovered !== null)
    return (
      <Banner
        tone="safe"
        text={`Tally brought back ${count(recovered, "entry", "entries")} this phone had lost.`}
        action={{ label: "Back up", run: () => void exportAll() }}
        close={dismissRecovered}
      />
    )
  if (aside && ready && !data.entries.length)
    return (
      <Banner
        tone="alert"
        text="Tally couldn't read the notebook saved here. Restore your last backup to carry on. The unreadable copy is kept in Settings."
        action={{ label: "Restore", run: () => openSheet({ kind: "settings" }) }}
      />
    )
  if (skipped > 0)
    return <Banner tone="safe" text={`Tally couldn't read ${count(skipped, "line")} here, so your figures leave ${skipped === 1 ? "it" : "them"} out. Nothing was removed.`} close={dismissSkipped} />
  if (fill >= 0.8) return <Banner tone="alert" text={`This phone's storage for Tally is ${Math.round(fill * 100)}% full.`} action={{ label: "Back up", run: () => void exportAll() }} />
  if (isInsideAnotherApp())
    return (
      <Banner
        tone="alert"
        text="Tally is open inside another app. What you type here stays in that app, so open it in your browser first."
        action={data.entries.length ? { label: "Back up", run: () => void exportAll() } : undefined}
      />
    )
  // Safari clears a site's data after a week away, and the Home Screen app never sees what a tab holds.
  if (isIPhone() && !isInstalled() && data.entries.length > 0 && !snoozed("tab"))
    return (
      <Banner
        tone="alert"
        text="You're in a browser tab. Entries here stay in it, and it may clear them after a week away."
        action={{ label: "Install", run: () => openSheet({ kind: "install" }) }}
        close={() => later("tab", 3)}
      />
    )
  if (!worthBackingUp() || snoozed("backup")) return null
  const last = lastBackup()
  const since = data.entries.length - (last?.entries ?? 0)
  if (!last || since >= 60 || (since > 0 && now - last.at > TWO_WEEKS))
    return (
      <Banner
        tone="safe"
        text={
          last
            ? `${count(since, "entry", "entries")} since your last backup.`
            : `${count(data.entries.length, "entry", "entries")}, only on this phone. If it's lost or the icon is deleted, they're gone.`
        }
        action={{ label: "Back up", run: () => void exportAll().then(() => setNow(Date.now())) }}
        close={() => later("backup", 7)}
      />
    )
  return null
}

function Banner({ tone, text, action, close }: { tone: "alert" | "safe"; text: string; action?: { label: string; run: () => void }; close?: () => void }) {
  const Icon = tone === "alert" ? AlertIcon : ShieldIcon
  return (
    <aside aria-label="About your data" className="mx-4 mt-3 rounded-card bg-card px-4 py-3">
      <div className="flex gap-3">
        <Icon className={cx("mt-0.5 size-5 shrink-0", tone === "alert" ? "text-coral" : "text-mint")} />
        <p role={tone === "alert" ? "alert" : undefined} className="min-w-0 flex-1 text-small text-muted">
          {text}
        </p>
        {close && (
          <IconButton label="Not now" onClick={close} className="-mt-3 -mr-3">
            <CloseIcon className="size-4" />
          </IconButton>
        )}
      </div>
      {action && (
        <Button kind="soft" size="small" onClick={action.run} className="mt-2 ml-8">
          {action.label}
        </Button>
      )}
    </aside>
  )
}
