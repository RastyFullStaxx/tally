import { useEffect, useRef, useState, type ReactNode } from "react"

import { exportAll } from "@/app/actions"
import { checkForUpdate, install, installWay, useUpdates } from "@/app/updates"
import { Cat } from "@/components/Cat"
import { AlertIcon, RightIcon, WalletIcon } from "@/components/icons"
import { BulbIcon, DownloadIcon, HistoryIcon, PhoneIcon, QuestionIcon, ReceiptIcon, RefreshIcon, TableIcon, TagIcon, TargetIcon, TrashIcon, UploadIcon } from "@/components/icons-more"
import { Button } from "@/components/ui/Button"
import { Segments, Switch } from "@/components/ui/Choice"
import { backTo } from "@/lib/back-to"
import { bringBack, goneFrom, inWords, summarize, type Restore } from "@/lib/backup"
import { cx } from "@/lib/cx"
import { fullDate, localDate, monthOf, shortDate } from "@/lib/dates"
import { capitalize, count, formatPeso } from "@/lib/format"
import { restoreEntries } from "@/lib/ledger"
import { merge, readData } from "@/lib/merge"
import type { Data } from "@/lib/model"
import { switchTheme, type Theme } from "@/lib/theme"
import { Frame } from "@/sheets/Frame"
import { catMoves, lastBackup, saveCatMoves, saveLastBackup, saveTheme, savedTheme } from "@/store/device"
import { recentlyDeleted } from "@/store/lately"
import { exportCsv, exportUnreadable, readBackup } from "@/store/files"
import { readSnapshots, type Snapshot } from "@/store/mirror"
import { change, currentData, dropAside, useNotebook } from "@/store/notebook"
import { closeSheet, openSheet, say, undo } from "@/store/ui"

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="mb-1 text-small text-faint">{title}</h3>
      <div className="divide-y divide-rule rounded-card bg-press px-3">{children}</div>
    </section>
  )
}

type ItemProps = { icon: typeof RightIcon; label: string; detail?: ReactNode; onClick: () => void; end?: ReactNode; open?: boolean }
function Item({ icon: Icon, label, detail, onClick, end, open }: ItemProps) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} className="flex min-h-13 w-full items-center gap-3 py-1.5 text-left active:opacity-70">
      <Icon className="size-5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-row">{label}</span>
        {detail && <span className="block text-small text-faint">{detail}</span>}
      </span>
      {end ?? <RightIcon className={cx("size-4 shrink-0 text-faint transition-transform", open && "rotate-90")} />}
    </button>
  )
}

/** A row that opens a list under it. */
function Fold({ children, ...item }: Omit<ItemProps, "onClick" | "open"> & { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <Item {...item} open={open} onClick={() => setOpen(!open)} />
      {open && <ul className="pb-2 pl-8">{children}</ul>}
    </div>
  )
}

export function SettingsSheet({ data }: { data: Data }) {
  const updates = useUpdates()
  const { fill, saved, aside } = useNotebook()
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
                : "Only on this phone, with no backup yet. A lost phone or a deleted icon takes it all."}
            {kept === false && " The phone may clear this to make room, so keep a backup."}
            {fill > 0.5 && ` Storage ${Math.round(fill * 100)}% full.`}
          </p>
        </div>
        <Item icon={UploadIcon} label="Back up" detail="Keep it off this phone, where only you can open it: iCloud or Drive" onClick={() => void exportAll().then(() => setLast(lastBackup()))} />
        <Item icon={DownloadIcon} label="Restore a backup" detail="Adds what's missing, and says what it changes" onClick={() => file.current?.click()} />
        {aside && <Unreadable text={aside} />}
        <Deleted data={data} />
        {snapshots.length > 0 && <Snapshots all={snapshots} data={data} />}
        <Item icon={TableIcon} label="Export for spreadsheets" detail="A copy to read. Tally can't restore from it" onClick={() => void exportCsv(data)} />
      </Group>
      <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />

      <Group title="Your money">
        <Item icon={WalletIcon} label="This month's budget" detail="The amount, limits, and what carries over" onClick={() => openSheet({ kind: "budget", month: monthOf(localDate()) })} />
        <Item icon={ReceiptIcon} label="Bills" onClick={() => openSheet({ kind: "bills" })} />
        <Item icon={TargetIcon} label="Savings goals" detail="What you're saving for, and how much to put aside" onClick={() => openSheet({ kind: "goals" })} />
        <Item icon={TagIcon} label="Categories" detail="What goes where, and your own" onClick={() => openSheet({ kind: "categories" })} />
        <Item icon={BulbIcon} label="What Tally watches" detail="Which advice you get, and money news" onClick={() => openSheet({ kind: "watch" })} />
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
  return (
    <Fold icon={HistoryIcon} label="Earlier versions" detail={`${count(all.length, "day")} kept on this phone`}>
      <Versions all={all} data={data} />
    </Fold>
  )
}

function Versions({ all, data }: { all: Snapshot[]; data: Data }) {
  const here = new Set(data.entries.map((e) => e.id))
  return all.map((s) => {
    // Of its entries only the ones that aren't here are read, so two weeks of versions open at once.
    const was = readData({ ...s.data, entries: s.data.entries.filter((e) => !here.has(e.id)) })!.data
    const missing = listed(inWords(goneFrom(data, was)))
    return (
      <li key={s.day} className="flex min-h-11 items-center justify-between gap-2 py-1 text-row">
        <span className="min-w-0">
          {shortDate(s.day)} <span className="text-small text-faint">{count(s.data.entries.length, "entry", "entries")}</span>
          {missing && <span className="block text-small text-muted">Missing: {missing}</span>}
        </span>
        {missing ? (
          <Button
            kind="plain"
            size="small"
            aria-label={`Bring back what's missing from ${shortDate(s.day)}`}
            onClick={() => {
              const before = currentData()
              change((d) => bringBack(d, readData(s.data)!.data, Date.now()))
              say(
                `Brought back ${missing}.`,
                undo(() => change((d) => backTo(d, before, Date.now())))
              )
            }}
          >
            Bring back
          </Button>
        ) : (
          <span className="text-small text-faint">Nothing to bring back</span>
        )}
      </li>
    )
  })
}

/** What was deleted on this phone in the last two weeks and isn't back yet, whichever day it was typed. */
function Deleted({ data }: { data: Data }) {
  const here = new Set(data.entries.map((e) => e.id))
  const gone = recentlyDeleted().filter((d) => !here.has(d.entry.id))
  if (!gone.length) return null
  return (
    <Fold icon={TrashIcon} label="Recently deleted" detail={`${count(gone.length, "entry", "entries")}, kept for two weeks`}>
      {gone.map(({ entry }) => (
        <li key={entry.id} className="flex min-h-13 items-center justify-between gap-2 text-row">
          <span className="min-w-0">
            <span className="block truncate">{entry.note || "No note"}</span>
            <span className="block text-small text-faint money">{`${formatPeso(entry.amount)}, ${shortDate(entry.date)}`}</span>
          </span>
          <Button
            kind="plain"
            size="small"
            aria-label={`Bring back ${entry.note || formatPeso(entry.amount)}`}
            onClick={() => {
              change((d) => restoreEntries(d, [entry], Date.now()))
              say(`Brought back ${entry.note || formatPeso(entry.amount)}, on ${shortDate(entry.date)}.`)
            }}
          >
            Bring back
          </Button>
        </li>
      ))}
    </Fold>
  )
}

/** A notebook that couldn't be read once. It can leave as a file for someone to repair, and only then be removed here. */
function Unreadable({ text }: { text: string }) {
  const [handed, setHanded] = useState(false)
  const drop = () => {
    dropAside()
    say("Removed the unreadable copy.")
  }
  return (
    <>
      <Item
        icon={AlertIcon}
        label="Save the unreadable copy"
        detail="A notebook Tally couldn't open. Its file may still be repaired"
        onClick={async () => setHanded(!!(await exportUnreadable(text)) || handed)}
      />
      {handed && <Item icon={TrashIcon} label="Remove the unreadable copy" detail="Once its file is somewhere safe" onClick={drop} end={<span />} />}
    </>
  )
}

const listed = (words: string[]) => new Intl.ListFormat("en-GB").format(words)

/** What a backup would change, before it changes anything. */
export function RestoreSheet({ restore, from }: { restore: Restore; from: string }) {
  const { added, updated, kept, also, stranger, skipped, unreadable, gone } = restore
  const [all, setAll] = useState(false)
  const { first, last } = summarize(restore.data)
  const removed = listed(inWords(gone))
  const brings = added > 0 || updated > 0 || also.length > 0 || unreadable > 0
  const run = () => {
    const [before, last] = [currentData(), lastBackup()]
    change((d) => {
      const merged = merge(d, restore.data)
      return all ? bringBack(merged, restore.file, Date.now()) : merged
    })
    // The file in hand is a backup of what's here now, up to the day it was made.
    const made = restore.made && restore.made.at <= Date.now() && restore.made.at > (last?.at ?? 0) ? restore.made : null
    if (made) saveLastBackup(made)
    closeSheet()
    const n = added + (all ? gone.entries.length : 0)
    const brought = [
      ...(n ? [count(n, "entry", "entries")] : []),
      ...(updated ? [count(updated, "newer version")] : []),
      ...also,
      ...(all ? inWords({ ...gone, entries: [] }) : []),
      ...(unreadable > 0 ? [`${count(unreadable, "line")} Tally can't read yet`] : []),
    ]
    const back = () => {
      change((d) => backTo(d, before, Date.now()))
      if (made) saveLastBackup(last)
    }
    say(`Restored ${listed(brought)}.`, undo(back), 10_000)
  }
  return (
    <Frame title="Restore a backup">
      <div className="flex flex-col items-center text-center">
        <Cat pose="backup" size={132} />
        <p className="mt-1 max-w-full truncate text-small text-faint">{from}</p>
        <p className="mt-2 text-title font-semibold">{added ? count(added, "new entry", "new entries") : brings ? "No new entries" : "Nothing new in it"}</p>
        <p className="text-row text-muted">
          {added > 0 && first && last && `The notebook will run from ${fullDate(first)} to ${fullDate(last)}. `}
          {updated > 0 && `${count(updated, "entry", "entries")} will get a newer version. `}
          {also.length > 0 && `It ${added || updated ? "also " : ""}has ${listed(also)}. `}
          {kept > 0 && `${count(kept, "entry was", "entries were")} changed here since, and ${kept === 1 ? "stays as it is" : "stay as they are"}. `}
          {skipped > 0 && `${count(skipped, "line")} in it couldn't be read. Tally keeps ${skipped === 1 ? "it" : "them"} out of your figures.`}
        </p>
        {stranger && <p className="mt-2 text-row">None of this is in your notebook yet. If it's someone else's, their money is added to yours.</p>}
      </div>
      {removed && (
        <div className="mt-3 border-y border-rule">
          <Switch checked={all} onChange={setAll} hint={capitalize(removed)}>
            Bring back what was removed here since
          </Switch>
        </div>
      )}
      <Button full size="large" className="mt-4" onClick={brings || all ? run : closeSheet}>
        {brings || all ? "Restore" : "Done"}
      </Button>
    </Frame>
  )
}
