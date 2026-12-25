// Signing in and syncing (ADR 0008), which ship switched off. The server here is a stand-in that follows the rules in
// supabase/migrations/0001_vaults.sql, so nothing in this file touches a network.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import test from "node:test"
import { addEntries, editEntry, removeEntries } from "../src/lib/ledger.ts"
import type { Data, Entry } from "../src/lib/model.ts"
import { fromBase64, newKey, open, seal, toBase64, unwrap } from "../src/sync/crypto.ts"
import { syncOnce, type Remote } from "../src/sync/engine.ts"
import { SyncError, supabaseAuth, supabaseVault, type Problem, type Session } from "../src/sync/supabase.ts"

const EMPTY: Data = { entries: [], budget: 0 }
const entry = (id: string, at = 1, extra: Partial<Entry> = {}): Entry => ({ id, date: "2026-12-01", amount: 12000, income: false, note: "lunch with Ana", category: "food", createdAt: at, ...extra })
const book = (...ids: string[]): Data => ({ entries: ids.map((id) => entry(id)), budget: 0 })
const ids = (d: Data) => d.entries.map((e) => e.id).sort()

test("switched off: the app imports none of this", () => {
  const src = new URL("../src/", import.meta.url)
  const users = readdirSync(src, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("sync/"))
    .filter((file) => /from "[^"]*\/sync\/(engine|crypto|supabase)/.test(readFileSync(new URL(file, src), "utf8")))
  assert.deepEqual(users, [])
})

// The engine, with copies in plain JSON: sealing is tested on its own below.

const pack = async (x: unknown) => new TextEncoder().encode(JSON.stringify(x))
const unpack = async (body: Uint8Array): Promise<unknown> => JSON.parse(new TextDecoder().decode(body))

/** An account's copy in memory. `during` runs while a request is on its way, which is when things go wrong. */
function account(first: unknown = null) {
  let copy: { version: number; body: Uint8Array } | null = first ? { version: 1, body: new TextEncoder().encode(JSON.stringify(first)) } : null
  const calls: string[] = []
  const during: { pull?: () => void; push?: () => void } = {}
  const remote: Remote = {
    async pull() {
      calls.push("pull")
      const found = copy
      during.pull?.()
      return found
    },
    async push(body, base) {
      calls.push("push")
      during.push?.()
      if (base !== (copy?.version ?? null)) return "conflict"
      copy = { version: (base ?? 0) + 1, body }
      return { version: copy.version }
    },
  }
  return { remote, calls, during, holds: () => copy && (JSON.parse(new TextDecoder().decode(copy.body)) as Data), version: () => copy?.version ?? null }
}

function phone(data: Data) {
  const it = { data, saves: 0 }
  const sync = (remote: Remote) =>
    syncOnce({
      local: () => it.data,
      save: (d) => {
        it.data = d
        it.saves++
      },
      remote,
      seal: pack,
      open: unpack,
    })
  return Object.assign(it, { sync })
}

test("the first sync makes the copy, and syncing again sends and saves nothing", async () => {
  const cloud = account()
  const a = phone(book("a", "b"))
  assert.deepEqual(await a.sync(cloud.remote), { kind: "synced", received: false, sent: true })
  assert.deepEqual(cloud.holds(), book("a", "b"))
  assert.deepEqual(await a.sync(cloud.remote), { kind: "synced", received: false, sent: false })
  assert.deepEqual(cloud.calls, ["pull", "push", "pull"])
  assert.equal(a.saves, 0)
})

test("an empty phone never makes an empty copy, and gets everything back from a full one", async () => {
  const none = account()
  assert.deepEqual(await phone(EMPTY).sync(none.remote), { kind: "synced", received: false, sent: false })
  assert.equal(none.version(), null)
  const cloud = account(book("a", "b"))
  const wiped = phone(EMPTY)
  assert.deepEqual(await wiped.sync(cloud.remote), { kind: "synced", received: true, sent: false })
  assert.deepEqual(ids(wiped.data), ["a", "b"])
  assert.equal(cloud.version(), 1)
})

test("two phones end up with the same notebook, whatever order their entries are in", async () => {
  const cloud = account()
  const [a, b] = [phone(book("a", "shared")), phone(book("shared", "b"))]
  await a.sync(cloud.remote)
  assert.deepEqual(await b.sync(cloud.remote), { kind: "synced", received: true, sent: true })
  assert.deepEqual(await a.sync(cloud.remote), { kind: "synced", received: true, sent: false })
  assert.deepEqual(ids(a.data), ["a", "b", "shared"])
  for (const p of [a, b, a, b]) assert.deepEqual(await p.sync(cloud.remote), { kind: "synced", received: false, sent: false })
  a.data = removeEntries(a.data, ["shared"], 50).data
  await a.sync(cloud.remote)
  await b.sync(cloud.remote)
  assert.deepEqual(ids(b.data), ["a", "b"])
})

test("an entry typed while a request is on its way is never lost", async () => {
  const cloud = account(book("theirs"))
  const a = phone(book("mine"))
  let typed = 0
  const type = () => (a.data = addEntries(a.data, [entry(`typed${++typed}`)]))
  cloud.during.pull = type
  cloud.during.push = type
  await a.sync(cloud.remote)
  assert.deepEqual(ids(a.data), ["mine", "theirs", "typed1", "typed2"])
  assert.deepEqual(ids(cloud.holds()!), ["mine", "theirs", "typed1"], "the one typed during the upload waits for the next sync")
  cloud.during.pull = cloud.during.push = undefined
  await a.sync(cloud.remote)
  assert.deepEqual(ids(cloud.holds()!), ["mine", "theirs", "typed1", "typed2"])
})

test("when another phone saves first, it starts again and keeps both", async () => {
  const cloud = account(book("old"))
  const [a, b] = [phone(book("a")), phone(book("b"))]
  let first = true
  let other: Promise<unknown> | undefined
  const { push } = cloud.remote
  cloud.remote.push = async (body, base) => {
    if (first) {
      first = false
      other = b.sync(cloud.remote)
      await other
    }
    return push(body, base)
  }
  assert.deepEqual(await a.sync(cloud.remote), { kind: "synced", received: true, sent: true })
  await other
  assert.deepEqual(ids(cloud.holds()!), ["a", "b", "old"])
  assert.deepEqual(ids(a.data), ["a", "b", "old"])
})

test("two first syncs at once: one makes the copy, the other joins it", async () => {
  const cloud = account()
  const [a, b] = [phone(book("a")), phone(book("b"))]
  await Promise.all([a.sync(cloud.remote), b.sync(cloud.remote)])
  assert.deepEqual(ids(cloud.holds()!), ["a", "b"])
  assert.equal(cloud.version(), 2)
})

test("it gives up after three conflicts, with everything it read already kept", async () => {
  const cloud = account(book("theirs"))
  cloud.remote.push = async () => {
    cloud.calls.push("push")
    return "conflict"
  }
  const a = phone(book("mine"))
  assert.deepEqual(await a.sync(cloud.remote), { kind: "busy" })
  assert.deepEqual(cloud.calls, ["pull", "push", "pull", "push", "pull", "push"])
  assert.deepEqual(ids(a.data), ["mine", "theirs"])
})

test("a lost answer to a save that did arrive does no harm", async () => {
  const cloud = account(book("theirs"))
  const a = phone(book("mine"))
  const { push } = cloud.remote
  cloud.remote.push = async (body, base) => {
    await push(body, base)
    throw new SyncError("offline")
  }
  await assert.rejects(a.sync(cloud.remote), { problem: "offline" })
  assert.deepEqual(ids(a.data), ["mine", "theirs"])
  cloud.remote.push = push
  assert.deepEqual(await a.sync(cloud.remote), { kind: "synced", received: false, sent: false })
  assert.equal(cloud.version(), 2)
})

test("an old copy put back by the server takes nothing away", async () => {
  const a = phone({ ...book("a", "b"), deleted: { c: 9 } })
  a.data = editEntry(a.data, { ...a.data.entries[0], amount: 55500 }, 20)
  const cloud = account(book("a", "c"))
  await a.sync(cloud.remote)
  assert.deepEqual(ids(a.data), ["a", "b"])
  assert.equal(cloud.holds()!.entries.find((e) => e.id === "a")?.amount, 55500)
})

test("a copy that can't be read whole is left alone: nothing in, nothing out", async () => {
  const newer = {
    "a category this build doesn't know": { ...book("a"), entries: [entry("a"), { ...entry("n"), category: "pets" }] },
    "a kind of bill this build doesn't know": { ...book("a"), planned: [{ id: "p", name: "Gym", amount: 100, category: "health", every: "fourweeks", from: "2026-12-01", at: 1 }] },
    "not a notebook": { hello: 1 },
    "not even an object": 7,
  }
  for (const [name, copy] of Object.entries(newer)) {
    const cloud = account(copy)
    const a = phone(book("mine"))
    const outcome = await a.sync(cloud.remote)
    assert.equal(outcome.kind, "unreadable", name)
    assert.deepEqual([cloud.calls, cloud.version(), cloud.holds(), a.saves, a.data], [["pull"], 1, copy, 0, book("mine")], name)
  }
  const cloud = account(book("theirs"))
  const a = phone(book("mine"))
  const outcome = await syncOnce({ local: () => a.data, save: () => assert.fail("saved"), remote: cloud.remote, seal: pack, open: () => Promise.reject(new Error("Wrong key")) })
  assert.deepEqual(outcome, { kind: "unreadable", why: "Wrong key" })
  assert.deepEqual(cloud.calls, ["pull"])
})

test("what a phone sends always reads back whole, also when its own notebook has something odd in it", async () => {
  // Parts worth more than the entry: shown on this phone until it reloads, dropped when read.
  const odd: Data = { ...book("a"), entries: [entry("a", 1, { parts: [{ category: "health", amount: 99999900 }] })], quiet: [], deleted: {} }
  const cloud = account()
  await phone(odd).sync(cloud.remote)
  const b = phone(EMPTY)
  assert.deepEqual(await b.sync(cloud.remote), { kind: "synced", received: true, sent: false })
  assert.deepEqual(ids(b.data), ["a"])
})

test("what a newer version added is kept here and sent back as it came", async () => {
  const trips = [{ id: "t", name: "Baguio", at: 3 }]
  const cloud = account({ ...book("a"), trips, entries: [{ ...entry("a"), trip: "t" }] })
  const a = phone(book("mine"))
  assert.deepEqual(await a.sync(cloud.remote), { kind: "synced", received: true, sent: true })
  a.data = editEntry(a.data, { ...entry("a"), amount: 55500 }, 20)
  await a.sync(cloud.remote)
  const copy = cloud.holds() as Data & { trips: unknown }
  assert.deepEqual(copy.trips, trips)
  assert.deepEqual(
    copy.entries.find((e) => e.id === "a"),
    { ...entry("a"), amount: 55500, updatedAt: 20, trip: "t" }
  )
  // Set aside by an older version, and clear to this one.
  const later = account({ ...book("a"), unread: [entry("b")] })
  assert.equal((await a.sync(later.remote)).kind, "synced")
  assert.ok(ids(a.data).includes("b"))
})

test("a save that fails here stops the sync before anything is sent", async () => {
  const cloud = account(book("theirs"))
  const full = () => {
    throw new Error("Storage is full")
  }
  await assert.rejects(syncOnce({ local: () => book("mine"), save: full, remote: cloud.remote, seal: pack, open: unpack }), /full/)
  assert.deepEqual(cloud.calls, ["pull"])
})

// Sealing.

test("a sealed notebook opens to exactly what went in, and looks different every time", async () => {
  const { key } = await newKey()
  const data = { ...book("a", "b"), goal: { name: "₱ piña 🐱", amount: 5 } }
  const [one, two] = [await seal(key, data), await seal(key, data)]
  assert.deepEqual(await open(key, one), data)
  assert.deepEqual(await open(key, two), data)
  assert.equal(one[0], 1, "the format byte")
  assert.notDeepEqual(one.slice(1, 13), two.slice(1, 13), "a new IV each time")
  assert.ok(!Buffer.from(one).includes("Ana"))
  const long = { ...EMPTY, entries: Array.from({ length: 2000 }, (_, i) => entry(`id-${i}`)) }
  assert.ok((await seal(key, long)).length < JSON.stringify(long).length / 5, "compressed before it's sealed")
})

test("one changed byte anywhere, a cut-off copy or another key opens nothing", async () => {
  const { key } = await newKey()
  const body = await seal(key, book("a"))
  for (let i = 0; i < body.length; i++) {
    const bad = body.slice()
    bad[i] ^= 1
    await assert.rejects(open(key, bad), /doesn't open/, `byte ${i}`)
  }
  for (const length of [0, 1, 12, 13, 28, body.length - 1]) await assert.rejects(open(key, body.slice(0, length)), /doesn't open/)
  await assert.rejects(open((await newKey()).key, body), /doesn't open/)
  const newer = body.slice()
  newer[0] = 2
  await assert.rejects(open(key, newer), /newer Tally/)
})

test("the recovery code brings the key back, however it's typed", async () => {
  const { key, code, slot } = await newKey()
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/)
  const body = await seal(key, book("a"))
  const plain = code.replaceAll("-", "")
  const asTyped = [code, plain, ` ${code.toLowerCase()} \n`, plain.replace(/(.{7})/g, "$1 "), code.replaceAll("-", "\u2014"), code.replaceAll("0", "O").replaceAll("1", "l")]
  for (const typed of asTyped) assert.deepEqual(await open(await unwrap(slot, typed), body), book("a"), typed)
})

test("a wrong code says so, and a code that's too short says that instead", async () => {
  const [mine, other] = [await newKey(), await newKey()]
  await assert.rejects(unwrap(mine.slot, other.code), /doesn't open this copy/)
  const swapped = (mine.code[0] === "A" ? "B" : "A") + mine.code.slice(1)
  await assert.rejects(unwrap(mine.slot, swapped), /doesn't open this copy/)
  await assert.rejects(unwrap(mine.slot, ""), /28 letters and digits. This one has 0/)
  await assert.rejects(unwrap(mine.slot, mine.code.slice(0, -1)), /This one has 27/)
  await assert.rejects(unwrap({ ...mine.slot, v: 2 as 1 }, mine.code), /newer Tally/)
  await assert.rejects(unwrap({ ...mine.slot, key: "!" }, mine.code), /doesn't open this copy/)
})

test("codes, salts and keys are never the same twice, and the phone's key can't be read out", async () => {
  const made = await Promise.all(Array.from({ length: 20 }, newKey))
  for (const read of [(k: (typeof made)[0]) => k.code, (k: (typeof made)[0]) => k.slot.salt, (k: (typeof made)[0]) => k.slot.key]) assert.equal(new Set(made.map(read)).size, made.length)
  await assert.rejects(crypto.subtle.exportKey("raw", made[0].key))
  await assert.rejects(crypto.subtle.exportKey("raw", await unwrap(made[0].slot, made[0].code)))
  const bytes = crypto.getRandomValues(new Uint8Array(1000))
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes)
})

// Supabase, played by a function with the same rules as the SQL.

const PROJECT = { url: "https://example.supabase.co/", key: "sb_publishable_example" }
const ANA = "ana@example.com"
type Row = { version: number; slots: unknown; body: string }

function supabase() {
  const rows = new Map<string, Row>()
  const tokens = new Map<string, string>() // access token to account
  const refreshes = new Map<string, string>()
  const seen: { method: string; url: string; headers: Record<string, string>; body: string }[] = []
  let made = 0
  const session = (user: string) => {
    const [access_token, refresh_token] = [`access-${++made}`, `refresh-${made}`]
    tokens.set(access_token, user)
    refreshes.set(refresh_token, user)
    return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, user: { id: user, email: `${user}@example.com` } }
  }
  const answer = (status: number, json?: unknown) => new Response(json === undefined ? null : JSON.stringify(json), { status })

  const send = async function (this: unknown, input: string | URL | Request, init: RequestInit = {}) {
    assert.equal(this, undefined, "browsers refuse a fetch called as someone else's method")
    const url = new URL(String(input))
    const headers = init.headers as Record<string, string>
    const { method = "GET" } = init
    seen.push({ method, url: String(input), headers, body: String(init.body ?? "") })
    assert.ok(init.signal instanceof AbortSignal, "every request can time out")
    if (headers.apikey !== PROJECT.key) return answer(401)
    const body = init.body ? JSON.parse(String(init.body)) : {}
    const user = tokens.get(headers.Authorization?.replace("Bearer ", "") ?? "")
    switch (url.pathname) {
      case "/auth/v1/otp":
        return answer(200, {})
      case "/auth/v1/verify":
        return body.token === "123456" && body.type === "email"
          ? answer(200, session(body.email.split("@")[0]))
          : answer(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" })
      case "/auth/v1/token": {
        const owner = refreshes.get(body.refresh_token)
        refreshes.delete(body.refresh_token)
        return owner ? answer(200, session(owner)) : answer(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" })
      }
      case "/auth/v1/logout":
        if (!user) return answer(403, { code: 403, error_code: "session_not_found" })
        tokens.delete(headers.Authorization.replace("Bearer ", ""))
        return answer(204)
    }
    assert.equal(url.pathname, "/rest/v1/vaults")
    if (!user) return answer(401, { code: "PGRST303", message: "JWT expired" })
    const picked = (row: Row) => Object.fromEntries((url.searchParams.get("select") ?? "").split(",").map((k) => [k, row[k as keyof Row]]))
    if (method === "POST") {
      assert.deepEqual(Object.keys(body).sort(), ["body", "slots"], "the only columns a phone may write")
      if (rows.has(user)) return answer(409, { code: "23505", message: "duplicate key value violates unique constraint" })
      rows.set(user, { version: 1, ...body })
      return answer(201, [picked(rows.get(user)!)])
    }
    // Row security: a row that isn't yours doesn't exist.
    const row = rows.get(user)
    const wanted = url.searchParams.get("version")
    const found = row && url.searchParams.get("user_id") === `eq.${user}` && (!wanted || wanted === `eq.${row.version}`) ? row : null
    if (found && method === "PATCH") {
      assert.deepEqual(Object.keys(body), ["body"])
      Object.assign(found, body, { version: found.version + 1 })
    }
    if (found && method === "DELETE") rows.delete(user)
    return answer(200, found ? [picked(found)] : [])
  } as typeof fetch
  return { send, rows, tokens, seen }
}

const signIn = (send: typeof fetch, email = ANA) => supabaseAuth(send, PROJECT).verifyCode(email, "123 456")
const answering =
  (status: number, body = "{}"): typeof fetch =>
  async () =>
    new Response(status === 204 ? null : body, { status })
const problem = (p: Problem) => (error: unknown) => error instanceof SyncError && error.problem === p && error.message.length > 20

test("signing in: the code is asked for, checked and turned into a session, and nothing private is in an address", async () => {
  const server = supabase()
  const auth = supabaseAuth(server.send, PROJECT)
  await auth.requestCode(` ${ANA} `)
  assert.deepEqual(JSON.parse(server.seen[0].body), { email: ANA, create_user: true })
  await assert.rejects(auth.verifyCode(ANA, "000000"), problem("wrong-code"))
  const session = await auth.verifyCode(ANA, " 123 456 ")
  assert.deepEqual(session.user, { id: "ana", email: ANA })
  const next = await auth.refresh(session.refresh)
  assert.notEqual(next.token, session.token)
  await assert.rejects(auth.refresh(session.refresh), problem("signed-out"), "a refresh token works once")
  await auth.signOut(next.token)
  await auth.signOut(next.token) // already signed out: fine
  for (const { url, headers } of server.seen) {
    assert.ok(url.startsWith("https://example.supabase.co/auth/v1/"), url)
    assert.doesNotMatch(url, /ana|access-|refresh-|123/)
    assert.ok(!headers.Authorization?.includes("sb_publishable"), "the publishable key only goes in apikey")
  }
})

test("the copy: made once with its slots, read back, saved only over the version it was based on", async () => {
  const server = supabase()
  const vault = supabaseVault(server.send, PROJECT, await signIn(server.send))
  const { slot } = await newKey()
  const bytes = (n: number) => Uint8Array.of(1, n, 255)
  assert.equal(await vault.remote().pull(), null)
  assert.equal(await vault.slots(), null)
  await assert.rejects(vault.remote().push(bytes(1), null), problem("no-copy"))
  assert.deepEqual(await vault.remote({ recovery: slot }).push(bytes(1), null), { version: 1 })
  assert.equal(await vault.remote({ recovery: slot }).push(bytes(2), null), "conflict", "another phone set it up first")
  assert.deepEqual(await vault.slots(), { recovery: slot })
  assert.deepEqual(await vault.remote().push(bytes(3), 1), { version: 2 })
  assert.equal(await vault.remote().push(bytes(4), 1), "conflict", "based on an old version")
  assert.deepEqual(await vault.remote().pull(), { version: 2, body: bytes(3) })
  const ben = supabaseVault(server.send, PROJECT, await signIn(server.send, "ben@example.com"))
  assert.equal(await ben.remote().pull(), null, "someone else's copy isn't there")
  await vault.deleteCopy()
  assert.equal(server.rows.size, 0)
  assert.equal(await vault.remote().push(bytes(5), 2), "conflict")
  await assert.rejects(vault.remote().push(bytes(5), null), problem("no-copy"), "a deleted copy isn't made again by itself")
})

test("every way it can fail has its own name", async () => {
  const session: Session = { token: "t", refresh: "r", user: { id: "ana", email: ANA } }
  const pull = (send: typeof fetch) => supabaseVault(send, PROJECT, session).remote().pull()
  const down: typeof fetch = async () => {
    throw new TypeError("Failed to fetch")
  }
  const cut: typeof fetch = async () => new Response(new ReadableStream({ start: (c) => c.error(new Error("reset")) }))
  await assert.rejects(pull(down), problem("offline"))
  await assert.rejects(pull(cut), problem("offline"), "dropped halfway through the answer")
  await assert.rejects(pull(answering(540)), problem("paused"))
  await assert.rejects(pull(answering(402)), problem("paused"))
  await assert.rejects(pull(answering(401)), problem("signed-out"))
  await assert.rejects(pull(answering(429)), problem("too-soon"))
  for (const [status, body] of [
    [500],
    [503, "<html>"],
    [403, '{"code":"42501"}'],
    [200, "<html>Welcome to the cafe wifi</html>"],
    [200, "{}"],
    [200, '[{"version":"1","body":"AA=="}]'],
    [200, '[{"version":1}]'],
  ] as [number, string?][]) {
    await assert.rejects(pull(answering(status, body)), problem("failed"), `${status} ${body}`)
  }
  const auth = (send: typeof fetch) => supabaseAuth(send, PROJECT)
  await assert.rejects(auth(answering(429)).requestCode(ANA), problem("too-soon"))
  await assert.rejects(auth(answering(422)).requestCode(ANA), problem("failed"))
  await assert.rejects(auth(answering(500)).verifyCode(ANA, "123456"), problem("failed"), "a broken server isn't a wrong code")
  await assert.rejects(auth(answering(200)).verifyCode(ANA, "123456"), problem("failed"))
  await assert.rejects(auth(answering(503)).refresh("r"), problem("failed"), "a broken server doesn't sign anyone out")
  await assert.rejects(auth(down).refresh("r"), problem("offline"))
  // The account was deleted while its token still worked: a clash of another kind, not a busy copy.
  const gone = supabaseVault(answering(409, '{"code":"23503"}'), PROJECT, session).remote({ recovery: (await newKey()).slot })
  await assert.rejects(gone.push(Uint8Array.of(1), null), problem("failed"))
})

test("all of it together: set up on one phone, join from another, keep up, and carry on past an expired token", async () => {
  const server = supabase()
  /** What the app will do around `syncOnce`: refresh once when the token has run out. See src/sync/README.md. */
  const device = (data: Data) => {
    const it = { data, session: null as Session | null, key: null as CryptoKey | null }
    const once = (slots?: Parameters<ReturnType<typeof supabaseVault>["remote"]>[0]) =>
      syncOnce({
        local: () => it.data,
        save: (d) => (it.data = d),
        remote: supabaseVault(server.send, PROJECT, it.session!).remote(slots),
        seal: (d) => seal(it.key!, d),
        open: (body) => open(it.key!, body),
      })
    const sync = async (slots?: Parameters<typeof once>[0]) => {
      try {
        return await once(slots)
      } catch (error) {
        if (!(error instanceof SyncError) || error.problem !== "signed-out") throw error
        it.session = await supabaseAuth(server.send, PROJECT).refresh(it.session!.refresh)
        return once(slots)
      }
    }
    return Object.assign(it, { sync })
  }

  const a = device(book("a"))
  a.session = await signIn(server.send)
  const made = await newKey()
  a.key = made.key
  assert.deepEqual(await a.sync({ recovery: made.slot }), { kind: "synced", received: false, sent: true })

  // A new phone, or this one after its storage was wiped: only the email and the recovery code are left.
  const b = device(book("b"))
  b.session = await signIn(server.send)
  const slots = await supabaseVault(server.send, PROJECT, b.session).slots()
  b.key = await unwrap(slots!.recovery, made.code)
  assert.deepEqual(await b.sync(), { kind: "synced", received: true, sent: true })
  assert.deepEqual(ids(b.data), ["a", "b"])

  server.tokens.clear()
  assert.deepEqual(await a.sync(), { kind: "synced", received: true, sent: false })
  assert.deepEqual(ids(a.data), ["a", "b"])

  // A phone with some other key can't open the copy, and leaves it as it is.
  const before = structuredClone([...server.rows])
  const c = device(book("c"))
  c.session = await signIn(server.send)
  c.key = (await newKey()).key
  assert.equal((await c.sync()).kind, "unreadable")
  assert.deepEqual([...server.rows], before)
  assert.deepEqual(ids(c.data), ["c"])

  for (const { url, body } of server.seen) assert.doesNotMatch(url + body, /lunch|12000/, "nothing readable ever leaves the phone")
})
