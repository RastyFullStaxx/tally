// Finding an entry again. A search has to forgive how it's typed, and its totals have to agree with the Book.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { bookOf, spentOn } from "../src/lib/book.ts"
import { categoriesOf } from "../src/lib/categories.ts"
import { dayInMonth, shiftDay } from "../src/lib/dates.ts"
import { CATEGORIES, EXPENSES, type CategoryId, type Entry } from "../src/lib/model.ts"
import { byMonth, datesIn, monthIn, monthToken, readQuery, search, suggest, type Token } from "../src/lib/search.ts"

const today = "2026-12-25" // a Friday
let made = 0
const entry = (date: string, pesos: number, note: string, category: CategoryId = "food", more: Partial<Entry> = {}): Entry => ({
  id: `e${++made}`,
  date,
  amount: Math.round(pesos * 100),
  income: category === "income",
  note,
  category,
  createdAt: made,
  ...more,
})

const receipt = entry("2026-12-05", 2000, "puregold", "groceries", {
  parts: [
    { category: "health", amount: 50000, note: "medicine" },
    { category: "food", amount: 30000, note: "rice meal" },
  ],
})
const notebook: Entry[] = [
  entry("2025-10-14", 90, "taho"),
  entry("2026-10-03", 150, "grab home", "transport"),
  entry("2026-10-10", 120, "Grab to office", "transport"),
  entry("2026-10-11", 245, "Jollibee"),
  entry("2026-11-02", 245.5, "jollibee with Ana"),
  entry("2026-11-05", 180, "Piña shake"),
  entry("2026-11-06", 60, "ensaymada 🍩"),
  entry("2026-11-10", 320, "grab airport", "transport"),
  entry("2026-11-20", 85, "7-eleven"),
  entry("2026-11-21", 1500, "S&R", "groceries"),
  entry("2026-11-22", 400, "dog food", "groceries"),
  entry("2026-11-23", 700, "unit 245 repair (c++ book)", "other"),
  receipt,
  entry("2026-12-10", 1200, "dinner", "food", { people: [{ name: "Ana", amount: 40000 }] }),
  entry("2026-12-11", 300, "refund lazada", "shopping", { income: true }),
  entry("2026-12-12", 1000, "lazada shoes", "shopping"),
  entry("2026-12-13", 5000, "lent carlo", "other", { people: [{ name: "Carlo", amount: 500000 }] }),
  entry("2026-12-14", 2000, "from Mama", "income", { people: [{ name: "Mama", amount: 200000 }] }),
  entry("2026-12-15", 18500, "salary", "income"),
  entry("2026-12-18", 9250, "13th month", "income"),
  entry("2026-12-19", 3000, "laptop", "savings"),
  entry("2026-12-20", 500, "laptop", "savings", { income: true }),
  entry("2026-12-21", 1000, "carlo paid", "income", { people: [{ name: "Carlo", amount: 100000 }] }),
  entry("2026-12-24", 200, "grab home", "transport"),
  entry("2026-12-25", 50, "groceries bag", "other"),
]

const find = (text: string, tokens: Token[] = [], entries: readonly Entry[] = notebook) => search(entries, text, tokens, today)
const notes = (text: string, tokens: Token[] = [], entries?: readonly Entry[]) => find(text, tokens, entries).hits.map((h) => h.entry.note)
const dates = (text: string): string[] => readQuery(text, today).tokens.flatMap((t) => (t.kind === "date" ? [t.from, t.to] : []))
const category = (id: CategoryId): Token => ({ kind: "category", category: id })
const labels = (text: string, entries: readonly Entry[] = notebook) => suggest(entries, text, today).map((s) => s.label)

test("every word has to match, in any order and however it's written", () => {
  assert.deepEqual(notes("grab"), ["grab home", "grab airport", "Grab to office", "grab home"])
  assert.deepEqual(notes("GRAB home"), ["grab home", "grab home"])
  assert.deepEqual(notes("home grab"), ["grab home", "grab home"])
  assert.deepEqual(notes("grab, office!"), ["Grab to office"])
  assert.deepEqual(notes("grab jollibee"), [])
  assert.deepEqual(notes("pina"), ["Piña shake"])
  assert.deepEqual(notes("PIÑA"), ["Piña shake"])
  assert.deepEqual(notes("pin\u0303a"), ["Piña shake"], "a separate accent mark")
  assert.deepEqual(notes("7-eleven"), ["7-eleven"])
  assert.deepEqual(notes("eleven"), ["7-eleven"])
  assert.deepEqual(notes("s&r"), ["S&R"])
  assert.deepEqual(notes("13th month"), ["13th month"])
  assert.deepEqual(notes("🍩"), ["ensaymada 🍩"])
  assert.deepEqual(notes("ensaymada🍩"), ["ensaymada 🍩"])
})

test("a whole word comes before the start of one, then the middle of one, and the newest first in each", () => {
  const list = [
    entry("2026-12-20", 10, "steak"),
    entry("2026-12-19", 10, "teapot"),
    entry("2026-12-18", 10, "tea"),
    entry("2026-12-17", 10, "milk tea"),
    entry("2026-12-17", 10, "tea later that day"),
    entry("2026-12-16", 10, "team lunch"),
    entry("2026-12-15", 10, "coffee"),
  ]
  assert.deepEqual(notes("tea", [], list), ["tea", "tea later that day", "milk tea", "teapot", "team lunch", "steak"])
})

test("a misspelt word is replaced only when nothing has it", () => {
  assert.equal(find("jolibee").corrected, "jollibee")
  assert.deepEqual(notes("jolibee"), ["jollibee with Ana", "Jollibee"])
  assert.equal(find("jolibe").corrected, "jollibee", "still being typed")
  assert.equal(find("Jolibee last month?").corrected, "jollibee last month?", "the rest stays as typed")
  assert.equal(find("garb").corrected, "grab", "two letters swapped")
  assert.equal(find("grab").corrected, null)
  assert.equal(find("jolli").corrected, null, "the start of a word isn't a mistake")
  assert.equal(find("trnasport").corrected, "transport")
  // Too short, or with digits, or too far off: nothing is guessed.
  for (const text of ["grb", "14th", "8-eleven", "zzzzzz", "xylophone", "jxlxibxe"]) {
    const r = find(text)
    assert.deepEqual([r.hits.length, r.corrected], [0, null], text)
  }
})

test("a number finds the total, your share, a part, or a note that has it", () => {
  assert.deepEqual(notes("245"), ["unit 245 repair (c++ book)", "Jollibee"])
  assert.deepEqual(notes("₱245"), ["unit 245 repair (c++ book)", "Jollibee"])
  assert.deepEqual(notes("245 pesos"), ["Jollibee"], "pesos can only be an amount")
  assert.deepEqual(notes("245.50"), ["jollibee with Ana"])
  assert.deepEqual(notes("1,200"), ["dinner", "puregold"], "a total, and what a receipt has left for its own category")
  assert.deepEqual(notes("800"), ["dinner"], "your share of 1,200")
  assert.deepEqual(notes("jollibee 245"), ["Jollibee"])
  const part = find("500").hits.find((h) => h.entry === receipt)
  assert.deepEqual([part?.amount, part?.part], [50000, "health"])
  assert.deepEqual([find("2000 puregold").hits[0].amount, find("2000 puregold").hits[0].part], [200000, null])
})

test("amounts can be a range", () => {
  const amounts = (text: string) => readQuery(text, today).tokens.map((t) => (t.kind === "amount" ? [t.min, t.max, t.label] : t))
  const most = Number.MAX_SAFE_INTEGER
  for (const text of [">500", "> 500", "over 500", "above ₱500", "more than 500 pesos", "Over 500"]) assert.deepEqual(amounts(text), [[50001, most, "Over ₱500"]], text)
  for (const text of ["<200", "under 200", "below 200", "less than p200"]) assert.deepEqual(amounts(text), [[1, 19999, "Under ₱200"]], text)
  assert.deepEqual(amounts("above 1k"), [[100001, most, "Over ₱1,000"]])
  assert.deepEqual(amounts(">=500"), [[50000, most, "₱500 or more"]])
  for (const text of ["500+", "500 or more", "500 and up", "500 pataas", "at least 500", "no less than 500 pesos"]) assert.deepEqual(amounts(text), [[50000, most, "₱500 or more"]], text)
  for (const text of ["500 or less", "at most 500", "up to 500", "not more than 500", "500 pababa"]) assert.deepEqual(amounts(text), [[1, 50000, "₱500 or less"]], text)
  for (const text of ["bigger than 500", "higit sa 500", "lampas 500"]) assert.deepEqual(amounts(text), [[50001, most, "Over ₱500"]], text)
  for (const text of ["cheaper than 200", "fewer than 200", "wala pang 200"]) assert.deepEqual(amounts(text), [[1, 19999, "Under ₱200"]], text)
  // Fifteen percent either way: nobody remembers it closer.
  for (const text of ["around 1500", "about ₱1,500", "around 1.5k", "~1500", "~ 1500", "1500ish", "1500-ish", "1500 or so", "mga 1500", "halos 1500 pesos", "nasa 1500"])
    assert.deepEqual(amounts(text), [[127500, 172500, "Around ₱1,500"]], text)
  for (const text of ["500-1000", "500 - 1000", "from 500 to 1000", "500 to 1000", "1,000 to 500", "500–1000"]) assert.deepEqual(amounts(text), [[50000, 100000, "₱500 to ₱1,000"]], text)
  assert.deepEqual(notes("grab over 150"), ["grab home", "grab airport"])
  assert.deepEqual(notes("grab 120-150"), ["Grab to office", "grab home"])
  assert.ok(!notes("under 200").includes("lent carlo"), "a loan has no share of yours to be small")
  assert.deepEqual(notes("grab 99999999999999999999"), [])
})

test("dates are read from the text", () => {
  const cases: Record<string, [string, string]> = {
    today: [today, today],
    yesterday: ["2026-12-24", "2026-12-24"],
    kahapon: ["2026-12-24", "2026-12-24"],
    "this week": ["2026-12-20", "2026-12-26"], // Sunday to Saturday
    "last week": ["2026-12-13", "2026-12-19"],
    "this month": ["2026-12-01", "2026-12-31"],
    "last month": ["2026-11-01", "2026-11-30"],
    "last year": ["2025-01-01", "2025-12-31"],
    october: ["2026-10-01", "2026-10-31"],
    "oct 2026": ["2026-10-01", "2026-10-31"],
    "2025 oct": ["2025-10-01", "2025-10-31"],
    "feb 2024": ["2024-02-01", "2024-02-29"],
    "oct 3": ["2026-10-03", "2026-10-03"],
    "3 Oct": ["2026-10-03", "2026-10-03"],
    "dec 30": ["2025-12-30", "2025-12-30"], // not one that hasn't come yet
    "oct 3, 2025": ["2025-10-03", "2025-10-03"],
    "2026-10-03": ["2026-10-03", "2026-10-03"],
    "2026": ["2026-01-01", "2026-12-31"],
    "last 30 days": ["2026-11-26", "2026-12-25"],
    "past 2 weeks": ["2026-12-12", "2026-12-25"],
    "last 3 months": ["2026-09-26", "2026-12-25"],
    "oct 3 to oct 10": ["2026-10-03", "2026-10-10"],
    "from oct 3 to oct 10": ["2026-10-03", "2026-10-10"],
    "oct 3 - oct 10": ["2026-10-03", "2026-10-10"],
    "oct 3-10": ["2026-10-03", "2026-10-10"],
    "3 to 10 oct": ["2026-10-03", "2026-10-10"],
    "oct 10 to oct 3": ["2026-10-03", "2026-10-10"],
    "dec 20 to jan 5": ["2025-12-20", "2026-01-05"],
    "october to december": ["2026-10-01", "2026-12-31"],
    "oct 3 to today": ["2026-10-03", today],
    "may 5": ["2026-05-05", "2026-05-05"],
    // A search looks back, so on a Friday both weekends are the one there was.
    "last weekend": ["2026-12-19", "2026-12-20"],
    "this weekend": ["2026-12-19", "2026-12-20"],
    "nung weekend": ["2026-12-19", "2026-12-20"],
    "2 weeks ago": ["2026-12-06", "2026-12-12"],
    "two weeks ago": ["2026-12-06", "2026-12-12"],
    "a month ago": ["2026-11-01", "2026-11-30"],
    "3 days ago": ["2026-12-22", "2026-12-22"],
    "three days ago": ["2026-12-22", "2026-12-22"],
    "past week": ["2026-12-19", "2026-12-25"],
    "last two weeks": ["2026-12-12", "2026-12-25"],
    "last few days": ["2026-12-23", "2026-12-25"],
    "the other day": ["2026-12-19", "2026-12-25"],
    "last november": ["2026-11-01", "2026-11-30"],
    "last nov": ["2026-11-01", "2026-11-30"],
    "last december": ["2025-12-01", "2025-12-31"], // this one isn't over
    "this december": ["2026-12-01", "2026-12-31"],
    "november last year": ["2025-11-01", "2025-11-30"],
    "last year november": ["2025-11-01", "2025-11-30"],
    "month of november": ["2026-11-01", "2026-11-30"],
    "for the month": ["2026-12-01", "2026-12-31"],
    "early november": ["2026-11-01", "2026-11-10"],
    "first week of november": ["2026-11-01", "2026-11-07"],
    "last week of november": ["2026-11-24", "2026-11-30"],
    "end of november": ["2026-11-21", "2026-11-30"],
    "on the 20th": ["2026-12-20", "2026-12-20"],
    "nung 31": ["2026-10-31", "2026-10-31"],
    "the day before yesterday": ["2026-12-23", "2026-12-23"],
    "yesterday morning": ["2026-12-24", "2026-12-24"],
    "dec 10 to now": ["2026-12-10", today],
    "since monday": ["2026-12-21", "2999-12-31"],
    nobyembre: ["2026-11-01", "2026-11-30"],
    "3 oktubre": ["2026-10-03", "2026-10-03"],
    "mayo 5": ["2026-05-05", "2026-05-05"],
    kanina: [today, today],
    "ngayong araw": [today, today],
    "kahapon ng gabi": ["2026-12-24", "2026-12-24"],
    "nung linggo": ["2026-12-20", "2026-12-20"], // the last Sunday
    "noong isang linggo": ["2026-12-13", "2026-12-19"],
    "nitong buwan": ["2026-12-01", "2026-12-31"],
    "nung nakaraang buwan": ["2026-11-01", "2026-11-30"],
    "may 2026": ["2026-05-01", "2026-05-31"],
  }
  for (const [text, range] of Object.entries(cases)) {
    assert.deepEqual(dates(text), range, text)
    assert.deepEqual(dates(`grab ${text}`), range, `grab ${text}`)
  }
  // Not days the calendar has, and not years anyone means.
  assert.deepEqual(dates("feb 30"), ["2026-02-01", "2026-02-28"], "February, and a 30 to look for")
  for (const text of ["2000", "1500", "last 0 days", "mayo"]) assert.deepEqual(dates(text), [], text)
  // The weekend that's on is this one, and the last is the one before.
  for (const day of ["2026-12-26", "2026-12-27"]) {
    const weekend = (text: string) => readQuery(text, day).tokens.map((t) => (t.kind === "date" ? t.from : t))
    assert.deepEqual([weekend("this weekend"), weekend("last weekend")], [["2026-12-26"], ["2026-12-19"]], day)
  }
  // On a Sunday the week has just begun.
  assert.deepEqual(readQuery("this week", "2026-12-20").tokens, [{ kind: "date", from: "2026-12-20", to: "2026-12-26", label: "This week" }])
  assert.equal((readQuery("october", "2026-03-01").tokens[0] as { from: string }).from, "2025-10-01")
})

test("dates filter to the day, both ends included", () => {
  assert.deepEqual(notes("grab oct 3 to oct 10"), ["Grab to office", "grab home"])
  assert.deepEqual(notes("grab october"), ["Grab to office", "grab home"])
  assert.deepEqual(notes("oct 11"), ["Jollibee"])
  assert.deepEqual(notes("oct 12"), [])
  assert.deepEqual(notes("2025"), ["taho"])
  assert.deepEqual(notes("grab today"), [])
  assert.deepEqual(notes("grab october november"), ["grab airport", "Grab to office", "grab home"], "two months are both looked in")
  assert.deepEqual(notes("taho 2025 oct 14 2025"), ["taho"], "a day inside a year narrows it")
})

test("may is a month only when it isn't a word of yours", () => {
  const plain = [entry("2026-05-04", 100, "lunch"), entry("2026-06-04", 100, "lunch")]
  const tagalog = [...plain, entry("2026-06-05", 100, "may utang")]
  assert.deepEqual(readQuery("lunch may", today), { tokens: [], words: ["lunch", "may"] })
  assert.equal(find("may", [], plain).hits[0]?.entry.date, "2026-05-04")
  assert.deepEqual(notes("may", [], tagalog), ["may utang"])
  assert.deepEqual(notes("may 2026", [], tagalog), ["lunch"])
  assert.deepEqual(notes("may 4", [], tagalog), ["lunch"])
  // A friend whose name is a month, and a store that looks like a range.
  const jun = [...plain, entry("2026-07-01", 300, "drinks", "leisure", { people: [{ name: "Jun", amount: 10000 }] }), entry("2026-07-02", 9, "7-11"), entry("2026-07-03", 8, "gum")]
  assert.deepEqual(notes("jun", [], jun), ["drinks"])
  assert.deepEqual(notes("7-11", [], jun), ["7-11"])
  assert.deepEqual(notes("7-11", [], [entry("2026-07-03", 8, "gum")]), ["gum"], "₱7 to ₱11")
})

test("a category's name filters by it, and still finds notes that say it", () => {
  assert.deepEqual(notes("transpo"), ["grab home", "grab airport", "Grab to office", "grab home"])
  assert.deepEqual(notes("groc"), ["puregold", "dog food", "S&R"])
  assert.deepEqual(notes("groceries"), ["groceries bag", "puregold", "dog food", "S&R"])
  assert.ok(notes("food").includes("dog food"), "a note with the word, from another category")
  assert.deepEqual(notes("dog food"), ["dog food"])
  assert.ok(!notes("food", [category("food")]).includes("dog food"), "a picked filter is strict")
  assert.deepEqual(notes("savings"), ["laptop", "laptop"])
  assert.deepEqual(notes("income"), ["13th month", "salary"], "money coming back isn't income")
  assert.deepEqual(notes("income", [category("transport")]).length, 6, "two categories are a choice between them")
})

test("refund, shared, split, lent and borrowed", () => {
  assert.deepEqual(notes("refund"), ["refund lazada"])
  assert.deepEqual(notes("shared"), ["dinner"])
  assert.deepEqual(notes("split"), ["dinner", "puregold"])
  assert.deepEqual(notes("", [{ kind: "type", type: "split" }]), ["puregold"])
  assert.deepEqual(notes("lent"), ["lent carlo"])
  assert.deepEqual(notes("borrowed"), ["from Mama"], "not Carlo paying back")
  const back = [...notebook, entry("2026-12-23", 2000, "to Mama", "other", { people: [{ name: "Mama", amount: 200000 }] })]
  assert.deepEqual(notes("lent", [], back), ["lent carlo"], "paying a debt isn't lending")
  assert.deepEqual(notes("split type", [], [entry("2026-12-01", 100, "split type aircon", "bills")]), ["split type aircon"])
})

test("a split receipt is found by its part, and only that part counts", () => {
  const only = (text: string, tokens?: Token[]) => {
    const r = find(text, tokens)
    assert.deepEqual(
      r.hits.map((h) => h.entry),
      [receipt],
      text
    )
    return [r.hits[0].amount, r.hits[0].part, r.spent]
  }
  assert.deepEqual(only("medicine"), [50000, "health", 50000])
  assert.deepEqual(only("health"), [50000, "health", 50000])
  assert.deepEqual(only("puregold medicine"), [50000, "health", 50000])
  assert.deepEqual(only("puregold groceries"), [120000, "groceries", 120000])
  assert.deepEqual(only("puregold"), [200000, null, 200000])
  assert.deepEqual(only("medicine rice"), [200000, null, 200000], "words from two parts are about the receipt")
  assert.deepEqual(only("puregold over 1500"), [200000, null, 200000])
  assert.deepEqual(only("", [category("health")]), [50000, "health", 50000])
  assert.deepEqual(only("", [category("health"), category("food"), category("groceries"), { kind: "date", from: "2026-12-05", to: "2026-12-05", label: "" }]), [200000, null, 200000])
  assert.deepEqual(notes("over 1000", [category("health")]), [], "₱500 of health on a ₱2,000 receipt")
  assert.deepEqual(notes("medicine", [category("food")]), [])
})

test("people are found by name, as a word or as a filter", () => {
  assert.deepEqual(notes("ana"), ["dinner", "jollibee with Ana"])
  assert.deepEqual(notes("", [{ kind: "person", name: "ANA " }]), ["dinner"])
  assert.deepEqual(notes("", [{ kind: "person", name: "Nobody" }]), [])
  const loan = find("carlo").hits
  assert.deepEqual(
    loan.map((h) => [h.entry.note, h.amount]),
    [
      ["carlo paid", 100000],
      ["lent carlo", 500000],
    ]
  )
})

test("the totals count what's yours", () => {
  const lazada = find("lazada")
  assert.deepEqual([lazada.spent, lazada.average], [70000, 100000], "money back lowers the total, not the usual price")
  assert.deepEqual(
    lazada.hits.map((h) => h.amount),
    [100000, -30000]
  )
  assert.equal(find("dinner").spent, 80000)
  const carlo = find("carlo")
  assert.deepEqual([carlo.spent, carlo.income, carlo.saved, carlo.average], [0, 0, 0, 0], "a loan is neither spending nor income")
  assert.equal(find("salary").income, 1850000)
  assert.equal(find("laptop").saved, 250000)
  assert.equal(find("grab").average, Math.round((15000 + 12000 + 32000 + 20000) / 4))
})

test("a question works as it's asked", () => {
  assert.deepEqual(notes("how much on grab last month"), ["grab airport"])
  assert.deepEqual(notes("How much did I spend on grab last month?"), ["grab airport"])
  assert.deepEqual(notes("magkano grab last month"), ["grab airport"])
  assert.deepEqual(notes("gastos sa grab october"), ["Grab to office", "grab home"])
  assert.deepEqual(readQuery("how much on grab last month", today).words, ["grab"])
  // Alone, a small word is what's being looked for.
  assert.deepEqual(readQuery("total", today).words, ["total"])
  assert.deepEqual(notes("on", [], [entry("2026-12-01", 5, "on call"), entry("2026-12-02", 5, "tea")]), ["on call"])
})

const life: Entry[] = [
  entry("2025-12-24", 2100, "noche buena", "groceries"),
  entry("2026-10-10", 185, "grab home", "transport"),
  entry("2026-11-08", 260, "jollibee"),
  entry("2026-11-14", 480, "watsons shampoo", "health"),
  entry("2026-11-20", 1990, "uniqlo jacket", "shopping"),
  entry("2026-11-25", 5000, "lent carlo", "other", { people: [{ name: "Carlo", amount: 500000 }] }),
  entry("2026-11-28", 1382, "puregold", "groceries"),
  entry("2026-12-02", 1000, "laptop", "savings"),
  entry("2026-12-04", 2000, "from mama", "income", { people: [{ name: "Mama", amount: 200000 }] }),
  entry("2026-12-06", 1200, "dinner", "food", { people: [{ name: "Ana Marie", amount: 90000 }] }),
  entry("2026-12-08", 549, "netflix", "bills"),
  entry("2026-12-11", 120, "coffee"),
  entry("2026-12-15", 18500, "salary", "income"),
  entry("2026-12-16", 1000, "carlo paid", "income", { people: [{ name: "Carlo", amount: 100000 }] }),
  entry("2026-12-19", 235, "jollibee"),
  entry("2026-12-20", 420, "take out for the office"),
  entry("2026-12-24", 160, "lunch"),
  entry("2026-12-24", 25, "jeep", "transport"),
]

test("a question is answered the way people ask it", () => {
  const all = notes("over 0.01", [], life)
  const spent = all.filter((n) => !["laptop", "salary", "from mama", "carlo paid", "lent carlo"].includes(n))
  const asked: [asked: string, found: string][] = [
    // When was the last time
    ["last jollibee", "jollibee, jollibee"],
    ["my last grab", "grab home"],
    ["most recent jollibee", "jollibee, jollibee"],
    ["when did i last go to jollibee", "jollibee, jollibee"],
    ["when was the last time i had coffee", "coffee"],
    ["when did i last buy shampoo", "watsons shampoo"],
    ["kailan ako huling nag-jollibee", "jollibee, jollibee"],
    ["kelan ako bumili ng jacket", "uniqlo jacket"],
    // What was it
    ["what did i eat yesterday", "lunch"],
    ["ano kinain ko kahapon", "lunch"],
    ["what did i buy yesterday", "jeep, lunch"],
    ["what did i buy at puregold", "puregold"],
    ["everything i bought last weekend", "take out for the office, jollibee"],
    ["jollibee 2 weeks ago", ""],
    ["coffee two weeks ago", "coffee"],
    ["ano binili ko nung november", "puregold, uniqlo jacket, watsons shampoo, jollibee"],
    ["puregold last november", "puregold"],
    ["the jacket around 2000", "uniqlo jacket"],
    ["yung mga 1500 sa puregold", "puregold"],
    ["what cost 1990", "uniqlo jacket"],
    // How much
    ["how much was the jacket", "uniqlo jacket"],
    ["magkano nagastos ko kahapon", "jeep, lunch"],
    ["how much have i spent this week", "jeep, lunch, take out for the office"],
    ["how much did i earn this month", "salary"],
    ["magkano kinita ko this month", "salary"],
    ["magkano naipon ko", "laptop"],
    ["how much did i spend", spent.join(", ")],
    ["where did my money go in october", "grab home"],
    ["gastos", spent.join(", ")],
    ["biggest expense this month", "netflix, take out for the office, dinner, jollibee, lunch, coffee, jeep"],
    ["pinakamalaking gastos ko nung november", "uniqlo jacket, puregold, watsons shampoo, jollibee"],
    ["top 5 expenses in november", "uniqlo jacket, puregold, watsons shampoo, jollibee"],
    // Did I
    ["did i pay netflix this month", "netflix"],
    ["nabayaran ko na ba netflix", "netflix"],
    // Several things, and two days of the week
    ["grab and jeep", "jeep, grab home"],
    ["grab or jeep this month", "jeep"],
    ["coffee and lunch", "lunch, coffee"],
    ["saturdays and sundays in december", "take out for the office, jollibee, dinner"],
    // Other people
    ["dinner with ana", "dinner"],
    ["who did i lend money to", "lent carlo"],
    ["umutang", "from mama"],
    // A misspelt date
    ["jollibee novemebr", "jollibee"],
    ["coffee last moth", ""],
    // The words of a note are looked for as they are, the small ones too.
    ["take out for the office", "take out for the office"],
    ["take", "take out for the office"],
    ["how much is", ""],
  ]
  for (const [text, found] of asked) assert.deepEqual([notes(text, [], life).join(", "), find(text, [], life).ignored], [found, []], text)
  for (const text of ["what did i eat yesterday", "when did i last go to jollibee", "show all coffee", "last", "what", "than"]) assert.equal(find(text, [], life).corrected, null, text)
  assert.deepEqual([find("jollibee novemebr", [], life).corrected, find("marco", [], life).corrected], ["jollibee november", null], "a month, and somebody's name")
  assert.deepEqual(notes("last kay", [], [...life, entry("2026-12-01", 90, "taho", "food", { people: [{ name: "Kay", amount: 4500 }] })]), ["taho"], "a small word that is a friend")
})

test("who owes is answered with the balance, and what it's made of", () => {
  const owed = (text: string) =>
    find(text, [], life)
      .owed.map((o) => `${o.name} ${o.balance / 100}`)
      .join(", ")
  const [carlo, ana, mama] = ["Carlo 4000", "Ana Marie 900", "Mama -2000"]
  for (const text of [
    "ana owes",
    "ana marie owes me",
    "how much does ana still owe me",
    "ana's debt",
    "utang ni ana",
    "magkano utang sakin ni ana",
    "may utang ba si ana",
    "do i owe ana",
    "anna owes me",
  ])
    assert.equal(owed(text), ana, text)
  for (const text of ["i owe mama", "how much do i owe mama", "utang ko kay mama", "may utang ako kay mama"]) assert.equal(owed(text), mama, text)
  for (const text of ["did carlo pay me back", "has carlo paid", "nagbayad na ba si carlo"]) assert.equal(owed(text), carlo, text)
  for (const text of ["who owes me", "who still owes me money", "sino may utang sakin"]) assert.equal(owed(text), `${carlo}, ${ana}`, text)
  for (const text of ["what do i owe", "utang ko", "my debts"]) assert.equal(owed(text), mama, text)
  for (const text of ["utang", "owe", "debt"]) assert.equal(owed(text), `${carlo}, ${mama}, ${ana}`, text)
  for (const text of ["ana", "dinner with ana", "did i pay netflix", "lent carlo"]) assert.equal(owed(text), "", text)
  assert.deepEqual(
    [notes("carlo owes", [], life), notes("who owes me", [], life)],
    [
      ["carlo paid", "lent carlo"],
      ["carlo paid", "dinner", "lent carlo"],
    ]
  )
  // Paid back in full is an answer too.
  const settled = [...life, entry("2026-12-22", 2000, "paid back mama", "other", { people: [{ name: "Mama", amount: 200000 }] })]
  assert.deepEqual([find("do i owe mama", [], settled).owed, find("what do i owe", [], settled).owed], [[{ key: "mama", name: "Mama", balance: 0 }], []])
})

test("a question works in Tagalog, and a thing is found by its other names", () => {
  const list = [
    entry("2026-11-11", 1849, "shopee shoes", "shopping"),
    entry("2026-11-03", 130, "iced coffee"),
    entry("2026-12-02", 120, "kape"),
    entry("2025-11-03", 90, "coffee"),
    entry("2026-12-01", 6500, "rent", "bills"),
    entry("2026-12-05", 245, "mcdo"),
    entry("2026-12-06", 300, "online order pizza"),
  ]
  const found: Record<string, string[]> = {
    "shopee order last month": ["shopee shoes"],
    "that shopee order last month": ["shopee shoes"],
    "order sa shopee": ["shopee shoes"],
    "yung shopee nung november": ["shopee shoes"],
    "shopee nakaraang buwan": ["shopee shoes"],
    "magkano kape this year": ["kape", "iced coffee"],
    "coffee ngayong taon": ["kape", "iced coffee"],
    "kape noong isang buwan": ["iced coffee"],
    "ngayong buwan mcdonalds": ["mcdo"],
    upa: ["rent"],
    order: ["online order pizza"],
    "order december": ["online order pizza"],
  }
  for (const [text, want] of Object.entries(found)) assert.deepEqual([notes(text, [], list), find(text, [], list).ignored], [want, []], text)
  assert.deepEqual(dates("nakaraang linggo"), dates("last week"))
  assert.deepEqual(readQuery("ngayong taon", today).tokens, readQuery("this year", today).tokens)
})

test("another name for a thing doesn't find what only has it in its name", () => {
  const list: [string, CategoryId][] = [
    ["meralco", "bills"],
    ["electric fan", "shopping"],
    ["gasolina", "transport"],
    ["gas stove", "shopping"],
    ["tubig", "bills"],
    ["water bottle", "shopping"],
    ["bottled water", "food"],
    ["gatas", "groceries"],
    ["milk tea and milk", "food"],
    ["milk teas", "food"],
    ["water refill", "groceries"],
    ["water bill", "bills"],
    ["coffee beans", "groceries"],
  ]
  const entries = list.map(([note, category]) => entry("2026-12-10", 100, note, category))
  for (const [text, want] of Object.entries({
    kuryente: ["meralco"],
    electricity: ["meralco"],
    meralco: ["meralco"],
    gasolina: ["gasolina"],
    tubig: ["tubig", "bottled water", "water refill", "water bill"], // the last word names the thing, and a refill is water
    kape: ["coffee beans"],
    gatas: ["gatas", "milk tea and milk"],
    electric: ["meralco", "electric fan"], // typed as it's written, it's found
  }))
    assert.deepEqual(notes(text, [], entries).sort(), want.sort(), text)
})

test("a word nobody wrote is left out when the rest says enough, and named", () => {
  const ignored = (text: string, tokens: Token[] = []) => [notes(text, tokens).length, find(text, tokens).ignored]
  assert.deepEqual(ignored("grab xylophone october"), [2, ["xylophone"]])
  assert.deepEqual(ignored("Xylophone! grab zzzzzz"), [4, ["Xylophone!", "zzzzzz"]])
  assert.deepEqual(ignored("xylophone", [category("transport")]), [4, ["xylophone"]])
  assert.deepEqual(ignored("xylophone"), [0, []], "nothing else to go on")
  assert.deepEqual(ignored("xylophone zzzzzz"), [0, []])
  assert.deepEqual(ignored("grab 14th"), [0, []], "a number is too exact to leave out")
  assert.deepEqual(ignored("grab jollibee"), [0, []], "both are there, only never together")
})

test("half a phrase at the end waits for the rest of it", () => {
  for (const text of ["grab last", "grab last m", "grab this mon", "grab over", "grab last 3"]) assert.deepEqual([notes(text).length, find(text).corrected], [4, null], text)
  assert.deepEqual(notes("last", [], [entry("2026-12-01", 5, "last minute gift"), entry("2026-12-02", 5, "tea")]), ["last minute gift"])
  // Alone there's nothing to wait beside, and it isn't a misspelt lasagna.
  for (const text of ["last m", "last"]) assert.deepEqual([find(text, [], [entry("2026-12-01", 5, "lasagna")]).hits, find(text, [], [entry("2026-12-01", 5, "lasagna")]).corrected], [[], null], text)
})

test("filters and text work together", () => {
  const november: Token = { kind: "date", from: "2026-11-01", to: "2026-11-30", label: "November 2026" }
  assert.deepEqual(notes("", [category("food"), november]), ["7-eleven", "ensaymada 🍩", "Piña shake", "jollibee with Ana"])
  assert.deepEqual(notes("under 100", [category("food"), november]), ["7-eleven", "ensaymada 🍩"])
  assert.deepEqual(notes("7", [category("food"), november]), ["7-eleven"])
  assert.deepEqual(notes("yesterday", [{ kind: "date", from: "2026-12-01", to: "2026-12-31", label: "" }]), ["grab home"], "a day inside the month picked")
})

test("a period can be open at one end", () => {
  const days = (text: string) => find(text).hits.map((h) => h.entry.date)
  for (const text of ["before november", "bago november", "until oct 11", "hanggang oct 11"]) assert.deepEqual(days(text), ["2026-10-11", "2026-10-10", "2026-10-03", "2025-10-14"], text)
  for (const text of ["since dec 21", "after dec 20", "dec 21 onwards", "from dec 21 onwards", "mula dec 21"]) assert.deepEqual(days(text), ["2026-12-25", "2026-12-24", "2026-12-21"], text)
  assert.deepEqual(notes("grab since nov before december"), ["grab airport"], "both ends, said apart")
  assert.deepEqual(labels("since dec 21")[0], "Since 21 Dec")
})

test("a day of the week is a filter, and still finds notes that have the word", () => {
  assert.deepEqual(notes("saturday grab"), ["Grab to office", "grab home"])
  assert.deepEqual(notes("grab tuwing sabado"), notes("saturday grab"))
  const days = (text: string) => readQuery(text, today).tokens.map((t) => (t.kind === "weekday" ? `${t.label} ${t.days.join()}` : t.kind))
  const spellings = { fridays: "Fridays 5", byernes: "Byernes 5", hwebes: "Hwebes 4", huwebes: "Huwebes 4", miyerkoles: "Miyerkoles 3", weekends: "Weekends 0,6" }
  for (const [text, want] of Object.entries(spellings)) assert.deepEqual(days(text), [want], text)
  for (const text of ["sat", "mon", "sun", "thu"]) assert.deepEqual(days(text), [], `${text}: the start of satay, money, sunscreen or thunder`)
  assert.equal(notes("weekend jollibee").length, 1, "the 11th of October was a Sunday")
  assert.deepEqual(dates("last saturday"), ["2026-12-19", "2026-12-19"], "that one is a day")
  const friday = [entry("2026-12-02", 900, "black friday shoes", "shopping"), entry("2026-12-04", 90, "coffee"), entry("2026-12-05", 80, "taho")]
  assert.deepEqual(notes("friday", [], friday), ["coffee", "black friday shoes"])
})

test("the biggest and the cheapest come first when that's asked", () => {
  const amounts = (text: string, entries?: readonly Entry[]) => find(text, [], entries).hits.map((h) => h.amount / 100)
  assert.deepEqual(amounts("biggest grab"), [320, 200, 150, 120])
  assert.deepEqual(amounts("cheapest grab"), [120, 150, 200, 320])
  assert.deepEqual([find("most expensive november").hits[0].entry.note, find("biggest").order, find("grab").order], ["S&R", "big", null])
  assert.ok(!notes("biggest").includes("salary"), "pay and savings are only in it when they're asked for")
  assert.deepEqual(amounts("highest income").slice(0, 2), [18500, 9250])
  assert.deepEqual(find("biggest", [], [entry("2026-12-01", 90, "biggest burger"), entry("2026-12-02", 900, "shoes")]).hits.length, 1, "until something is called that")
})

test("a search comes to something in each month, whatever month it's narrowed to", () => {
  const sums = (text: string, tokens: Token[] = []) => {
    const { of, months } = byMonth(find(text, tokens).hits)
    return [of, ...months.map((m) => `${m.month} ${m.amount / 100}`)]
  }
  assert.deepEqual(sums("grab"), ["spent", "2026-10 270", "2026-11 320", "2026-12 200"])
  assert.deepEqual(sums("", [category("groceries")]), ["spent", "2026-11 1900", "2026-12 1200"], "only the groceries part of the receipt")
  assert.deepEqual(sums("laptop"), ["saved", "2026-12 2500"])
  assert.deepEqual(sums("salary"), ["income", "2026-12 18500"])
  assert.deepEqual(sums("lazada"), ["spent", "2026-12 700"], "less what came back")
  assert.equal(byMonth(find("carlo").hits).months.length, 0, "money that only passed through is nobody's month")
  // A month with nothing in it is still a month.
  assert.deepEqual(byMonth(search([entry("2026-09-01", 90, "taho"), entry("2026-12-01", 80, "taho")], "taho", [], today).hits).months.map((m) => m.amount), [9000, 0, 0, 8000]) // prettier-ignore
  const apart = (text: string) => {
    const { dates, rest } = datesIn(text, today)
    return [rest, ...dates.map((d) => monthIn(d) ?? `${d.from} ${d.to}`)]
  }
  assert.deepEqual(apart("food december 2026"), ["food", "2026-12"])
  assert.deepEqual(apart("grab last month over 200"), ["grab over 200", "2026-11"])
  assert.deepEqual(apart("last week food"), ["food", "2026-12-13 2026-12-19"])
  assert.deepEqual(apart("may load"), ["may load"], "a word before it's a month")
  assert.equal(monthIn(monthToken("2024-02")), "2024-02")
})

test("what savings paid for is found by saying so, and by the goal's name", () => {
  const goals = [{ id: "g", name: "Baguio trip", amount: 800000, at: 1 }]
  const entries = [
    entry("2026-12-01", 1000, "", "savings", { goal: "g" }),
    entry("2026-12-05", 700, "bus", "transport", { goal: "g" }),
    entry("2026-12-06", 900, "bus to Clark", "transport"),
    entry("2026-12-07", 300, "", "savings", { income: true }),
  ]
  const found = (text: string) => search(entries, text, [], today, undefined, goals).hits.map((h) => h.entry.date.slice(-2))
  assert.deepEqual([found("from savings"), found("kuha sa ipon"), found("baguio"), found("bus baguio trip")], [["07", "05"], ["07", "05"], ["05", "01"], ["05"]])
  assert.deepEqual(found("how much did i save"), ["07", "01"])
})

test("what savings paid of a search is said, down to one part of a receipt", () => {
  const entries = [
    entry("2026-12-05", 700, "bus", "transport", { goal: "g" }),
    entry("2026-12-06", 1000, "bus, half of it covered", "transport", { goal: "g", covered: 50000 }),
    entry("2026-12-07", 900, "bus split with ana", "transport", { goal: "", people: [{ name: "Ana", amount: 40000 }] }),
    // Savings cover the biggest part first: all of the 800 of groceries, and 100 of the 200 of medicine.
    entry("2026-12-08", 1000, "puregold", "groceries", { goal: "", covered: 90000, parts: [{ category: "health", amount: 20000, note: "medicine" }] }),
    entry("2026-12-09", 300, "", "savings", { income: true }),
  ]
  const paid = (text: string) => [find(text, [], entries).spent / 100, find(text, [], entries).paid / 100]
  assert.deepEqual([paid("bus"), paid("puregold"), paid("groceries"), paid("medicine"), paid("savings")], [[2200, 1700], [1000, 900], [800, 800], [200, 100], [0, 0]]) // prettier-ignore
})

test("between two amounts or days", () => {
  assert.deepEqual(notes("between 100 and 160"), notes("100 to 160"))
  assert.deepEqual(dates("between dec 3 and dec 10"), ["2026-12-03", "2026-12-10"])
})

test("nothing typed finds nothing, and no text breaks it", () => {
  const none = { hits: [], paid: 0, spent: 0, income: 0, saved: 0, average: 0, corrected: null, ignored: [], order: null, owed: [] }
  for (const text of ["", "   ", "\n\t", "?!", "-", "...", "()", "*"]) assert.deepEqual(find(text), none, JSON.stringify(text))
  assert.deepEqual(find("grab", [], []), none)
  assert.deepEqual(find("", [category("food")], []), none)
  assert.deepEqual(suggest([], "", today), [])
  assert.deepEqual(suggest([], "grab", today), [])
  const odd = [
    "(c++",
    "[a-z]+",
    ".*",
    "\\d",
    "$&",
    "^grab$",
    "a|b",
    "?=",
    "x".repeat(200),
    "grab ".repeat(40),
    "1".repeat(200),
    "a b ".repeat(50),
    "__proto__",
    "constructor",
    "\u202e",
    "👨‍👩‍👧",
    "<",
    ">",
    "over",
    "- - -",
    "to",
    "from to",
  ]
  for (const text of odd) {
    assert.doesNotThrow(() => find(text), text)
    assert.doesNotThrow(() => suggest(notebook, text, today), text)
  }
  assert.deepEqual(notes("(c++ book)"), ["unit 245 repair (c++ book)"])
  assert.equal(notes("^grab$").length, 4)
  assert.equal(notes("grab ".repeat(40)).length, 4)
})

test("the totals agree with the Book, whatever is in the notebook", () => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const entries: Entry[] = []
  for (let i = 0; i < 1500; i++) {
    const date = shiftDay("2026-01-01", next(359))
    const kind = next(10)
    const amount = 300 + next(5000)
    const main = EXPENSES[next(8)]
    if (kind === 0) entries.push(entry(date, amount, "pay", "income", next(2) ? { people: [{ name: "Ben", amount: 1 + next(amount * 100) }] } : {}))
    else if (kind === 1) entries.push(entry(date, amount, "", "savings", { income: !next(3) }))
    else if (kind === 2) entries.push(entry(date, amount, "refund", main, { income: true }))
    else if (kind === 3) entries.push(entry(date, amount, "meal", main, { people: [{ name: "Ana", amount: 1 + next(amount * 100) }] }))
    else if (kind === 4)
      entries.push(
        entry(date, amount, "mixed", main, {
          parts: [
            { category: EXPENSES[next(8)], amount: 100 },
            { category: EXPENSES[next(8)], amount: 200, note: "extra" },
          ],
          people: [{ name: "Ben", amount: 5000 }],
        })
      )
    else entries.push(entry(date, amount, "thing", main))
  }
  const book = bookOf(entries)
  assert.equal(book.months.size, 12)
  for (const [key, month] of book.months) {
    const during: Token = { kind: "date", from: `${key}-01`, to: dayInMonth(key, 31), label: key }
    const all = find("", [during], entries)
    assert.deepEqual([all.spent, all.income, all.saved], [month.spent, month.income, month.saved], key)
    for (const c of EXPENSES) assert.equal(find("", [during, category(c)], entries).spent, spentOn(month, c), `${key} ${c}`)
    // Each entry comes up once, however many of its parts match.
    assert.equal(new Set(all.hits.map((h) => h.entry.id)).size, all.hits.length)
  }
})

test("with nothing typed, what you log most is offered, then the categories you use most", () => {
  const list = [
    ...Array.from({ length: 5 }, (_, i) => entry(shiftDay(today, -i * 7), 150, i % 2 ? "grab home" : "Grab", "transport")),
    ...Array.from({ length: 3 }, (_, i) => entry(shiftDay(today, -i), 90, "Lugaw")),
    entry(shiftDay(today, -1), 90, "one time thing"),
    ...Array.from({ length: 9 }, (_, i) => entry(shiftDay(today, -200 - i), 60, "old habit", "leisure")),
    entry("2026-12-15", 100, "salary", "income"),
  ]
  assert.deepEqual(suggest(list, "  ", today), [
    { id: "item:grab", label: "Grab", detail: "5 times", text: "grab" },
    { id: "item:lugaw", label: "Lugaw", detail: "3 times", text: "lugaw" },
    { id: "category:leisure", label: "Leisure", detail: "9 times", token: category("leisure") },
    { id: "category:transport", label: "Transport", detail: "5 times", token: category("transport") },
    { id: "category:food", label: "Food", detail: "4 times", token: category("food") },
    { id: "category:income", label: "Income", detail: "1 time", token: category("income") },
  ])
})

test("a category called like something you log a lot is offered once", () => {
  const categories = categoriesOf([{ id: "own:coffee", name: "Coffee", like: "food", art: "coffee", at: 1 }])
  const coffees = ["2026-12-01", "2026-12-02", "2026-12-03"].map((d) => entry(d, 120, "coffee", "food", { own: "own:coffee" }))
  assert.deepEqual(suggest([...coffees, entry("2026-12-04", 13, "jeep", "transport")], "", today, categories).map((s) => s.label), ["Coffee", "Transport"]) // prettier-ignore
})

test("what's typed is offered as a filter", () => {
  assert.deepEqual(labels("245"), ["Exactly ₱245", "Over ₱245", "Under ₱245"])
  assert.equal(labels("oct")[0], "October 2026")
  assert.equal(labels("foo")[0], "Food")
  assert.equal(labels("an")[0], "Ana")
  assert.ok(labels("jol").includes("Jollibee"))
  assert.deepEqual(labels("last m"), ["Last month"])
  assert.deepEqual(labels("last mon"), ["21 Dec", "Last month"], "Monday, or the month")
  for (const text of ["over 500", ">500", "> 500", "grab > 200"]) assert.match(labels(text).join(), /^Over ₱[25]00$/, text)
  assert.ok(labels("ref").includes("Money back"))
  // The latest October with entries in it, when this year's has none.
  const old = [entry("2024-10-05", 10, "tea"), entry("2025-10-05", 10, "tea"), entry("2026-11-05", 10, "tea")]
  assert.deepEqual(labels("oct", old), ["October 2025"])
})

test("only the end of the text is turned into a filter, and the rest stays", () => {
  const [october] = suggest(notebook, "grab oct", today)
  assert.deepEqual(october, { id: "date:2026-10-01:2026-10-31", label: "October 2026", token: { kind: "date", from: "2026-10-01", to: "2026-10-31", label: "October 2026" }, text: "grab" })
  assert.equal(find(october.text ?? "", [october.token!]).hits.length, 2)
  assert.deepEqual(labels("grab dec"), ["December 2026"])
  assert.deepEqual(labels("jollibee dec"), [], "no Jollibee in December")
})

test("a suggestion always finds something", () => {
  const texts = [
    "",
    "a",
    "g",
    "s",
    "7",
    "1",
    "5",
    "20",
    "2026",
    "ma",
    "ma ",
    "may",
    "last",
    "last w",
    "this",
    "over 5",
    "grab 1",
    "grab h",
    "health",
    "carlo",
    "c",
    "13",
    "13th m",
    "spl",
    "lent",
    "zz",
    "🍩",
    "how much on g",
    "oct 3 to oct 10",
    "500-1000",
  ]
  for (const text of texts) {
    const list = suggest(notebook, text, today)
    assert.ok(list.length <= (text ? 6 : 10), text)
    assert.equal(new Set(list.map((s) => s.id)).size, list.length, text)
    for (const s of list) assert.ok(find(s.text ?? "", s.token ? [s.token] : []).hits.length, `${text}: ${s.label}`)
  }
})

test("every category's name leads to it", () => {
  for (const id of Object.keys(CATEGORIES) as CategoryId[]) {
    for (let n = 4; n <= id.length; n++) assert.deepEqual(readQuery(id.slice(0, n), today).tokens, [category(id)], id.slice(0, n))
  }
})
