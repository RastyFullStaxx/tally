// GET /api/news: a short list of headlines about everyday costs in the Philippines, the same for everyone. It reads a fixed
// list of public feeds, keeps the headline, the source and the link, and nothing else. No address ever comes from the
// request, and nothing about whoever asks is read or kept. Why, and what the publisher allows: docs/adr/0012.
//
// Kept in one file on purpose: Vercel builds it apart from the app.

type Topic = "scam" | "benefits" | "wages" | "fuel" | "power" | "fares" | "banks" | "prices"
export type Item = { id: string; topic: Topic; title: string; url: string; source: string; at: string }

const HOST = "www.gmanetwork.com"
const SOURCE = "GMA News Online"
const FEEDS = ["money", "money/economy", "money/companies", "serbisyopubliko/transportation"].map((path) => `https://data.gmanetwork.com/gno/rss/${path}/feed.xml`)

const DAY = 86_400_000
const MOST_BYTES = 300_000
const PER_TOPIC = 3
const MOST = 20
/** Pump prices change every Tuesday, so last week's story is already wrong. */
const LASTS: Partial<Record<Topic, number>> = { fuel: 7, banks: 7 }
const LASTS_DAYS = 14

/** Whole words or phrases, singular or plural, in English and Tagalog. The first topic that fits is the one. */
const words = (...list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join("|")})(?:s|es)?(?![\\p{L}\\p{N}])`, "u")
const TOPICS: [Topic, RegExp][] = [
  ["scam", words("scam", "phishing", "smishing", "vishing", "online fraud", "investment fraud", "ponzi", "text blast", "budol", "panloloko", "modus", "sec warns?", "bsp warns?")],
  ["benefits", words("sss", "philhealth", "pag-?ibig", "gsis", "4ps", "13th month", "ayuda", "senior citizens? discount", "pension", "pensioner", "pensyon", "pensyonado")],
  ["wages", words("minimum wage", "minimum wage earner", "wage hike", "wage increase", "wage order", "legislated wage", "daily wage", "dagdag[- ]sahod", "umento", "taas[- ]sahod", "sahod")],
  ["fuel", words("pump price", "fuel price", "oil price hike", "oil price rollback", "gasoline", "diesel", "kerosene", "lpg", "rollback", "petrolyo", "gasolina", "krudo")],
  ["power", words("meralco", "power rate", "electricity", "electric bill", "kwh", "water rate", "maynilad", "manila water", "kuryente", "singil sa tubig")],
  [
    "fares",
    words("fare hike", "fare increase", "fare rollback", "fare discount", "fare", "toll", "toll fee", "toll rate", "lrt(?:-\\d)?", "mrt(?:-\\d)?", "beep card", "pamasahe", "pasahe", "libreng sakay"),
  ],
  ["banks", words("bank fee", "transfer fee", "atm fee", "instapay", "pesonet", "gcash", "online banking", "digital bank", "e-?wallet", "bank schedule", "interest rate", "deposit insurance", "pdic")],
  [
    "prices",
    words(
      "inflation",
      "implasyon",
      "cost of living",
      "food price",
      "rice price",
      "presyo ng (?:bigas|bilihin|karne|gulay|isda|itlog|manok)",
      "price (?:freeze|hike|cap|ceiling|increase|spike|guide)",
      "noche buena",
      "basic (?:good|necessitie)",
      "srp",
      "bilihin"
    ),
  ],
]
/** Business news that happens to use the same words, and news nobody should meet next to their budget. */
const DROP = words(
  "psei",
  "share",
  "stock",
  "ipo",
  "net income",
  "profit",
  "earning",
  "stake",
  "bid",
  "bond",
  "gdp",
  "tourism",
  "property",
  "food service",
  "grid",
  "power plant",
  "diesel (?:plant|project)",
  "disbursed",
  "politician",
  "hospital",
  "survey",
  "[mbt]illion",
  "p[\\d.,]+[mbt]",
  "export",
  "graft",
  "complaint",
  "lotto",
  "killed",
  "patay",
  "arrested",
  "arestado",
  "huli",
  "sugatan",
  "dead",
  "death(?! benefit)",
  "die[sd]?",
  "fatal",
  "suicide",
  "rape",
  "rapist",
  "murder",
  "stabbed",
  "crash",
  "bangkay",
  "nahulog",
  "nasawi"
)
/** Prices and rates of one province say nothing to most people, and Tally doesn't know where anyone lives. */
const LOCAL = words(
  "albay",
  "bacolod",
  "baguio",
  "batangas",
  "bicol",
  "bohol",
  "bulacan",
  "cagayan",
  "caraga",
  "cavite",
  "cebu",
  "davao",
  "ilocos",
  "iloilo",
  "laguna",
  "leyte",
  "mindoro",
  "negros",
  "palawan",
  "pampanga",
  "pangasinan",
  "samar",
  "zamboanga"
)
const OPINION = /^\s*(\[|opinion|editorial|column|commentary|yearender)/i

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }
const character = (n: number) => (n > 31 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : " ")

/**
 * A feed's text as plain text. It's from outside, so it's never parsed as markup: entities are read once, whatever looks
 * like a tag after that goes, and so do characters that hide or turn text around.
 */
export const plain = (text: string) =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]{1,6});|&#(\d{1,7});|&(amp|lt|gt|quot|apos|nbsp);/gi, (_, hex: string, dec: string, name: string) =>
      name ? NAMED[name.toLowerCase()] : character(hex ? parseInt(hex, 16) : Number(dec))
    )
    .replace(/<[^>]*>?/g, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()

export function topicOf(title: string): Topic | null {
  if (OPINION.test(title)) return null
  const text = title.toLowerCase().normalize("NFKC").replace(/[‘’]/g, "'").replace(/[‐-―]/g, "-")
  return DROP.test(text) || LOCAL.test(text) ? null : (TOPICS.find(([, is]) => is.test(text))?.[0] ?? null)
}

/** What's between a tag's ends, found by position: no XML parser, so nothing in the feed can make one do anything. */
const inside = (item: string, tag: string) => {
  const from = item.indexOf(`<${tag}>`)
  const to = from < 0 ? -1 : item.indexOf(`</${tag}>`, from)
  return to < 0 ? "" : item.slice(from + tag.length + 2, to).slice(0, 2000)
}

/** The headlines of one feed that are about everyday costs, recent, and linked to the publisher's own site. */
export function readFeed(xml: string, now: number): Item[] {
  const items: Item[] = []
  for (const item of xml
    .slice(0, MOST_BYTES)
    .split(/<item[\s>]/)
    .slice(1, 41)) {
    // prettier-ignore
    const title = plain(inside(item, "title"))
    const topic = title.length >= 12 && title.length <= 160 ? topicOf(title) : null
    const at = Date.parse(inside(item, "pubDate"))
    if (!topic || !(at <= now + DAY / 24 && at > now - (LASTS[topic] ?? LASTS_DAYS) * DAY)) continue
    const link = URL.parse(plain(inside(item, "link")))
    if (link?.protocol !== "https:" || link.username || link.password || link.port || link.hostname !== HOST) continue
    items.push({ id: link.pathname, topic, title, url: link.origin + link.pathname, source: SOURCE, at: new Date(at).toISOString() })
  }
  return items
}

const terms = (title: string) => new Set(title.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu))
const alike = (a: string, b: string) => {
  const [x, y] = [terms(a), terms(b)]
  const both = [...x].filter((w) => y.has(w)).length
  return both / Math.max(1, x.size + y.size - both) >= 0.6
}

/** The newest few of each topic, each story once. */
export function choose(items: readonly Item[]): Item[] {
  const kept: Item[] = []
  for (const item of [...items].sort((a, b) => (a.at < b.at ? 1 : -1)))
    if (kept.filter((k) => k.topic === item.topic).length < PER_TOPIC && !kept.some((k) => k.id === item.id || alike(k.title, item.title))) kept.push(item)
  return kept.slice(0, MOST)
}

async function load(url: string): Promise<string> {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000), headers: { "User-Agent": "Tally-news/1", Accept: "application/rss+xml, application/xml" } })
  if (!response.ok || !response.body) throw new Error(`${response.status}`)
  const decoder = new TextDecoder()
  let text = ""
  for await (const chunk of response.body) {
    text += decoder.decode(chunk as Uint8Array, { stream: true })
    if (text.length > MOST_BYTES) throw new Error("too long")
  }
  // A page that says no with a 200 isn't a feed with nothing in it.
  if (!text.includes("<item")) throw new Error("not a feed")
  return text
}

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" }

/** The shared cache answers nearly every request. When every feed fails, an error lets it keep the last good list. */
export async function GET(request: Request): Promise<Response> {
  // A query would make a copy of its own in the cache, and there's nothing to ask for.
  if (new URL(request.url).search) return new Response("{}", { status: 404, headers: { ...HEADERS, "Cache-Control": "public, s-maxage=86400" } })
  const now = Date.now()
  const feeds = await Promise.allSettled(FEEDS.map(async (url) => readFeed(await load(url), now)))
  const read = feeds.flatMap((f) => (f.status === "fulfilled" ? [f.value] : []))
  const items = choose(read.flat())
  // With a feed down and nothing in the others, "no news" isn't known.
  if (!items.length && read.length < FEEDS.length) return new Response("{}", { status: 502, headers: { ...HEADERS, "Cache-Control": "no-store" } })
  const fresh = read.length === FEEDS.length ? 3600 : 600
  return new Response(JSON.stringify({ v: 1, at: new Date(now).toISOString(), items }), {
    headers: { ...HEADERS, "Cache-Control": `public, max-age=300, s-maxage=${fresh}, stale-while-revalidate=86400, stale-if-error=604800` },
  })
}
