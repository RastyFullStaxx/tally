// What ordinary lines mean, in English, Tagalog and the mix people type. Each table is one kind of line with the ones that
// look like it and aren't, because the costliest mistake is money going the wrong way.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { predictCategory, trainCategoryModel } from "../src/lib/classifier.ts"
import { previewOf } from "../src/lib/describe.ts"
import { CATEGORIES, mine, othersShare, type Entry } from "../src/lib/model.ts"
import { MAX_AMOUNT, maybeIncome, parseAmount, readLine, readLines, readMany, type Context, type Draft, type Reading } from "../src/lib/parse.ts"
import { KNOWN } from "../src/lib/words.ts"

const model = trainCategoryModel([])
const today = "2026-12-10" // a Thursday
const guess = (note: string, amount: number) => predictCategory(model, note, amount).category
type People = { name: string; balance: number }[]
const context = (people: People = [], on = today): Context => ({ today: on, people, guess })

/** A draft in a few words: which way the money went, how much, and where it's filed. */
function draft(d: Draft): string {
  const pesos = d.amount / 100
  const names = (d.people ?? []).map((p) => `${p.name || "others"} ${p.amount / 100}`).join(", ")
  if (d.category === "savings") return `${d.income ? "from savings" : "to savings"} ${pesos}${d.note ? ` (${d.note})` : ""}`
  if (names && mine(d) === 0) return `${d.income ? "from" : "to"} ${names}`
  const what = d.category === "income" ? `in ${pesos}` : `${d.income ? "refund" : CATEGORIES[d.category]} ${pesos}`
  return `${what} (${d.note})${names ? `, ${names}` : ""}`
}
const says = (r: Reading): string =>
  r.kind === "hint"
    ? `? ${r.text}`
    : r.kind === "balance"
      ? `${r.of} is ${r.amount / 100}`
      : `${r.kind === "later" ? "later " : ""}${draft(r.draft)}${r.date ? ` ${r.date}` : ""}${r.kind === "entry" && r.maybeIn ? " or in" : ""}`
/** The line as the app reads it: as several entries when it is several. */
const read = (text: string, people?: People, on?: string) => (readMany(text, context(people, on)) ?? [readLine(text, context(people, on))]).map(says).join(" + ")

const table = (name: string, lines: Record<string, string>, people?: People, on?: string) =>
  test(name, () => {
    for (const [line, want] of Object.entries(lines)) {
      const got = read(line, people, on)
      if (want.endsWith("...")) assert.ok(got.startsWith(want.slice(0, -3)), `${line}: ${got}`)
      else assert.equal(got, want, line)
    }
  })

table("pay and earnings come in, under any of their names", {
  "suweldo 18500": "in 18500 (suweldo)",
  "sweldo ko 18500": "in 18500 (sweldo ko)",
  "nakuha kong sahod 18500": "in 18500 (nakuha kong sahod)",
  "sahod kay boss 9250": "in 9250 (sahod kay boss)",
  "sumahod 9250": "in 9250 (sumahod)",
  "kinsenas 9250": "in 9250 (kinsenas)",
  "katapusan 9250": "in 9250 (katapusan)",
  "payday 18500": "in 18500 (payday)",
  "paycheck 18500": "in 18500 (paycheck)",
  "wage 5000": "in 5000 (wage)",
  "sss pension 5000": "in 5000 (sss pension)",
  "holiday pay 1200": "in 1200 (holiday pay)",
  "raket 3000": "in 3000 (raket)",
  "raket sa kasal 3000": "in 3000 (raket sa kasal)",
  "sideline 3000": "in 3000 (sideline)",
  "sideline sa grab 1500": "in 1500 (sideline sa grab)",
  "commission shopee 500": "in 500 (commission shopee)",
  "allowance from mama 3000": "in 3000 (allowance from mama)",
  "ayuda 5000": "in 5000 (ayuda)",
  "client payment 8000": "in 8000 (client payment)",
  "client paid 8000": "in 8000 (client paid)",
  "bayad ng client 8000": "in 8000 (bayad ng client)",
  "benta 1500": "in 1500 (benta)",
  "benta ng ulam 1500": "in 1500 (benta ng ulam)",
  "nabenta ko phone 5000": "in 5000 (nabenta ko phone)",
  "sold old phone 5000": "in 5000 (sold old phone)",
  "phone sold 5000": "in 5000 (phone sold)",
  "kita sa tindahan 1500": "in 1500 (kita sa tindahan)",
  "kumita ako 500": "in 500 (kumita ako)",
  "nanalo sa bingo 500": "in 500 (nanalo sa bingo)",
  "won 500 lotto": "in 500 (won lotto)",
  "from salary 18500": "in 18500 (from salary)",
})

table("the same words around something bought are still spending", {
  "payday lunch 500": "Food 500 (payday lunch)",
  "katapusan grocery 3000": "Groceries 3000 (katapusan grocery)",
  "raket lunch 150": "Food 150 (raket lunch)",
  "income tax 3000": "Bills 3000 (income tax)",
  "allowance load 200": "Bills 200 (allowance load)",
  "allowance para sa anak 500": "Other 500 (allowance para sa anak)",
  "ayuda kay mama 500": "Other 500 (ayuda kay mama)",
  "sahod kay ate linda 4000": "Other 4000 (sahod kay ate linda)",
  "sahod sa mga tauhan 5000": "Other 5000 (sahod sa mga tauhan)",
  "rent 6500 from salary": "Bills 6500 (rent from salary)",
  "paid 500 from salary": "Other 500 (paid from salary)",
  "paid client 8000": "Other 8000 (paid client)",
  "pension house baguio 1500": "Other 1500 (pension house baguio)",
  "sold out concert ticket 3000": "Leisure 3000 (sold out concert ticket)",
  "ana sold me shoes 800": "Shopping 800 (ana sold me shoes)",
  "binenta sakin ni ana phone 5000": "Shopping 5000 (binenta sakin ni ana phone)",
  "kita kami ni ana lunch 300": "Food 300 (kita kami ni ana lunch)",
  "won ton noodles 150": "Groceries 150 (won ton noodles)",
})

const settled: People = [{ name: "Ana", balance: 0 }]
const owing: People = [{ name: "Ana", balance: 50000 }]
const owed: People = [{ name: "Ben", balance: -50000 }]

table("money from someone is never spending, met or not", {
  "ana paid me 500": "in 500 (ana paid me)",
  "nabayaran na ako ni ben 500": "in 500 (nabayaran na ako ni ben)",
  "binayaran ako ni ben 300": "in 300 (binayaran ako ni ben)",
  "binayaran kami ni ana 500": "in 500 (binayaran kami ni ana)",
  "bayad ni ana 500": "in 500 (bayad ni ana)",
  "bayad sa akin ni ana 500": "in 500 (bayad sa akin ni ana)",
  "nagbayad si ana 500": "in 500 (nagbayad si ana)",
  "nag bayad na si ana 500": "in 500 (nag bayad na si ana)",
  "sinoli ni ana 500": "in 500 (sinoli ni ana)",
  "binalik ni ana 500": "in 500 (binalik ni ana)",
  "500 from ana": "in 500 (from ana)",
  "500 galing kay ana": "in 500 (galing kay ana)",
  "gift from mama 1000": "in 1000 (gift from mama)",
  "baon galing kay mama 500": "in 500 (baon galing kay mama)",
  "padala galing kay ate 5000": "in 5000 (padala galing kay ate)",
  "padala ni papa 10000": "in 10000 (padala ni papa)",
  "pinadalhan ako ni ate 5000": "in 5000 (pinadalhan ako ni ate)",
  "remittance from papa 10000": "in 10000 (remittance from papa)",
  "bigay ni mama 1000": "in 1000 (bigay ni mama)",
  "bigay ng tita 1000": "in 1000 (bigay ng tita)",
  "binigyan ako ni mama 1000": "in 1000 (binigyan ako ni mama)",
  "napamaskuhan 500": "in 500 (napamaskuhan)",
  "nanghingi ako kay mama 500": "in 500 (nanghingi ako kay mama)",
  "mama sent 500": "in 500 (mama sent)",
})

table("the same verbs the other way round are money out", {
  "binayaran ko si ben 500": "Other 500 (binayaran ko si ben)",
  "binayaran si ben 500": "Other 500 (binayaran si ben)",
  "nagbayad ako kay ben 500": "Other 500 (nagbayad ako kay ben)",
  "nagbayad kami ni ana sa resort 500": "Leisure 500 (nagbayad kami ni ana sa resort)",
  "bayad kuryente ni mama 2000": "Bills 2000 (bayad kuryente ni mama)",
  "bayad load ni ana 100": "Bills 100 (bayad load ni ana)",
  "bigay kay mama 1000": "Other 1000 (bigay kay mama)",
  "bigay ko kay mama 1000": "Other 1000 (bigay ko kay mama)",
  "bigay sa simbahan 100": "Other 100 (bigay sa simbahan)",
  "binigyan ko si carlo 500": "Other 500 (binigyan ko si carlo)",
  "padala kay mama 3000": "Other 3000 (padala kay mama)",
  "sent ana 500": "Other 500 (sent ana)",
  "regalo kay ninong 1000": "Shopping 1000 (regalo kay ninong)",
  "shoes from ana 800": "Shopping 800 (shoes from ana)",
  "cake from tita baby 500": "Food 500 (cake from tita baby)",
  "from sm 500": "Shopping 500 (from sm)",
  "rent paid 6500": "Bills 6500 (rent paid)",
  "meralco paid 2300": "Bills 2300 (meralco paid)",
  "return ticket 500": "Leisure 500 (return ticket)",
  "laptop back cover payment 500": "Shopping 500 (laptop back cover payment)",
})

table("words that could go either way ask", {
  "ana paid 500": "Other 500 (ana paid) or in",
  "ana sent 500": "Other 500 (ana sent) or in",
  "kuya bayad 500": "Other 500 (kuya bayad) or in",
  "bayad ni mama sa meralco 2000": "Bills 2000 (bayad ni mama sa meralco) or in",
  "dinner 500 paid by ana": "Food 500 (dinner paid by ana) or in",
  "regalo ni ninong 1000": "Shopping 1000 (regalo ni ninong) or in",
  "remittance 10000": "Other 10000 (remittance) or in",
  "pamasko 500": "Other 500 (pamasko) or in",
})

table(
  "someone you've met: a second payment is income, once nothing is owed",
  { "ana paid 500": "in 500 (ana paid)", "ana sent 500": "in 500 (ana sent)", "ana payment 500": "Other 500 (ana payment) or in" },
  settled
)

table(
  "what comes back settles what's owed, however it's said",
  {
    "nabayaran na ako ni ana 500": "from Ana 500",
    "ana sent 500": "from Ana 500",
    "sinoli ni ana 500": "from Ana 500",
    "500 from ana": "from Ana 500",
    "payment from ana 500": "from Ana 500",
    "sinoli ni ana 500 para sa bag": "from Ana 500",
    "500 galing kay ana": "from Ana 500",
    "ana paid me 700": "in 700 (ana paid me), Ana 500",
  },
  owing
)

table(
  "what you give back lowers what you owe",
  { "binalik ko kay ben 500": "to Ben 500", "sinauli ko kay ben 500": "to Ben 500", "returned 500 to ben": "to Ben 500", "binayaran si ben 500": "to Ben 500", "sent ben 500": "to Ben 500" },
  owed
)

table("who lent whom is in the small words", {
  "pahiram kay ana 500": "to Ana 500",
  "pahiram ni ana 500": "from Ana 500",
  "pahiram muna ni ana 500": "from Ana 500",
  "nagpahiram si ana 500": "from Ana 500",
  "nagpautang si ben 1000": "from Ben 1000",
  "pinahiram si ana 500": "to Ana 500",
  "pinahiram na ako ni ana 500": "from Ana 500",
  "hiniram ni ana 500": "to Ana 500",
  "hiniram ko kay ana 500": "from Ana 500",
  "borrowed by ana 500": "to Ana 500",
  "abono kay carlo 700": "to Carlo 700",
  "abono ko kay tita baby 700": "to Tita Baby 700",
  "inabonohan ko si carlo 700": "to Carlo 700",
  "inabonohan ako ni ana 700": "from Ana 700",
  "nag abono si ana 700": "from Ana 700",
  "abono ni ana 700": "from Ana 700",
  "pasabuy ni ana 700": "to Ana 700",
  "nagpasabuy si ana 700": "to Ana 700",
  "pasabuy para kay ana 700": "to Ana 700",
  "pasabuy kay ana 700": "Other 700 (pasabuy kay ana)",
  "abono sa palay 700": "Other 700 (abono sa palay)",
  "dinner 1200 abono ko": "Food 1200 (dinner abono ko)",
  "nangutang ako 1000": "? From whom?...",
  "utang 500": "? Whose?...",
  "lent 500": "? To whom?...",
  "ana lent 500": "? Lent to you? Like ana lent me 500",
  "utang sa tindahan 300": "Groceries 300 (utang sa tindahan)",
})

table("your own money in another pocket isn't logged", {
  "atm withdraw 2000": "? Same money...",
  "withdraw sa atm 2000": "? Same money...",
  "withdraw cash 2000": "? Same money...",
  "atm 2000": "? Same money...",
  "gcash cash in 1000": "? Still your money...",
  "cash-in gcash 1000": "? Still your money...",
  "cash in gcash 7-eleven 1000": "? Still your money...",
  "cash out gcash 1000": "? Still your money...",
  "transfer to bpi 5000": "? Still your money...",
  "transfer sa gcash 500": "? Still your money...",
  "bpi to gcash 1000": "? Still your money...",
  "deposit bdo 5000": "? Still your money...",
  "transfer to ana gcash 500": "Other 500 (transfer to ana gcash)",
  "gcash transfer to mama 500": "Other 500 (gcash transfer to mama)",
  "bank transfer rent 6500": "Bills 6500 (bank transfer rent)",
  "gcash load 100": "Bills 100 (gcash load)",
  "cash in gcash fee 15": "Other 15 (cash in gcash fee)",
  "atm withdrawal fee 18": "Other 18 (atm withdrawal fee)",
  "deposit sa apartment 5000": "Bills 5000 (deposit sa apartment)",
})

table("money taken out of savings is said with these words, and only these", {
  "withdraw 500": "from savings 500",
  "nag withdraw 2000": "from savings 2000",
  "withdraw 500 bpi savings": "from savings 500 (bpi)",
  "from savings 500": "from savings 500",
  "kuha sa ipon 500": "from savings 500",
  "kinuha ko sa ipon 500": "from savings 500",
  "bawas ipon 500": "from savings 500",
  "galing sa ipon 500": "from savings 500",
  "took 500 from savings for laptop": "from savings 500 (laptop)",
  "used my savings 500": "from savings 500",
  "borrowed 500 from savings": "from savings 500 (borrowed)",
  "save 500 from salary": "to savings 500 (salary)",
  "ipon 1000 galing sa sahod": "to savings 1000 (sahod)",
  "transfer to savings 500": "to savings 500",
  "nag-ipon 500": "to savings 500",
})

table("a paluwagan is put aside until your turn comes", {
  "paluwagan 1000": "to savings 1000 (paluwagan)",
  "hulog paluwagan 1000": "to savings 1000 (paluwagan)",
  "office paluwagan 1000": "to savings 1000 (office paluwagan)",
  "sahod sa paluwagan 10000": "from savings 10000 (paluwagan)",
  "paluwagan payout 10000": "from savings 10000 (paluwagan)",
  "nakuha ko sa paluwagan 10000": "from savings 10000 (paluwagan)",
})

table("some lines have nothing to log, or say it better another way", {
  "nilibre ako ni ana lunch 200": "? It cost you nothing...",
  "libre ni ana lunch 200": "? It cost you nothing...",
  "sukli 50": "? Change from what you paid...",
  "binalik ng shopee 599": "? For money back, type refund: refund 500 shopee",
  "returned shoes 1500": "? For money back, type refund...",
  "nilibre ko si ana lunch 200": "Food 200 (nilibre ko si ana lunch)",
  "libre ko lunch 600": "Food 600 (libre ko lunch)",
  "kulang sukli 20": "Other 20 (kulang sukli)",
  "sinauli sa library 50": "Other 50 (sinauli sa library)",
})

table("a day still to come isn't spent yet", {
  "dentist dec 18 1500": "later Health 1500 (dentist) 2026-12-18",
  "dentist 1500 dec 18": "later Health 1500 (dentist) 2026-12-18",
  "rent 6500 dec 15": "later Bills 6500 (rent) 2026-12-15",
  "exchange gift 12/18 500": "later Shopping 500 (exchange gift) 2026-12-18",
  "bukas grab 200": "later Transport 200 (grab) 2026-12-11",
  "tomorrow grocery 900": "later Groceries 900 (grocery) 2026-12-11",
  "dentist next friday 1500": "later Health 1500 (dentist) 2026-12-18",
  "movie this friday 300": "later Leisure 300 (movie) 2026-12-11",
  "sa sabado lunch 500": "later Food 500 (lunch) 2026-12-12",
  "globe 599 due dec 15": "later Bills 599 (globe) 2026-12-15",
  "rent jan 5 6500": "later Bills 6500 (rent) 2027-01-05",
  "insurance 5000 mar 15 2027": "later Bills 5000 (insurance) 2027-03-15",
  "gifts mar 15 500": "Shopping 500 (gifts) 2026-03-15", // three months ahead is more often the one gone by
  "sahod dec 15 18500": "? 15 December hasn't come yet...",
  "save 500 bukas": "? 11 December hasn't come yet...",
  "dinner 1200 split 3 bukas": "? 11 December hasn't come yet...",
  "bukas 200": "? Say what it's for...",
  "ulam for tomorrow 150": "Food 150 (ulam for tomorrow)",
  "gift for dec 25 500": "Shopping 500 (gift for dec 25)",
})

table("a few days into January, the 5th is this January's", { "rent 6500 jan 5": "later Bills 6500 (rent) 2027-01-05", "gifts 500 dec 24": "Shopping 500 (gifts) 2026-12-24" }, [], "2027-01-02")

table("a day gone by is found in the middle of a line too", {
  "grab yesterday 180": "Transport 180 (grab) 2026-12-09",
  "lunch kahapon 150": "Food 150 (lunch) 2026-12-09",
  "lunch kagabi 150 jollibee": "Food 150 (lunch jollibee) 2026-12-09",
  "grab dec 8 180": "Transport 180 (grab) 2026-12-08",
  "dinner last friday 450": "Food 450 (dinner) 2026-12-04",
  "nung sabado grocery 900": "Groceries 900 (grocery) 2026-12-05",
  "grocery 900 nung sabado": "Groceries 900 (grocery) 2026-12-05",
  "noong lunes lunch 150": "Food 150 (lunch) 2026-12-07",
  "nung linggo pizza 500": "Food 500 (pizza) 2026-12-06",
  "black friday shoes 900": "Shopping 900 (black friday shoes)",
  "saturday grocery 900": "Groceries 900 (saturday grocery)",
  "gas pipe 3/8 120": "Transport 120 (gas pipe 3/8)",
})

table("every price on the line is counted", {
  "lunch 150 coffee 90": "Food 150 (lunch) + Food 90 (coffee)",
  "tricycle 20 jeep 13 lrt 30": "Transport 20 (tricycle) + Transport 13 (jeep) + Transport 30 (lrt)",
  "jeep 13 + tricycle 20": "Transport 13 (jeep) + Transport 20 (tricycle)",
  "lunch 150 tsaka kape 90": "Food 150 (lunch) + Food 90 (kape)",
  "jeep 13, tricycle 20 lrt 30": "Transport 13 (jeep) + Transport 20 (tricycle) + Transport 30 (lrt)",
  "150 lunch 90 coffee": "Food 150 (lunch) + Food 90 (coffee)",
  "grab 180 tip 20": "Transport 180 (grab) + Other 20 (tip)",
  "2 coffees 240 3 donuts 90": "Food 240 (2 coffees) + Food 90 (3 donuts)",
  "rent 2000 water 500": "Bills 2000 (rent) + Bills 500 (water)",
  "lunch kahapon 150, coffee 90": "Food 150 (lunch) 2026-12-09 + Food 90 (coffee)",
  "120 + 80 lunch": "Food 200 (lunch)",
  "2 siomai 30 each": "Food 60 (2 siomai)",
  "2 siomai 30 each, coke 25": "Food 60 (2 siomai) + Food 25 (coke)",
  "3 kape @40": "Food 120 (3 kape)",
  "2 pares tig 90": "Food 180 (2 pares)",
  "starbucks 2 x 180": "Food 360 (starbucks)",
  "mrt 28 x2": "Transport 56 (mrt)",
  "load 100x2": "Bills 200 (load)",
})

table("a number that isn't a price doesn't become one", {
  "iphone 15 case 500": "Shopping 500 (iphone 15 case)",
  "microsoft 365 with ana 2450": "Bills 2450 (microsoft 365 with ana)",
  "ps 5 game 2500": "Leisure 2500 (ps 5 game)",
  "jollibee 2 pcs chickenjoy 180": "Food 180 (jollibee 2 pcs chickenjoy)",
  "coffee 2 donuts 240": "Food 240 (coffee 2 donuts)",
  "party 20 pax 5000": "Leisure 5000 (party 20 pax)",
  "shoes 1200 size 42": "Shopping 1200 (shoes size 42)",
  "globe 599 due 15": "Bills 599 (globe due 15)",
  "id picture 2x2 60": "Other 60 (id picture 2x2)",
  "frame 8x10 50": "Shopping 50 (frame 8x10)",
  "2x siomai 60": "Food 60 (2x siomai)",
  "fun run 5k 800 shirt 300": "Leisure 800 (fun run 5k) + Shopping 300 (shirt)",
  "planner 2027 350 pen 20": "Shopping 350 (planner 2027) + Shopping 20 (pen)",
})

table("a split keeps its names, wherever it stands", {
  "dinner 1500 split 3 ana ben": "Food 1500 (dinner), Ana 500, Ben 500",
  "dinner 1500 split 3 ways with ana ben": "Food 1500 (dinner), Ana 500, Ben 500",
  "dinner 1500 split 3 with ana": "Food 1500 (dinner), Ana 500, others 500",
  "dinner 1500 split 3 with ana, ben and carlo": "? That's 4 people with you, not 3",
  "dinner 1500 split 3 jollibee": "Food 1500 (dinner jollibee), others 1000",
  "dinner split with ana 1200": "Food 1200 (dinner), Ana 600",
  "split with ana dinner 1200": "Food 1200 (dinner), Ana 600",
  "dinner 1200 split with tita baby": "Food 1200 (dinner), Tita Baby 600",
  "hati kami ni ana sa dinner 1200": "Food 1200 (dinner), Ana 600",
  "dinner 1200 hati kami nina ana at ben": "Food 1200 (dinner), Ana 400, Ben 400",
  "hati kami ni ana sa s&r 1,250": "Groceries 1250 (s&r), Ana 625",
  "dinner 1200 hati sa tatlo": "Food 1200 (dinner), others 800",
  "hati kaming tatlo dinner 1200": "Food 1200 (dinner), others 800",
  "hati kami dinner 1200": "? Split with whom?...",
  "split bill with ana 1200": "Bills 1200 (bill), Ana 600",
  "lunch 300 with ana": "Food 300 (lunch with ana)",
  "dinner 1200 kasama si ana": "Food 1200 (dinner kasama si ana)",
  "split type aircon 25000": "Shopping 25000 (split type aircon)",
})

table("Tagalog makes a verb of anything, and the thing still says what it was", {
  "nagpaload 100": "Bills 100 (nagpaload)",
  "nagkape 120": "Food 120 (nagkape)",
  "nagpagas 500": "Transport 500 (nagpagas)",
  "nagpagupit 150": "Health 150 (nagpagupit)",
  "nag-grab 180": "Transport 180 (nag-grab)",
  "kumain sa labas 350": "Food 350 (kumain sa labas)",
  "hulugan cellphone 1200": "Bills 1200 (hulugan cellphone)",
  "hulog motor 2500": "Bills 2500 (hulog motor)",
  "bumili ng bigas 1250": "Groceries 1250 (bumili ng bigas)",
  "cellphone 5000": "Shopping 5000 (cellphone)",
})

test("what a line leaves out or changes is said before it's saved", () => {
  const preview = (text: string) => {
    const r = readLine(text, context())
    return r.kind === "entry" || r.kind === "later" ? previewOf(r.draft, today) : null
  }
  assert.equal(preview("lunch 150 with coffee 90 kanina"), "90 stays in the note")
  assert.equal(preview("globe plan 999 1200"), "999 stays in the note")
  assert.equal(preview("dinner 1200 split 3 paid 500 cash"), "Your share of ₱1,200, with the others. 500 stays in the note")
  assert.match(preview("credit card payment 3000")!, /Skip it if you logged/)
  for (const plain of ["jollibee 245", "2 coffees 240", "12 eggs 100", "iphone 15 45000", "planner 2027 350", "unit 245 repair 700", "gifts 500, 10 kids"]) assert.equal(preview(plain), null, plain)
})

test("a large amount for something unknown offers that it came in, and saying so once is enough", () => {
  const entry = (text: string, m = model) => {
    const r = readLine(text, { today, guess: (note, amount) => predictCategory(m, note, amount).category })
    assert.ok(r.kind === "entry", text)
    return { r, asks: maybeIncome(r, predictCategory(m, r.draft.note, r.draft.amount).source === "default") }
  }
  assert.ok(entry("zumbayanihan 5000").asks)
  assert.ok(entry("ana paid 50").asks, "however small, when the words leave it open")
  for (const line of ["zumbayanihan 500", "jollibee 5000", "suweldo 18500", "donation 5000", "5000", "padala kay mama 500"]) assert.ok(!entry(line).asks, line)
  const { draft: d } = entry("zumbayanihan 5000").r
  const saved: Entry = { id: "a", date: today, createdAt: 1, ...d, income: true, category: "income" }
  const next = entry("Zumbayanihan 6000", trainCategoryModel([saved]))
  assert.deepEqual([next.r.draft.income, next.asks], [true, false])
})

test("a pasted list never logs a day that hasn't come", () => {
  const { readings, skipped } = readLines("Dec 9\nlunch 150\nDec 15\nrent 6500\nbukas grab 200\nyesterday jeep 13", context())
  assert.deepEqual(
    readings.map((r) => [r.date, r.draft.note]),
    [
      ["2026-12-09", "lunch"],
      ["2026-12-09", "jeep"],
    ]
  )
  assert.equal(skipped, 2)
})

/** The same numbers every run, so a failure fails again. */
function random(seed: number) {
  return (n: number) => (seed = (seed * 48271) % 2147483647) % n
}
const things = [...KNOWN.keys()]
const numbers = "5 13 20 50 90 99 150 245 1,250 1250.50 2500 6500 18500 25k ₱300 p150 2 3 12 2026 2027 0 7".split(" ")
const verbs =
  "bayad nagbayad binayaran nabayaran paid sent gave payment sinoli binalik returned bigay binigyan padala pinadalhan lent pahiram nagpahiram pinahiram utang nangutang borrowed hiram owes abono inabonohan pasabuy split hati kkb kami kaming tatlo with from galing save ipon savings withdraw kuha used took refund paluwagan sahod suweldo payday raket benta sold kita won ayuda bonus cash in out transfer deposit atm gcash bpi balance fee sukli libre nilibre".split(
    " "
  )
const small = "ako ko ni nina si sina kay sa ng na at and the to for by me i my para mga , + & @ x each ways".split(" ")
const dates = ["bukas", "kahapon", "yesterday", "next friday", "last friday", "nung lunes", "dec 18", "jan 5", "12/18", "dec 3 2026", "sa sabado", "3 days ago", "tomorrow"]
const names = ["ana", "ben", "carlo", "mama", "tita baby", "ate"]

test("no line at all breaks it, or gives an amount that wasn't typed", () => {
  const next = random(20261210)
  const pick = <T>(list: readonly T[]) => list[next(list.length)]
  for (let i = 0; i < 20_000; i++) {
    const words = Array.from({ length: 1 + next(8) }, () => pick(pick([things, numbers, numbers, verbs, verbs, small, dates, names])))
    const line = words.join(" ")
    const people: People = next(2)
      ? []
      : [
          { name: "Ana", balance: next(3) * 25000 - 25000 },
          { name: "Tita Baby", balance: 0 },
        ]
    const one = readLine(line, context(people))
    const all = [one, ...(readMany(line, context(people)) ?? [])]
    assert.doesNotMatch(JSON.stringify([all.map(says)]), /NaN|undefined|null|Infinity/, line)
    // "120 + 80", "2 x 180", "30 each" and "@30" work an amount out. Any other is one of the words.
    const typed = new Set(line.split(/\s+/).map(parseAmount))
    const sums = /\+|@|\bx\b|each/.test(line)
    for (const r of all) {
      if (r.kind !== "entry" && r.kind !== "later") continue
      assert.ok(r.draft.amount > 0 && r.draft.amount <= MAX_AMOUNT && Number.isSafeInteger(r.draft.amount), line)
      assert.ok(sums || typed.has(r.draft.amount), `${line}: ${says(r)}`)
      assert.ok(othersShare(r.draft) <= r.draft.amount, line)
      assert.equal(r.kind === "later", !!r.date && r.date > today, line)
      assert.ok(r.draft.category !== "income" || r.draft.income, line)
      assert.doesNotMatch(previewOf(r.draft, today) ?? "", /NaN|undefined/, line)
    }
  }
})

test("things and prices alone are always spending, today", () => {
  const next = random(7)
  const pick = <T>(list: readonly T[]) => list[next(list.length)]
  for (let i = 0; i < 5000; i++) {
    const line = [...Array.from({ length: 1 + next(3) }, () => pick(things)), pick(["13", "150", "1,250", "18500"])].join(" ")
    const r = readLine(line, context())
    assert.ok(r.kind === "entry" && !r.draft.income && !r.draft.people && r.draft.category !== "savings" && !r.date, `${line}: ${says(r)}`)
  }
})
