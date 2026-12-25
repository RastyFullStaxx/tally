// Headlines come from outside, so most of this is about what must never get through: markup, other people's links, stories
// that aren't about everyday costs, and lists that aren't lists. The feeds here are made up.
import assert from "node:assert/strict"
import test from "node:test"
import { choose, GET, plain, readFeed, topicOf } from "../api/news.ts"
import type { Entry } from "../src/lib/model.ts"
import { pickNews, readNews, type Headline } from "../src/lib/news.ts"

const NOW = Date.parse("2026-12-25T04:00:00Z")
const LINK = "https://www.gmanetwork.com/news/money/1/story/"
const item = (title: string, { link = LINK, date = "Thu, 24 Dec 2026 10:00:00 +0800" } = {}) => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`
const feed = (...items: string[]) => `<?xml version="1.0"?><rss><channel><title>News</title>${items.join("")}</channel></rss>`
const titles = (...items: string[]) => readFeed(feed(...items), NOW).map((i) => i.title)

test("a headline comes out as plain text, whatever was put in it", () => {
  assert.equal(plain("<![CDATA[Pump prices <b>down</b> &amp; steady]]>"), "Pump prices down & steady")
  assert.equal(plain("Rice&#32;prices &#x2019;up&#x2019;"), "Rice prices ’up’")
  // What was escaped twice stays harmless text, and reversing or hidden characters go.
  assert.equal(plain("&amp;lt;img src=x onerror=alert(1)&amp;gt; fares"), "&lt;img src=x onerror=alert(1)&gt; fares")
  assert.equal(plain("&lt;script&gt;alert(1)&lt;/script&gt; fuel"), "alert(1) fuel")
  assert.equal(plain("fuel\u202Eecirp\u200B hike"), "fuel ecirp hike")
  assert.equal(plain("<img src=x onerror=alert(1) fuel price"), "")
})

test("only the publisher's own https pages can be linked", () => {
  const with_ = (link: string) => titles(item("Pump prices go down this week", { link })).length
  assert.equal(with_(LINK), 1)
  for (const link of [
    "http://www.gmanetwork.com/a",
    "https://www.gmanetwork.com@evil.example/a",
    "https://evil.example/www.gmanetwork.com",
    "https://www.gmanetwork.com.evil.example/a",
    "https://www.gmanetwork.com:8443/a",
    "javascript:alert(1)",
    "data:text/html,hi",
    "",
  ])
    assert.equal(with_(link), 0, link)
  const [found] = readFeed(feed(item("Pump prices go down this week", { link: `${LINK}?utm_source=x#top` })), NOW)
  assert.equal(found.url, LINK, "without anything that says where the reader came from")
})

test("everyday costs stay, and business that uses the same words goes", () => {
  const kept: [string, string][] = [
    ["Pump prices down for second straight week", "fuel"],
    ["Meralco rates up in January", "power"],
    ["Jeepney fare hike starts Monday", "fares"],
    ["SSS pension increase approved", "benefits"],
    ["Metro Manila minimum wage goes up", "wages"],
    ["Beware of text scams this Christmas", "scam"],
    ["LIST: Bank schedules for the holidays", "banks"],
    ["Noche buena items: price guide out", "prices"],
    ["Presyo ng bigas, bumaba", "prices"],
  ]
  for (const [title, topic] of kept) assert.equal(topicOf(title), topic, title)
  for (const title of [
    "Meralco net income rises",
    "PSEi ends the year lower on inflation worry",
    "Meralco to build solar power plant",
    "Bohol power rates drop",
    "Opinion: the cost of living and us",
    "Company sells P2B bonds as interest rate falls",
    "Maya ruins found in Mexico",
    "Celebrity couple weds",
    "Fared well: a story",
  ])
    assert.equal(topicOf(title), null, title)
})

test("old stories go, and pump prices go sooner", () => {
  const on = (day: string, title: string) => titles(item(title, { date: `${day} Dec 2026 08:00:00 +0800` })).length
  assert.deepEqual([on("20", "Pump prices down"), on("14", "Pump prices down"), on("14", "Food prices steady"), on("09", "Food prices steady"), on("29", "Food prices steady")], [1, 0, 1, 0, 0])
  assert.equal(titles(item("Food prices steady", { date: "soon" })).length, 0)
})

test("the same story twice is one, and no topic takes over", () => {
  const many = ["Pump prices down again this week", "Pump prices again down this week", "Diesel up by P1 on Tuesday", "LPG price cut in January", "Kerosene cheaper by P2"].map((title, i) => ({
    id: `/${i}`,
    topic: "fuel" as const,
    title,
    url: LINK,
    source: "GMA News Online",
    at: `2026-12-2${i}T00:00:00.000Z`,
  }))
  const kept = choose(many).map((i) => i.title)
  assert.equal(kept.length, 3)
  assert.equal(kept.filter((t) => t.startsWith("Pump")).length <= 1, true)
})

test("a huge or broken feed is read quickly and gives nothing", () => {
  const start = performance.now()
  for (const text of ["<".repeat(299_000), "<item>".repeat(50_000), `<item><title>${"<".repeat(200_000)}`, "", "not xml", "<item><title>Pump prices down</title>"])
    assert.deepEqual(readFeed(text, NOW), [])
  assert.ok(performance.now() - start < 1500, `${performance.now() - start} ms`)
})

test("nobody meets a death next to their budget, and a death benefit is still news", () => {
  for (const title of ["Dead body found at MRT station", "Fatal crash at toll plaza", "Bangkay natagpuan sa MRT", "Murder suspect used GCash", "Suicide of teacher after online lending scam"])
    assert.equal(topicOf(title), null, title)
  assert.equal(topicOf("SSS raises death benefit for members"), "benefits")
})

test("a page that refuses isn't an empty feed, so the last good list stays", async () => {
  const real = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response("<title>Access denied</title>")
    const ask = async () => (await GET(new Request("https://tally.example/api/news"))).status
    assert.equal(await ask(), 502)
    // One feed answers with nothing about everyday costs while the others are down: that isn't "no news" either.
    let first = true
    globalThis.fetch = async () => (first ? ((first = false), new Response("<rss><item><title>Something else entirely</title></item></rss>")) : new Response("", { status: 503 }))
    assert.equal(await ask(), 502)
  } finally {
    globalThis.fetch = real
  }
})

test("nobody can ask for anything, and nothing about them is kept", async () => {
  const answer = await GET(new Request("https://tally.example/api/news?url=https://evil.example"))
  assert.equal(answer.status, 404)
  assert.equal(answer.headers.get("set-cookie"), null)
})

const headline = (extra: Partial<Headline> = {}): Headline => ({ id: "/1", topic: "fuel", title: "Pump prices down", url: LINK, source: "GMA News Online", at: "2026-12-24T00:00:00.000Z", ...extra })

test("the phone checks the list again before it draws a link", () => {
  const list = (items: unknown[]) => readNews({ v: 1, at: "2026-12-25T00:00:00Z", items })
  assert.equal(list([headline()])!.items.length, 1)
  const bad = [
    headline({ url: "https://evil.example/a" }),
    headline({ url: "javascript:alert(1)" }),
    headline({ source: "constructor" }),
    headline({ topic: "crypto" as never }),
    headline({ at: "x" }),
    { ...headline(), title: 5 },
    null,
    "x",
  ]
  assert.deepEqual(list(bad)!.items, [])
  for (const x of [null, 5, {}, { v: 2, at: "2026-12-25", items: [] }, { v: 1, at: "x", items: [] }, { v: 1, at: "2026-12-25", items: "no" }]) assert.equal(readNews(x), null)
})

test("what you spend on comes first, one a topic, three at most", () => {
  const entries = ["2026-12-01", "2026-12-08", "2026-12-15"].map((date, i): Entry => ({ id: `${i}`, date, amount: 50000, income: false, note: "gasolina", category: "transport", createdAt: i }))
  const items = [
    headline({ id: "/a", topic: "power", title: "Meralco rate down", at: "2026-12-25T00:00:00.000Z" }),
    headline({ id: "/b", topic: "banks", title: "Bank schedules", at: "2026-12-24T12:00:00.000Z" }),
    headline({ id: "/c", topic: "fuel" }),
    headline({ id: "/d", topic: "fuel", at: "2026-12-23T00:00:00.000Z" }),
    headline({ id: "/e", topic: "scam", at: "2026-12-22T00:00:00.000Z" }),
    headline({ id: "/f", topic: "fares", at: "2026-12-01T00:00:00.000Z" }),
  ]
  assert.deepEqual(
    pickNews({ at: "2026-12-25T00:00:00Z", items }, { entries }, "2026-12-25", NOW).map((h) => h.id),
    ["/c", "/b", "/e"]
  )
})
