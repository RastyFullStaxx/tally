import { useEffect, useRef, useState, type ReactNode } from "react"

import { exportAll } from "@/app/actions"
import { checkForUpdate, install, installWay, useUpdates } from "@/app/updates"
import { Cat } from "@/components/Cat"
import { DownloadIcon, HistoryIcon, PhoneIcon, QuestionIcon, ReceiptIcon, RefreshIcon, RightIcon, TableIcon, UploadIcon } from "@/components/icons"
import { Button } from "@/components/ui/Button"
import { Segments, Switch } from "@/components/ui/Choice"
import { bringBack, summarize, type Restore } from "@/lib/backup"
import { cx } from "@/lib/cx"
import { localDate, fullDate, shortDate } from "@/lib/dates"
import { count } from "@/lib/format"
import { withCarry } from "@/lib/ledger"
import { merge } from "@/lib/merge"
import type { Data } from "@/lib/model"
import { switchTheme, type Theme } from "@/lib/theme"
import { Frame } from "@/sheets/Frame"
import { catMoves, lastBackup, saveCatMoves, saveTheme, savedTheme } from "@/store/device"
import { exportCsv, readBackup } from "@/store/files"
import { readSnapshots, type Snapshot } from "@/store/mirror"
import { change, currentData, useNotebook } from "@/store/notebook"
import { closeSheet, openSheet, say } from "@/store/ui"

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="mb-1 text-small text-faint">{title}</h3>
      <div className="divide-y divide-rule rounded-card bg-press px-3">{children}</div>
    </section>
  )
}

function Item({ icon: Icon, label, detail, onClick, end }: { icon: typeof RightIcon; label: string; detail?: ReactNode; onClick: () => void; end?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-13 w-full items-center gap-3 py-1.5 text-left active:opacity-70">
      <Icon className="size-5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-row">{label}</span>
        {detail && <span className="block text-small text-faint">{detail}</span>}
      </span>
      {end ?? <RightIcon className="size-4 shrink-0 text-faint" />}
    </button>
  )
}

export function SettingsSheet({ data }: { data: Data }) {
  const updates = useUpdates()
  const { fill, saved } = useNotebook()
  const file = useRef<HTMLInputElement>(null)
  const [theme, setTheme] = useState<Theme>(savedTheme)
  const [moves, setMoves] = useState(catMoves)
  const [last, setLast] = useState(lastBackup)
  const [kept, setKept] = useState<boolean | null>(null)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])
  const touch = useRef({ x: innerWidth / 2, y: innerHeight / 2 })
  const { entries, first } = summarize(data)

  useEffect(() => {
    let here = true
    void readSnapshots().then((all) => here && setSnapshots(all))
    void navigator.storage?.persisted?.().then((yes) => here && setKept(yes))
    return () => void (here = false)
  }, [])

  const pick = async (chosen: File | undefined) => {
    if (!chosen) return
    try {
      openSheet({ kind: "restore", file: await readBackup(chosen, currentData()), from: chosen.name })
    } catch (error) {
      say((error as Error).message)
    }
  }

  return (
    <Frame title="Settings" tall>
      {updates.ready && (
        <div className="mb-5 flex items-center gap-3 rounded-card bg-press p-3">
          <Cat pose="celebration" size={72} className="-my-2 -ml-1" />
          <p className="min-w-0 flex-1 text-row">
            <span className="block font-semibold">An update is ready</span>
            <span className="block text-small text-muted">Your entries stay as they are.</span>
          </p>
          <Button size="small" onClick={() => void checkForUpdate()}>
            Update
          </Button>
        </div>
      )}

      <Group title="Your data">
        <div className="flex items-center gap-3 py-2">
          <Cat pose="backup" size={76} className="-ml-1" />
          <p className="min-w-0 flex-1 text-small text-muted">
            <span className="block text-row font-medium text-ink">
              {count(entries, "entry", "entries")}
              {first && ` since ${fullDate(first)}`}
            </span>
            {!saved
              ? "Not saved: storage is full or blocked."
              : last
                ? `Last backup ${shortDate(localDate(new Date(last.at)))}, ${count(last.entries, "entry", "entries")}.`
                : "No backup made from this phone yet."}
            {kept === false && " The phone may clear this to make room, so keep a backup."}
            {fill > 0.5 && ` Storage ${Math.round(fill * 100)}% full.`}
          </p>
        </div>
        <Item icon={UploadIcon} label="Back up" detail="A file for Files, Drive or a chat with yourself" onClick={() => void exportAll().then(() => setLast(lastBackup()))} />
        <Item icon={DownloadIcon} label="Restore a backup" detail="Adds what's missing. Nothing here is lost" onClick={() => file.current?.click()} />
        {snapshots.length > 0 && <Snapshots all={snapshots} data={data} />}
        <Item icon={TableIcon} label="Export for spreadsheets" onClick={() => void exportCsv(data)} />
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
      </Group>

      <Group title="Budget">
        <Switch
          checked={!!data.carry?.auto}
          onChange={(auto) => change((d) => withCarry(d, { ...d.carry, auto }, Date.now()))}
          hint="Left over is added to the next month. Overspent is taken from it."
        >
          Carry over every month
        </Switch>
        <Item icon={ReceiptIcon} label="Bills" onClick={() => openSheet({ kind: "bills" })} />
      </Group>

      <Group title="Look">
        <div className="py-3" onPointerDown={(e) => (touch.current = { x: e.clientX, y: e.clientY })}>
          <Segments
            label="Theme"
            value={theme}
            options={[
              { value: "dark", label: "Night" },
              { value: "light", label: "Paper" },
            ]}
            onChange={(next) => {
              setTheme(next)
              saveTheme(next)
              switchTheme(next, touch.current)
            }}
          />
        </div>
        <Switch checked={moves} onChange={(on) => (setMoves(on), saveCatMoves(on), window.dispatchEvent(new Event("tally:cat")))}>
          Tally moves
        </Switch>
      </Group>

      <Group title="Help">
        <Item icon={QuestionIcon} label="How to use Tally" onClick={() => openSheet({ kind: "help" })} />
        <Item icon={QuestionIcon} label="Which category?" onClick={() => openSheet({ kind: "categories" })} />
        {installWay(updates) && (
          <Item
            icon={PhoneIcon}
            label="Install Tally"
            detail="Its own icon, full screen, works offline"
            onClick={async () => {
              if (installWay(updates) === "steps") openSheet({ kind: "install" })
              else if (await install()) {
                closeSheet()
                say("Installed. Open Tally from your home screen.")
              }
            }}
          />
        )}
        <Item icon={RefreshIcon} label={updates.checking ? "Checking" : "Check for updates"} onClick={async () => say(await checkForUpdate())} end={<span />} />
      </Group>
      <p className="mt-5 text-center text-small text-faint">Everything stays on this phone. No account, no tracking.</p>
    </Frame>
  )
}

/** The daily copies kept on this phone, for a day when something was deleted by mistake. */
function Snapshots({ all, data }: { all: Snapshot[]; data: Data }) {
  const [open, setOpen] = useState(false)
  const here = new Set(data.entries.map((e) => e.id))
  return (
    <div>
      <Item
        icon={HistoryIcon}
        label="Earlier versions"
        detail={`${count(all.length, "day")} kept on this phone`}
        onClick={() => setOpen(!open)}
        end={<RightIcon className={cx("size-4 text-faint transition-transform", open && "rotate-90")} />}
      />
      {open && (
        <ul className="pb-2 pl-8">
          {all.map((s) => {
            const missing = s.data.entries.filter((e) => !here.has(e.id))
            return (
              <li key={s.day} className="flex min-h-11 items-center justify-between gap-2 text-row">
                <span>
                  {shortDate(s.day)} <span className="text-small text-faint">{count(s.data.entries.length, "entry", "entries")}</span>
                </span>
                {missing.length > 0 ? (
                  <Button
                    kind="plain"
                    size="small"
                    onClick={() => {
                      change((d) => bringBack(merge(d, s.data), missing, Date.now()))
                      say(`Brought back ${count(missing.length, "entry", "entries")}.`)
                    }}
                  >
                    Bring back {missing.length}
                  </Button>
                ) : (
                  <span className="text-small text-faint">Nothing missing</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** What a backup would change, before it changes anything. */
export function RestoreSheet({ restore, from }: { restore: Restore; from: string }) {
  const { added, updated, skipped, deletedHere } = restore
  const [all, setAll] = useState(false)
  const { first, last } = summarize(restore.data)
  const nothing = !added && !updated && !deletedHere.length
  const run = () => {
    change((d) => {
      const merged = merge(d, restore.data)
      return all ? bringBack(merged, deletedHere, Date.now()) : merged
    })
    closeSheet()
    const n = added + (all ? deletedHere.length : 0)
    say(n || updated ? `Restored. ${count(n, "entry", "entries")} added${updated ? `, ${updated} updated` : ""}.` : "Everything in it was already here.")
  }
  return (
    <Frame title="Restore a backup">
      <div className="flex flex-col items-center text-center">
        <Cat pose="backup" size={132} />
        <p className="mt-1 max-w-full truncate text-small text-faint">{from}</p>
        <p className="mt-2 text-title font-semibold">{nothing ? "It's all here already" : `${count(added, "new entry", "new entries")}`}</p>
        <p className="text-row text-muted">
          {!nothing && first && last && `The notebook will run from ${fullDate(first)} to ${fullDate(last)}. `}
          {updated > 0 && `${count(updated, "entry", "entries")} will get a newer version. `}
          {skipped > 0 && `${count(skipped, "line")} in the file couldn't be read.`}
        </p>
      </div>
      {deletedHere.length > 0 && (
        <div className="mt-3 border-y border-rule">
          <Switch checked={all} onChange={setAll} hint="They were deleted on this phone after the backup was made">
            Bring back {count(deletedHere.length, "deleted entry", "deleted entries")}
          </Switch>
        </div>
      )}
      <Button full size="large" className="mt-4" onClick={nothing ? closeSheet : run}>
        {nothing ? "Done" : "Restore"}
      </Button>
    </Frame>
  )
}
