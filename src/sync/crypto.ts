// Sealing the notebook before it leaves the phone, so whoever stores the copy can't read it. The browser's own WebCrypto
// does all of it. A random key seals the notebook, and that key is stored beside the copy wrapped by a recovery code.
// The phone keeps the key itself, so the code is only typed on a new phone. Nothing here ever logs a key or a code.

/** What the first byte of a sealed copy says: how it's sealed. Raise it when that changes. */
const FORMAT = 1
const IV = 12

// 28 of these is 140 random bits. No I, L, O or U: they look like other characters, and `readCode` puts them right.
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const CODE_LENGTH = 28

/** The notebook's key wrapped by a recovery code, as stored beside the copy. `v` says how, so it can change later. */
export type Slot = { v: 1; salt: string; iv: string; key: string }

type Bytes = Uint8Array<ArrayBuffer>
const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length))
const text = new TextEncoder()

export function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
export const fromBase64 = (base64: string): Bytes => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

const through = (bytes: Bytes, stream: CompressionStream | DecompressionStream) => new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()

/** Seals anything JSON can hold: a format byte, a new random IV, then the compressed text under AES-256-GCM. */
export async function seal(key: CryptoKey, value: unknown): Promise<Bytes> {
  const format = Uint8Array.of(FORMAT)
  const iv = random(IV)
  const zipped = await through(text.encode(JSON.stringify(value)), new CompressionStream("gzip"))
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: format }, key, zipped)
  return new Uint8Array(await new Blob([format, iv, sealed]).arrayBuffer())
}

/** What was sealed. Throws, in words for the screen, when the key is another one or a single byte was changed. */
export async function open(key: CryptoKey, body: Uint8Array): Promise<unknown> {
  if (body[0] > FORMAT) throw new Error("The copy in your account was made by a newer Tally. Update the app on this phone first.")
  const iv = body.slice(1, 1 + IV)
  const zipped = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: body.slice(0, 1) }, key, body.slice(1 + IV)).catch(() => {
    throw new Error("This phone's key doesn't open the copy in your account.")
  })
  return JSON.parse(await new Response(await through(new Uint8Array(zipped), new DecompressionStream("gzip"))).text())
}

/** The code as it's compared: spaces, dashes and case don't matter, and O, I and L are read as the digits they look like. */
const readCode = (typed: string) =>
  typed
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")

const newCode = () =>
  Array.from(random(CODE_LENGTH), (byte) => LETTERS[byte % 32])
    .join("")
    .replace(/.{4}(?=.)/g, "$&-")

/** The key a code stands for. The code is random and long, so it needs no slow hashing the way a chosen password would. */
async function wrappingKey(code: string, salt: Bytes, use: "wrapKey" | "unwrapKey") {
  const secret = await crypto.subtle.importKey("raw", text.encode(code), "HKDF", false, ["deriveKey"])
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: text.encode("tally recovery code v1") }, secret, { name: "AES-GCM", length: 256 }, false, [use])
}

/** Opens a slot with the recovery code. The key it gives back can be kept in IndexedDB and used, but never read out. */
export async function unwrap(slot: Slot, typed: string): Promise<CryptoKey> {
  if (slot.v !== 1) throw new Error("The copy in your account was made by a newer Tally. Update the app on this phone first.")
  const code = readCode(typed)
  if (code.length !== CODE_LENGTH) throw new Error(`The recovery code has ${CODE_LENGTH} letters and digits. This one has ${code.length}.`)
  try {
    const wrapping = await wrappingKey(code, fromBase64(slot.salt), "unwrapKey")
    return await crypto.subtle.unwrapKey("raw", fromBase64(slot.key), wrapping, { name: "AES-GCM", iv: fromBase64(slot.iv) }, "AES-GCM", false, ["encrypt", "decrypt"])
  } catch {
    throw new Error("That recovery code doesn't open this copy. Check each group and try again.")
  }
}

/**
 * A new random key and the recovery code that brings it back. Show the code once and store only the slot. The key is
 * handed over by opening the slot with the code, so a code that doesn't work can never be shown.
 */
export async function newKey(): Promise<{ key: CryptoKey; code: string; slot: Slot }> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"])
  const code = newCode()
  const salt = random(16)
  const iv = random(IV)
  const wrapped = await crypto.subtle.wrapKey("raw", key, await wrappingKey(readCode(code), salt, "wrapKey"), { name: "AES-GCM", iv })
  const slot: Slot = { v: 1, salt: toBase64(salt), iv: toBase64(iv), key: toBase64(new Uint8Array(wrapped)) }
  return { key: await unwrap(slot, code), code, slot }
}
