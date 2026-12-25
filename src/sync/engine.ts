// One sync: read the copy in the account, merge it with the notebook on this phone, keep the result here, then send it
// back. The phone stays the source of truth. Whatever goes wrong on the way, what's on the phone is still there and the
// next sync carries on from it. Nothing here knows who stores the copy or how it's sealed.
import { merge, readData } from "../lib/merge.ts"
import { isEmpty, type Data } from "../lib/model.ts"

/** Where the copy lives. `push` replaces version `base` and nothing else; null means "only if there's no copy yet". */
export type Remote = {
  pull(): Promise<{ version: number; body: Uint8Array } | null>
  push(body: Uint8Array, base: number | null): Promise<{ version: number } | "conflict">
}

export type Outcome =
  | { kind: "synced"; received: boolean; sent: boolean } // received: this phone's notebook changed
  | { kind: "busy" } // another phone kept saving first. Nothing is lost: try again later
  | { kind: "unreadable"; why: string } // the copy was left exactly as it was, and nothing from it came in

type Options = {
  local: () => Data // the notebook as it is right now
  save: (data: Data) => void // must take effect before it returns
  remote: Remote
  seal: (data: Data) => Promise<Uint8Array>
  open: (body: Uint8Array) => Promise<unknown>
}

const TRIES = 3

/** Whether everything in `raw` is still there in `read`. */
const kept = (raw: unknown, read: unknown): boolean =>
  raw && typeof raw === "object" ? Object.entries(raw).every(([key, value]) => kept(value, (read as Record<string, unknown> | undefined)?.[key])) : raw === read

/**
 * The notebook inside a copy. It must come through whole: a phone still on an older build would drop what it doesn't know
 * and then send the rest back over it.
 */
function readCopy(raw: unknown): Data {
  const data = readData(raw)?.data
  if (!data) throw new Error("The copy in your account isn't a Tally notebook.")
  if (!kept(raw, data)) throw new Error("The copy in your account was made by a newer Tally. Update the app on this phone first.")
  return data
}

/** Whether merging `from` into `to` changed it. Merging a copy with itself puts it in the same form without adding anything. */
const changed = (to: Data, merged: Data) => JSON.stringify(merged) !== JSON.stringify(merge(to, to))

/** Syncs once. Rejects when the remote does (offline, signed out), with the notebook here untouched or already merged. */
export async function syncOnce({ local, save, remote, seal, open }: Options): Promise<Outcome> {
  let received = false
  for (let i = 0; i < TRIES; i++) {
    const copy = await remote.pull()
    let theirs: Data | null = null
    try {
      if (copy) theirs = readCopy(await open(copy.body))
    } catch (error) {
      return { kind: "unreadable", why: error instanceof Error ? error.message : String(error) }
    }

    // Read the notebook only now, and save with no wait in between: an entry typed during the download is in it.
    const mine = local()
    let next = mine
    if (theirs) {
      const here = merge(mine, theirs)
      if (changed(mine, here)) {
        save(here)
        received = true
      }
      next = merge(theirs, mine)
      if (!changed(theirs, next)) return { kind: "synced", received, sent: false }
    } else if (isEmpty(mine)) return { kind: "synced", received, sent: false }

    // Only what reads back whole is sent, so no phone ever finds a copy of its own making unreadable.
    const pushed = await remote.push(await seal(readData(next)!.data), copy?.version ?? null)
    if (pushed !== "conflict") return { kind: "synced", received, sent: true }
  }
  return { kind: "busy" }
}
