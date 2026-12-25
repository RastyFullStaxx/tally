// The second copy of the notebook, in IndexedDB: the latest version, and one snapshot a day for two weeks. localStorage
// stays the fast first copy. The two fail in different ways (a damaged localStorage file is silently deleted by Safari,
// and IndexedDB has hung on some iOS versions), so either one can bring the other back. Both go when the app's icon is
// deleted: only a file kept elsewhere survives that.
import type { Data } from "@/lib/model"

const NAME = "tally"
const DAYS_KEPT = 14
const PATIENCE = 4000 // IndexedDB on iOS has been known never to answer

export type Snapshot = { day: string; at: number; data: Data }

let opening: Promise<IDBDatabase> | null = null

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed"))
  })

function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore("current")
      request.result.createObjectStore("snapshots", { keyPath: "day" })
    }
    request.onblocked = () => reject(new Error("IndexedDB is blocked"))
    settle(request).then((db) => {
      // A closed or replaced connection is opened again next time.
      db.onclose = () => (opening = null)
      db.onversionchange = () => db.close()
      resolve(db)
    }, reject)
  }).catch((error: unknown) => {
    opening = null
    throw error
  })
  return opening
}

/** Runs one transaction and waits until it's really written, or gives up after a few seconds. */
async function run<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      opening = null
      reject(new Error("IndexedDB didn't answer"))
    }, PATIENCE)
  })
  const job = (async () => {
    const db = await open()
    const tx = db.transaction(["current", "snapshots"], mode)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB failed"))
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB stopped"))
    })
    const result = await work(tx)
    await done
    return result
  })()
  try {
    return await Promise.race([job, late])
  } finally {
    clearTimeout(timer)
  }
}

/** The latest version kept here, or null when there's none or it can't be read. */
export async function readMirror(): Promise<Data | null> {
  try {
    return (await run("readonly", (tx) => settle(tx.objectStore("current").get("notebook")))) ?? null
  } catch {
    return null
  }
}

/** Keeps this version, and the day's first version as that day's snapshot. True once it's on disk. */
export async function writeMirror(data: Data, day: string, before: Data | null): Promise<boolean> {
  try {
    await run("readwrite", async (tx) => {
      tx.objectStore("current").put(data, "notebook")
      const snapshots = tx.objectStore("snapshots")
      const days = (await settle(snapshots.getAllKeys())) as string[]
      if (before && !days.includes(day)) snapshots.put({ day, at: Date.now(), data: before } satisfies Snapshot)
      for (const old of days.sort().slice(0, Math.max(0, days.length - DAYS_KEPT + 1))) if (old !== day) snapshots.delete(old)
    })
    return true
  } catch {
    return false
  }
}

/** The daily snapshots, newest first. */
export async function readSnapshots(): Promise<Snapshot[]> {
  try {
    const all = (await run("readonly", (tx) => settle(tx.objectStore("snapshots").getAll()))) as Snapshot[]
    return all.sort((a, b) => (a.day < b.day ? 1 : -1))
  } catch {
    return []
  }
}
