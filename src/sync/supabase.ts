// The account and its copy on Supabase, over plain `fetch`: signing in with a code from an email, and the one row of the
// `vaults` table that belongs to whoever is signed in (supabase/migrations/0001_vaults.sql). Nothing runs until the app
// calls it, and the `fetch` it uses is handed in. Supabase's own library is about 60 KB, for a handful of requests.
import { fromBase64, toBase64, type Slot } from "./crypto.ts"
import type { Remote } from "./engine.ts"

/** `key` is the publishable one ("sb_publishable_..."). It ships in the app: row security is what protects the rows. */
export type Project = { url: string; key: string }

/** `token` is good for about an hour. `refresh` gets the next pair and works once, so save the new pair straight away. */
export type Session = { token: string; refresh: string; user: { id: string; email: string } }

/** The ways to open a copy. A passkey can become a second one later. */
export type Slots = { recovery: Slot }

export type Problem =
  | "offline" // no answer: no signal, a dropped connection, or a server that can't be reached
  | "paused" // Supabase has stopped the project. Its owner resumes it in the dashboard
  | "signed-out" // the token is no longer good. Refresh once; if that says so too, sign in again
  | "wrong-code" // the emailed code is wrong or too old
  | "too-soon" // too many requests in a short time
  | "no-copy" // the account has no copy, and only setting up sync makes one
  | "failed" // anything else

const WORDS: Record<Problem, string> = {
  offline: "Can't reach your account right now. Everything is saved on this phone.",
  paused: "Sync is paused. Everything is saved on this phone.",
  "signed-out": "You're signed out. Sign in again to sync.",
  "wrong-code": "That code is wrong or has expired. Check it, or ask for a new one.",
  "too-soon": "Too many tries. Wait a minute, then try again.",
  "no-copy": "Your account has no copy. Set up sync again to make one.",
  failed: "Something went wrong with your account. Try again later.",
}

export class SyncError extends Error {
  problem: Problem
  status: number // what the server answered, 0 when nothing did
  constructor(problem: Problem, status = 0) {
    super(WORDS[problem])
    this.name = "SyncError"
    this.problem = problem
    this.status = status
  }
}

type Request = { method?: string; token?: string; prefer?: string; body?: unknown }

const PATIENCE = 60_000 // a phone on a bad signal can leave a request hanging for good

/** Sends one request and reads its whole answer. `json` is undefined when the answer isn't JSON. */
async function ask(send: typeof fetch, { url, key }: Project, path: string, { method = "GET", token, prefer, body }: Request) {
  let status: number
  let text: string
  try {
    const response = await send(url.replace(/\/+$/, "") + path, {
      method,
      headers: {
        apikey: key,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(prefer ? { Prefer: prefer } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(PATIENCE),
    })
    status = response.status
    text = await response.text()
  } catch {
    throw new SyncError("offline")
  }
  if (status === 540 || status === 402) throw new SyncError("paused", status)
  if (status === 429) throw new SyncError("too-soon", status)
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    // Empty, or a page that isn't from the project at all.
  }
  return { ok: status >= 200 && status < 300, status, json }
}

const field = (x: unknown, name: string): unknown => (x && typeof x === "object" ? (x as Record<string, unknown>)[name] : undefined)

function readSession(status: number, json: unknown): Session {
  const [token, refresh, user] = [field(json, "access_token"), field(json, "refresh_token"), field(json, "user")]
  const [id, email] = [field(user, "id"), field(user, "email")]
  if (typeof token !== "string" || typeof refresh !== "string" || typeof id !== "string") throw new SyncError("failed", status)
  return { token, refresh, user: { id, email: typeof email === "string" ? email : "" } }
}

/** Signing in and out. No password and no link: a link in an email opens in Safari, not in the installed app. */
export function supabaseAuth(send: typeof fetch, project: Project) {
  const post = (path: string, body: unknown, token?: string) => ask(send, project, `/auth/v1/${path}`, { method: "POST", body, token })
  return {
    /** Emails a code. A new address gets an account. */
    async requestCode(email: string): Promise<void> {
      const { ok, status } = await post("otp", { email: email.trim(), create_user: true })
      if (!ok) throw new SyncError("failed", status)
    },

    /** Signs in with the emailed code. A space pasted in the middle of it is fine. */
    async verifyCode(email: string, code: string): Promise<Session> {
      const { ok, status, json } = await post("verify", { type: "email", email: email.trim(), token: code.replace(/\D/g, "") })
      if (!ok) throw new SyncError(status < 500 ? "wrong-code" : "failed", status)
      return readSession(status, json)
    },

    /**
     * Swaps a refresh token for a new session. Run it in one tab at a time (`navigator.locks`): using an old token again
     * later than ten seconds after it was swapped ends the session everywhere.
     */
    async refresh(refresh: string): Promise<Session> {
      const { ok, status, json } = await post("token?grant_type=refresh_token", { refresh_token: refresh })
      if (!ok) throw new SyncError(status < 500 ? "signed-out" : "failed", status)
      return readSession(status, json)
    },

    /** Ends this phone's session. One that has already ended is fine. The notebook on the phone isn't touched. */
    async signOut(token: string): Promise<void> {
      const { ok, status } = await post("logout?scope=local", undefined, token)
      if (!ok && status >= 500) throw new SyncError("failed", status)
    },
  }
}

/** The signed-in account's copy. A `token` that has run out rejects with "signed-out": refresh it and make a new one. */
export function supabaseVault(send: typeof fetch, project: Project, { token, user }: Session) {
  const row = `/rest/v1/vaults?user_id=eq.${encodeURIComponent(user.id)}`
  /** The rows a request answers with. Anything but a list is an error, never "there's no copy". */
  const rows = async (path: string, request: Request = {}): Promise<unknown[]> => {
    const { ok, status, json } = await ask(send, project, path, { ...request, token })
    if (status === 401) throw new SyncError("signed-out", status)
    // The account's row was already there: the same as finding none to save to.
    if (field(json, "code") === "23505") return []
    if (!ok || !Array.isArray(json)) throw new SyncError("failed", status)
    return json
  }
  const versionOf = (found: unknown): number => {
    const version = field(found, "version")
    if (typeof version !== "number") throw new SyncError("failed")
    return version
  }

  return {
    /**
     * The copy, for `syncOnce`. Pass `slots` only when sync is being set up: that first save makes the row. Without them a
     * missing copy stays missing, so a copy deleted on one phone isn't quietly made again by another.
     */
    remote: (slots?: Slots): Remote => ({
      async pull() {
        const [found] = await rows(`${row}&select=version,body`)
        if (!found) return null
        const body = field(found, "body")
        if (typeof body !== "string") throw new SyncError("failed")
        return { version: versionOf(found), body: fromBase64(body) }
      },
      async push(bytes, base) {
        const body = toBase64(bytes)
        const prefer = "return=representation"
        if (base === null && !slots) throw new SyncError("no-copy")
        const [saved] =
          base === null
            ? await rows("/rest/v1/vaults?select=version", { method: "POST", prefer, body: { slots, body } })
            : await rows(`${row}&version=eq.${base}&select=version`, { method: "PATCH", prefer, body: { body } })
        return saved ? { version: versionOf(saved) } : "conflict"
      },
    }),

    /** What a new phone needs before it can open the copy: the wrapped key. Null when there's no copy. */
    async slots(): Promise<Slots | null> {
      const [found] = await rows(`${row}&select=slots`)
      return found ? (field(found, "slots") as Slots) : null
    },

    /** Deletes the copy in the account for good. Every phone keeps its own notebook. */
    async deleteCopy(): Promise<void> {
      await rows(`${row}&select=version`, { method: "DELETE", prefer: "return=representation" })
    },
  }
}
