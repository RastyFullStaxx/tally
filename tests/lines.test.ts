// What ordinary lines mean, in English, Tagalog and the mix people type. Each table is one kind of line with the ones that
// look like it and aren't, because the costliest mistake is money going the wrong way.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { predictCategory, trainCategoryModel } from "../src/lib/classifier.ts"
import { payerOf, previewOf } from "../src/lib/describe.ts"
import { CATEGORIES, mine, othersShare, type Entry } from "../src/lib/model.ts"
import { MAX_AMOUNT, parseAmount } from "../src/lib/line/amounts.ts"
import { maybeIncome, readLine, readLines, readMany, readPaidBy } from "../src/lib/parse.ts"
import type { Context, Draft, Reading } from "../src/lib/line/reading.ts"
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
      : r.kind === "budget"
        ? `${r.month} budget ${r.amount ? r.amount / 100 : JSON.stringify(r.limits)}`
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
  "pera galing sa sahod 5000": "in 5000 (pera galing sa sahod)",
  "cash from salary 5000": "in 5000 (cash from salary)",
  "half from salary 9000": "in 9000 (half from salary)",
  "sweldo 9250 less tax": "in 9250 (sweldo less tax)",
  "gsis pension 8000": "in 8000 (gsis pension)",
  "nagbenta ako ng cake 1500": "in 1500 (nagbenta ako ng cake)",
  "nagbebenta ng ulam 500": "in 500 (nagbebenta ng ulam)",
  "ibinenta ko laptop 12000": "in 12000 (ibinenta ko laptop)",
  "interest income 40": "in 40 (interest income)",
  "rental income 5000": "in 5000 (rental income)",
  "13th month pay tax free 18500": "in 18500 (13th month pay tax free)",
  "tax-free bonus 10000": "in 10000 (tax-free bonus)",
  "sahod bawas sss loan 8500": "in 8500 (sahod bawas sss loan)",
  "sahod kaltas tax 9250": "in 9250 (sahod kaltas tax)",
  "sahod kinaltasan ng loan 8000": "in 8000 (sahod kinaltasan ng loan)",
  "salary minus deductions 17500": "in 17500 (salary minus deductions)",
  "salary before tax 20000": "in 20000 (salary before tax)",
  "sahod walang tax 9000": "in 9000 (sahod walang tax)",
  "sweldo no deduction 9250": "in 9250 (sweldo no deduction)",
  "salary with loan deduction 8500": "in 8500 (salary with loan deduction)",
  "sahod 15000 tax 1500 net 13500": "in 15000 (sahod tax 1500 net 13500)",
  "freelance floor plan 15000": "in 15000 (freelance floor plan)",
  "nagsahod na 9250": "in 9250 (nagsahod na)",
  "got paid 18500": "in 18500 (got paid)",
  "will get paid 18500": "in 18500 (will get paid)",
  "performance incentive 3000": "in 3000 (performance incentive)",
  "honorarium 2000": "in 2000 (honorarium)",
  "night differential 1500": "in 1500 (night differential)",
  "talent fee 5000": "in 5000 (talent fee)",
  "backpay 12000": "in 12000 (backpay)",
  "sss sickness benefit 3000": "in 3000 (sss sickness benefit)",
  "maternity benefit sss 35000": "in 35000 (maternity benefit sss)",
  "gsis retirement benefits 20000": "in 20000 (gsis retirement benefits)",
  "kinita sa grab 1350": "in 1350 (kinita sa grab)",
  "kita kanina 650": "in 650 (kita kanina)",
  "kita sa tricycle 650": "in 650 (kita sa tricycle)",
  "panalo sa bingo 300": "in 300 (panalo sa bingo)",
  "sahod dec 1 to 15 9250": "in 9250 (sahod dec 1 to dec 15)",
  "sahod for nov 16 to 30 9250": "in 9250 (sahod for nov 16 to nov 30)",
  "sweldo para sa nov 16 to 30 9250": "in 9250 (sweldo para sa nov 16 to nov 30)",
  "kita ngayong araw 1200": "in 1200 (kita ngayong araw)",
  "kita minus gastos 900": "in 900 (kita minus gastos)",
})

table("what pay is taken for, and what earning it costs, is spending", {
  "pension plan 1000": "Bills 1000 (pension plan)",
  "sss pension contribution 500": "Bills 500 (sss pension contribution)",
  "st peter pension 700": "Bills 700 (st peter pension)",
  "manulife pension 2500": "Bills 2500 (manulife pension)",
  "wage tax 500": "Bills 500 (wage tax)",
  "bonus tax 500": "Bills 500 (bonus tax)",
  "interest income tax 24": "Bills 24 (interest income tax)",
  "salary loan payment 1500": "Bills 1500 (salary loan payment)",
  "sss salary loan 1200": "Bills 1200 (sss salary loan)",
  "salary deduction 500": "Other 500 (salary deduction)",
  "raket materials 500": "Other 500 (raket materials)",
  "raket gastos 500": "Other 500 (raket gastos)",
  "sideline puhunan 1000": "Other 1000 (sideline puhunan)",
  "sideline supplies 300": "Other 300 (sideline supplies)",
  "ayuda sa pamilya 1000": "Other 1000 (ayuda sa pamilya)",
  "ayuda sa mga kapitbahay 1000": "Other 1000 (ayuda sa mga kapitbahay)",
  "interest home credit 300": "Bills 300 (interest home credit)",
  "bawas sa sahod loan 1200": "Bills 1200 (bawas sa sahod loan)",
  "loan bawas sa sahod 1200": "Bills 1200 (loan bawas sa sahod)",
  "sss benefit contribution 500": "Bills 500 (sss benefit contribution)",
  "sahod 9250 bawas utang 500": "in 9250 (sahod bawas utang 500)",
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
  "half rent from salary 3250": "Bills 3250 (half rent from salary)",
  "cash for rent from salary 6500": "Bills 6500 (cash for rent from salary)",
  "pera pang grocery galing sa sahod 3000": "Groceries 3000 (pera pang grocery galing sa sahod)",
  "paid client 8000": "Other 8000 (paid client)",
  "pension house baguio 1500": "Other 1500 (pension house baguio)",
  "sold out concert ticket 3000": "Leisure 3000 (sold out concert ticket)",
  "ana sold me shoes 800": "Shopping 800 (ana sold me shoes)",
  "binenta sakin ni ana phone 5000": "Shopping 5000 (binenta sakin ni ana phone)",
  "kita kami ni ana lunch 300": "Food 300 (kita kami ni ana lunch)",
  "won ton noodles 150": "Groceries 150 (won ton noodles)",
  "nagbenta si ana ng phone 5000": "Shopping 5000 (nagbenta si ana ng phone)",
  "allowance ng kapatid ko 1000": "Other 1000 (allowance ng kapatid ko)",
  "kita tayo sa mall 300": "Shopping 300 (kita tayo sa mall)",
  "bumili ng alkansya 150": "Other 150 (bumili ng alkansya)",
  "shopee alkansya 150": "Shopping 150 (shopee alkansya)",
  "alkansya divisoria 80": "Shopping 80 (alkansya divisoria)",
  "alkansya sa sm 120": "Shopping 120 (alkansya sa sm)",
  "alkansya national bookstore 90": "Shopping 90 (alkansya national bookstore)",
  "gift alkansya 150": "Shopping 150 (gift alkansya)",
  "kita ana 300": "Other 300 (kita ana)",
  "kita ana starbucks 300": "Food 300 (kita ana starbucks)",
  "kita sa jollibee 300": "Food 300 (kita sa jollibee)",
  "kita sa sine 350": "Leisure 350 (kita sa sine)",
  "kita sa mall 300": "Shopping 300 (kita sa mall)",
  "kita ko sa office with friends 500": "Other 500 (kita ko sa office with friends)",
  "kita ko sa office kapatid ko 500": "Other 500 (kita ko sa office kapatid ko)",
  "kinita ko si ana 300": "Other 300 (kinita ko si ana)",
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
  "bayad ulit ni ana 500": "in 500 (bayad ulit ni ana)",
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
  "nagpadala ng pera si ate 5000": "in 5000 (nagpadala ng pera si ate)",
  "transfer from ana 500": "in 500 (transfer from ana)",
  "cash in from ana 500": "in 500 (cash in from ana)",
  "gcash galing kay ate 5000": "in 5000 (gcash galing kay ate)",
  "tulong galing sa tropa 500": "in 500 (tulong galing sa tropa)",
  "client paid for website 15000": "in 15000 (client paid for website)",
  "customer payment for cake 1500": "in 1500 (customer payment for cake)",
  "tip from customer 100": "in 100 (tip from customer)",
  "christmas gift from boss 1000": "in 1000 (christmas gift from boss)",
  "bayad ng customer sa cake 1200": "in 1200 (bayad ng customer sa cake)",
  "downpayment ng client 5000": "in 5000 (downpayment ng client)",
  "client downpayment 5000": "in 5000 (client downpayment)",
  "nagdeposit si boss 5000": "in 5000 (nagdeposit si boss)",
  "nagtransfer si ana 500": "in 500 (nagtransfer si ana)",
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
  "nagpadala ng pera kay mama 2000": "Other 2000 (nagpadala ng pera kay mama)",
  "payment from bdo 500": "Other 500 (payment from bdo)",
  "laptop downpayment 5000": "Shopping 5000 (laptop downpayment)",
  "motor downpayment 900": "Other 900 (motor downpayment)",
  "nagtransfer ako kay ana 500": "Other 500 (nagtransfer ako kay ana)",
})

table("words that could go either way ask", {
  "ana paid 500": "Other 500 (ana paid) or in",
  "ana sent 500": "Other 500 (ana sent) or in",
  "kuya bayad 500": "Other 500 (kuya bayad) or in",
  "bayad ni mama sa meralco 2000": "Bills 2000 (bayad ni mama sa meralco) or in",
  "dinner 500 paid by ana": "Food 500 (dinner) + from Ana 500",
  "regalo ni ninong 1000": "Shopping 1000 (regalo ni ninong) or in",
  "remittance 10000": "Other 10000 (remittance) or in",
  "pamasko 500": "Other 500 (pamasko) or in",
  "remittance ni papa 5000": "Other 5000 (remittance ni papa) or in",
  "gift from landmark 500": "Shopping 500 (gift from landmark) or in",
  "regalo from japan 3500": "Shopping 3500 (regalo from japan) or in",
  "boss paid lunch 500": "Food 500 (boss paid lunch) or in",
  "customer returned 500": "Other 500 (customer returned) or in",
  "tulong galing sa dswd 3000": "Other 3000 (tulong galing sa dswd) or in",
  "raket grab 150": "Transport 150 (raket grab) or in",
  "interest sa bangko 12": "Other 12 (interest sa bangko) or in",
  "gcash interest 3.50": "Other 3.5 (gcash interest) or in",
  "christmas gift from landmark 500": "Shopping 500 (christmas gift from landmark) or in",
  "my birthday gift from kultura 650": "Shopping 650 (my birthday gift from kultura) or in",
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
  "abono ko lunch ni ana 200": "to Ana 200",
  "inabonohan ko muna yung bill ni ben 500": "to Ben 500",
  "nag abono ako sa bill ni ana 500": "to Ana 500",
  "nag-abono ako sa pamasahe ni ben 50": "to Ben 50",
  "abono sa lunch ni ana 200": "to Ana 200",
  "abono muna ni ana 200": "from Ana 200",
  "abono ni carlo sa lunch 180": "Food 180 (lunch) + from Carlo 180",
  "abono ulit ni ana 200": "from Ana 200",
  "abono kanina ni ana 200": "from Ana 200",
  "abono para sakin ni ana 200": "from Ana 200",
  "abono for lunch by ana 200": "Food 200 (lunch) + from Ana 200",
  "inabono ako ni ana 300": "from Ana 300",
  "inabonohan kami ni ana 1200": "from Ana 1200",
  "inabonohan tayo ni ben 900": "from Ben 900",
  "inabonohan ako sa lunch ni ana 150": "Food 150 (lunch) + from Ana 150",
  "inabonohan yung lunch ko ni ana 200": "Food 200 (lunch) + from Ana 200",
  "pahiram ulit ni ana 500": "from Ana 500",
  "lent to me by ana 500": "from Ana 500",
  "loan from ana 500": "from Ana 500",
  "loan galing kay carlo 5000": "from Carlo 5000",
  "loan to ana 500": "to Ana 500",
  "loan to kuya jun 2000": "to Kuya Jun 2000",
  "loan to a friend 500": "to Friend 500",
  "loan to ana for rent 5000": "to Ana 5000",
  "nakahiram ako kay ate 1000": "from Ate 1000",
  "nakautang si ana 150": "to Ana 150",
  "utang ng kapitbahay 200": "to Kapitbahay 200",
  "lent 500 to a friend": "to Friend 500",
  "pahiram kay ate 1000 pang tuition": "to Ate 1000", // she isn't Ate Pang
  "nagbayad si ben ng utang 500": "from Ben 500",
  "bayad utang ni ben 500": "from Ben 500",
  "binayaran na ni ana utang nya 300": "from Ana 300",
  "partial bayad utang ni ben 500": "from Ben 500",
  "natanggap ko bayad utang ni ben 500": "from Ben 500",
  "partial bayad utang kay ben 500": "to Ben 500",
})

table("a thing, a shop or your own pay is nobody, and a name can be a word", {
  "rent utang 5000": "Bills 5000 (rent utang)",
  "rice utang 250": "Groceries 250 (rice utang)",
  "ana lunch utang 500": "to Ana 500",
  "bayad utang credit card 3000": "Bills 3000 (bayad utang credit card)",
  "bayad utang sa sss 1500": "Bills 1500 (bayad utang sa sss)",
  "bayad utang home credit 1500": "Bills 1500 (bayad utang home credit)",
  "bayad utang sa sari sari 200": "Groceries 200 (bayad utang sa sari sari)",
  "paid back loan 5000": "Bills 5000 (paid back loan)",
  "loan from bdo 5000": "Bills 5000 (loan from bdo)",
  "loan from home credit 12000": "Bills 12000 (loan from home credit)",
  "paid back ana for rent 5000": "to Ana 5000",
  "candy borrowed 500": "to Candy 500",
  "apple utang 500": "to Apple 500",
  "maya borrowed 500": "to Maya 500",
  "utang ni candy 500": "to Candy 500",
  "paid back candy 500": "to Candy 500",
  "yaya borrowed 500": "to Yaya 500",
  "charity borrowed 500": "to Charity 500",
  "mocha lent me 300": "from Mocha 300",
  "charity owes me 500": "to Charity 500",
  "charity paid me back 500": "from Charity 500",
  "tita charity borrowed 500": "to Tita Charity 500",
  "gcash borrowed 500": "Other 500 (gcash borrowed)",
  "bayad utang yaya 500": "to Yaya 500",
  "loan to pay rent 5000": "Bills 5000 (loan to pay rent)",
  "loan to buy phone 5000": "Bills 5000 (loan to buy phone)",
  "loan to home credit 1500": "Bills 1500 (loan to home credit)",
  "loan to coop 1200": "Bills 1200 (loan to coop)",
  "loan to tala 1200": "Bills 1200 (loan to tala)",
  "sss loan to pay 1200": "Bills 1200 (sss loan to pay)",
  "lent tala 500": "to Tala 500",
  "bayad loan to sss 900": "Bills 900 (bayad loan to sss)",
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
  "deposit sa bangko 2000": "? Still your money...",
  "cash in gcash mrt 500": "? Still your money...",
  "cash in easytrip 500": "Transport 500 (cash in easytrip)",
  "cash in steam 500": "Leisure 500 (cash in steam)",
  "cash in angkas 200": "Transport 200 (cash in angkas)",
  "atm 1000 fee 18": "Other 18 (atm fee)",
  "bdo to gcash 1000 fee 10": "Other 10 (bdo to gcash fee)",
  "gcash to mama 1500 fee 15": "Other 1500 (gcash to mama) + Other 15 (fee)",
  "nagcash in 500": "? Still your money...",
  "withdraw 3000 sa atm fee 18": "Other 18 (withdraw sa atm fee)",
  "atm withdraw 5000 fee 18 lunch 150": "Other 18 (atm withdraw fee) + Food 150 (lunch)",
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
  "galing sa alkansya 500": "from savings 500",
  "kinuha sa alkansya 300": "from savings 300",
  "binuksan ang alkansya 2500": "from savings 2500",
  "hulog alkansya 50": "to savings 50",
  "hulog alkansya sukli sa sm 20": "to savings 20 (sukli sm)",
  "alkansya 50": "to savings 50",
  "tinabi ko 500": "to savings 500",
  "nagtabi ako 200 para sa bahay": "to savings 200 (bahay)",
  "save 3500 from alkansya": "to savings 3500",
  "savings 3500 galing sa alkansya": "to savings 3500",
  "binasag alkansya 3500 to savings": "to savings 3500 (binasag)",
  "transfer 500 from alkansya to savings": "to savings 500",
  "kinuha 500 sa ipon sa alkansya": "from savings 500",
  "binasag ang alkansya 3500 para sa laptop": "from savings 3500 (laptop)",
})

table("a paluwagan is put aside until your turn comes", {
  "paluwagan 1000": "to savings 1000 (paluwagan)",
  "hulog paluwagan 1000": "to savings 1000 (paluwagan)",
  "office paluwagan 1000": "to savings 1000 (office paluwagan)",
  "sahod sa paluwagan 10000": "from savings 10000 (paluwagan)",
  "paluwagan payout 10000": "from savings 10000 (paluwagan)",
  "nakuha ko sa paluwagan 10000": "from savings 10000 (paluwagan)",
  "nakuha ko kay ana paluwagan 10000": "from savings 10000 (kay ana paluwagan)",
  "paluwagan my turn 10000": "from savings 10000 (paluwagan)",
  "paluwagan turn 5 500": "to savings 500 (paluwagan turn 5)",
  "sahod ni ana sa paluwagan 500": "to savings 500 (sahod ni ana paluwagan)",
  "paluwagan nakuha ni ana 500": "to savings 500 (paluwagan nakuha ni ana)",
  "sahod na ni ana sa paluwagan 500": "to savings 500 (sahod ni ana paluwagan)",
  "payout paluwagan ni aling nena 10000": "from savings 10000 (paluwagan ni aling nena)",
  "sahod sa paluwagan ni ate 10000": "from savings 10000 (paluwagan ni ate)",
  "paluwagan turn na natin 10000": "from savings 10000 (paluwagan natin)",
  "ako na sumahod sa paluwagan 10000": "from savings 10000 (paluwagan)",
  "paluwagan 500 lunch 100": "to savings 500 (paluwagan) + Food 100 (lunch)",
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
  "i treated us dinner 1500": "Food 1500 (i treated us dinner)",
  "ana treated us dinner 1500": "? It cost you nothing...",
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
  "dec 20 to 22 hotel 6000": "later Leisure 6000 (hotel for dec 20 to dec 22) 2026-12-20",
  "hotel 6000 dec 20-22": "later Leisure 6000 (hotel for dec 20 - dec 22) 2026-12-20",
  "hotel dec 20 to dec 22 6000": "later Leisure 6000 (hotel for dec 20 to dec 22) 2026-12-20",
  "hotel 12/20-12/22 6000": "later Leisure 6000 (hotel for 12/20 - 12/22) 2026-12-20",
  "bakasyon from dec 26 to jan 1 20000": "later Leisure 20000 (bakasyon for dec 26 to jan 1) 2026-12-26",
  "seminar dec 14 to 16 3000": "later Other 3000 (seminar for dec 14 to dec 16) 2026-12-14",
  "concert dec 20 to 22 ticket 1500": "later Leisure 1500 (concert ticket for dec 20 to dec 22) 2026-12-20",
  "bukas: grab 200": "later Transport 200 (grab) 2026-12-11",
  "gift for dec 20 to 22 500": "Shopping 500 (gift for dec 20 to dec 22)",
  "hotel dec 20th to 22nd, 6000": "later Leisure 6000 (hotel for dec 20 to dec 22) 2026-12-20",
  "dec 20 to 22: hotel 6000": "later Leisure 6000 (hotel for dec 20 to dec 22) 2026-12-20",
  "gas 500, hotel dec 20 to 22 6000": "? Write each thing for 20 December...",
  "dec 20 to 22 hotel 6000, load 100": "? Write each thing for 20 December...",
  "500 gift dec 20 to 22, gamot 120": "? Write each thing for 20 December...",
})

table("what's already paid isn't kept for the day it covers", {
  "paid rent dec 15 6500": "Bills 6500 (paid rent dec 15)",
  "nagbayad ng rent dec 15 6500": "Bills 6500 (nagbayad ng rent dec 15)",
  "bayad na rent dec 15 6500": "Bills 6500 (bayad na rent dec 15)",
  "bought ticket dec 23 850": "Leisure 850 (bought ticket dec 23)",
  "paid jeep dec 15 13": "Transport 13 (paid jeep dec 15)",
  "received salary dec 15 18500": "in 18500 (received salary dec 15)",
  "not yet paid rent dec 15 6500": "later Bills 6500 (not yet paid rent) 2026-12-15",
  "hasn't paid rent dec 15 6500": "later Bills 6500 (hasn't paid rent) 2026-12-15",
  "havent bought gift dec 24 500": "later Shopping 500 (havent bought gift) 2026-12-24",
  "never paid rent dec 15 6500": "later Bills 6500 (never paid rent) 2026-12-15",
  "di pa ako nagbayad rent dec 15 6500": "later Bills 6500 (di pa ako nagbayad rent) 2026-12-15",
  "hindi ko binayaran rent dec 15 6500": "later Bills 6500 (hindi ko binayaran rent) 2026-12-15",
  "will get paid dec 15 18500": "? 15 December hasn't come yet...", // it's pay, so it isn't kept as a bill
  "nabayaran rent dec 15 6500": "Bills 6500 (nabayaran rent dec 15)",
  "nakabayad na rent dec 15 6500": "Bills 6500 (nakabayad na rent dec 15)",
  "bayad ko na rent dec 15 6500": "Bills 6500 (bayad ko na rent dec 15)",
  "nakabili ng ticket dec 23 850": "Leisure 850 (nakabili ng ticket dec 23)",
  "globe nov 20 to dec 20 1699": "Bills 1699 (globe nov 20 to dec 20)",
  "globe nov 20 - dec 20 1699": "Bills 1699 (globe nov 20 - dec 20)",
  "globe 11/20 to 12/20 1699": "Bills 1699 (globe 11/20 to 12/20)",
  "rent 6500 dec 1 hanggang dec 31": "Bills 6500 (rent dec 1 hanggang dec 31)",
  "grab kahapon to office 150": "Transport 150 (grab to office) 2026-12-09",
  "paid hotel dec 20 to 22 6000": "Leisure 6000 (paid hotel dec 20 to dec 22)",
  "wifi dec 1-31 1500": "Bills 1500 (wifi dec 1 - dec 31)",
  "gas 500, globe 1699 nov 20 to dec 20": "Transport 500 (gas) + Bills 1699 (globe nov 20 to dec 20)",
  "hotel dec 20 to dec 22": "? Add an amount...",
  "rent jan 5 to feb 4 6500": "Bills 6500 (rent jan 5 to feb 4)",
  "sahod nov 16 to 30 9250": "in 9250 (sahod nov 16 to nov 30)",
  "lent carlo 15 nov 20 to dec 20": "to Carlo 15",
})

table("money that moved today for days ahead, or for a week, counts today", {
  "allowance dec 14-18 1000": "in 1000 (allowance dec 14 - dec 18)",
  "airbnb dec 20 to 22 6000 split 3": "Leisure 6000 (airbnb dec 20 to dec 22), others 4000",
  "hotel dec 20 to 22 6000: room 5000, food 1000": "Other 6000 (hotel dec 20 to dec 22)",
  "hulog paluwagan dec 14-20 500": "to savings 500 (paluwagan dec 14 - dec 20)",
  "lent ana 500 dec 14 to 18": "to Ana 500",
  "load dec 14 to 20 99": "Bills 99 (load dec 14 to dec 20)",
  "sahod dec 7-12 3500": "in 3500 (sahod dec 7 - dec 12)",
  "sahod nov 30 to dec 5 3500": "in 3500 (sahod nov 30 to dec 5)",
  "sweldo ni yaya dec 1-7 1500": "Bills 1500 (sweldo ni yaya dec 1 - dec 7)",
  "sweldo ng driver dec 1-7 3500": "Transport 3500 (sweldo ng driver dec 1 - dec 7)",
  "school dec 1-5 pamasahe 130": "Transport 130 (school pamasahe dec 1 - dec 5)",
  "dec 7 to 12: sahod 3500, lunch 85": "in 3500 (sahod dec 7 to dec 12) + Food 85 (lunch)",
  "lunch 150, sahod 3500 dec 7-12": "Food 150 (lunch) + in 3500 (sahod dec 7 - dec 12)",
  "jeep 13 grab 180 dec 7-9": "Transport 13 (jeep) + Transport 180 (grab dec 7 - dec 9)",
  "gas 500 globe 1699 nov 20 to dec 20": "Transport 500 (gas) + Bills 1699 (globe nov 20 to dec 20)",
  "dec 14-18 allowance 1000, baon 500": "in 1000 (allowance dec 14 - dec 18) + Food 500 (baon)",
  "dec 20 to 22 airbnb 6000 split 3, gas 500": "Leisure 6000 (airbnb dec 20 to dec 22), others 4000 + Transport 500 (gas)",
})

table("a price of 2,000 after a day isn't a year", {
  "hotel dec 20-22 2000": "later Leisure 2000 (hotel for dec 20 - dec 22) 2026-12-20",
  "hotel dec 20 to 22 2026": "later Leisure 2026 (hotel for dec 20 to dec 22) 2026-12-20",
  "2 pax hotel dec 20 to 22 2026": "later Leisure 2026 (2 pax hotel for dec 20 to dec 22) 2026-12-20",
  "rent nov 20 to dec 20 2000": "Bills 2000 (rent nov 20 to dec 20)",
  "meralco nov 10 - dec 9 2030": "Bills 2030 (meralco nov 10 - dec 9)",
  "sahod dec 1-15 2000, lunch 150": "in 2000 (sahod dec 1 - dec 15) + Food 150 (lunch)",
  "gas 500, hotel dec 20 to 22 2030": "? Write each thing for 20 December...",
  "gas 500, hotel dec 3 2000": "Transport 500 (gas) + Leisure 2000 (hotel) 2026-12-03",
  "hotel dec 20 to 22 2026 6000": "later Leisure 6000 (hotel for dec 20 to dec 22 2026) 2026-12-20",
  "bakasyon 20000 dec 28 to jan 2 2027": "later Leisure 20000 (bakasyon for dec 28 to jan 2 2027) 2026-12-28",
  "laptop 45000 dec 3 2025": "Shopping 45000 (laptop) 2025-12-03",
})

test("a stay that was kept is paid by its own line, before it or on the day", () => {
  const kept = readLine("dec 20 to 22 hotel 6000", context())
  assert.ok(kept.kind === "later")
  const line = `${kept.draft.note} ${kept.draft.amount / 100}`
  assert.equal(read(line), `Leisure 6000 (${kept.draft.note})`)
  assert.equal(read(`${line} dec 20`, [], "2026-12-21"), `Leisure 6000 (${kept.draft.note}) 2026-12-20`)
})

test("a loan keeps the day it comes back in its note", () => {
  const loan = (text: string) => {
    const r = readLine(text, context())
    return r.kind === "entry" ? `${says(r)} (${r.draft.note})` : says(r)
  }
  assert.equal(loan("lent ana 500 due jan 5"), "to Ana 500 (lent ana due jan 5)")
  assert.equal(loan("utang ni ana 500 due dec 28"), "to Ana 500 (utang ni ana due dec 28)")
  assert.equal(loan("lent ana 500 until dec 30"), "to Ana 500 (lent ana until dec 30)")
  assert.equal(loan("borrowed 500 from ana until dec 30"), "from Ana 500 (borrowed from ana until dec 30)")
  assert.equal(loan("lent ana 20 due dec 28"), "to Ana 20 (lent ana due dec 28)")
  assert.match(loan("lent ana 500 dec 28"), /hasn't come yet/)
})

table("one thing on a line of several can't be kept for a day ahead", {
  "lunch 150, dentist bukas 1500": "? Write each thing for 11 December on its own line",
  "lunch 150, rent 6500 dec 15": "? Write each thing for 15 December on its own line",
  "lunch 150, coffee 90 bukas": "? Write each thing for 11 December on its own line",
  "tomorrow lunch 150, coffee 90": "? Write each thing for 11 December on its own line",
  "kahapon grab 180, bukas dentist 1500": "? Write each thing for 11 December on its own line",
  "netflix 549 bukas, spotify 169 bukas": "? Write each thing for 11 December on its own line",
})

table("4/6 is a payment of six beside a loan, and a day beside anything else", {
  "home credit 4/6 1500": "Bills 1500 (home credit 4/6)",
  "home credit 1500 4/6": "Bills 1500 (home credit 4/6)",
  "spaylater 2/6 500": "Bills 500 (spaylater 2/6)",
  "billease 2/6 800": "Bills 800 (billease 2/6)",
  "installment 1/6 2500": "Bills 2500 (installment 1/6)",
  "hulog motor 5/24 2500": "Bills 2500 (hulog motor 5/24)",
  "gloan 5/9 1200": "Bills 1200 (gloan 5/9)",
  "ggives 2/4 750": "Bills 750 (ggives 2/4)",
  "hulog motor 2500 12/5": "Bills 2500 (hulog motor) 2026-12-05",
  "hulog 12/15 2500": "later Bills 2500 (hulog) 2026-12-15", // this month's number is more likely the date
  "credit card payment 11/30 3000": "Bills 3000 (credit card payment) 2026-11-30",
  "credit card payment 1/15 3000": "later Bills 3000 (credit card payment) 2027-01-15", // a payment may be for next month's bill
  "motor payment 5/24 2500": "Other 2500 (motor payment 5/24)",
  "hulog 10/5 2500": "Bills 2500 (hulog) 2026-10-05", // the tenth of five is no payment
  "exchange gift 12/16 500": "later Shopping 500 (exchange gift) 2026-12-16",
  "drill bit 5/16 60": "Other 60 (drill bit 5/16)",
  "bolt 3/16 25": "Other 25 (bolt 3/16)",
  "rent 5/16 6500": "Bills 6500 (rent) 2026-05-16",
  "concert 9/16 2500": "Leisure 2500 (concert) 2026-09-16",
})

table(
  "a few days into January, the 5th is this January's",
  { "rent 6500 jan 5": "later Bills 6500 (rent) 2027-01-05", "gifts 500 dec 24": "Shopping 500 (gifts) 2026-12-24", "hulog 12/15 2500": "Bills 2500 (hulog) 2026-12-15" },
  [],
  "2027-01-02"
)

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
  "nung makalawa lunch 150": "Food 150 (lunch) 2026-12-08",
  "lunch 150 noong makalawa": "Food 150 (lunch) 2026-12-08",
  "lunch kamakalawa 150 jollibee": "Food 150 (lunch jollibee) 2026-12-08",
  "makalawa lunch 150": "later Food 150 (lunch) 2026-12-12",
  "black friday shoes 900": "Shopping 900 (black friday shoes)",
  "saturday grocery 900": "Groceries 900 (saturday grocery)",
  "gas pipe 3/8 120": "Transport 120 (gas pipe 3/8)",
  "resort dec 3 to 6 15000": "Leisure 15000 (resort dec 3 to dec 6) 2026-12-03",
  "hotel nov 28 to 30 4500": "Leisure 4500 (hotel nov 28 to nov 30) 2026-11-28",
  "dec 9: lunch 120": "Food 120 (lunch) 2026-12-09",
  "dec 9: lunch 120, coffee 90": "Food 120 (lunch) 2026-12-09 + Food 90 (coffee) 2026-12-09",
  "parking dec 5 - 50": "Transport 50 (parking) 2026-12-05",
  "dec 5 - 13 jeep": "Transport 13 (jeep) 2026-12-05",
  "lunch dec 9 - 2 pax 300": "Food 300 (lunch - 2 pax) 2026-12-09",
  "dec 5 - 20 pandesal 60": "Food 60 (20 pandesal) 2026-12-05", // the dash comes after the day, and 20 is how many
  "dec 3 to 5 hotel 6000, food 2000": "Leisure 6000 (hotel dec 3 to dec 5) 2026-12-03 + Food 2000 (food dec 3 to dec 5) 2026-12-03",
  "hotel dec 3 to 5 6000, gas 500": "Leisure 6000 (hotel dec 3 to dec 5) 2026-12-03 + Transport 500 (gas)",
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
  "siomai 30x2 coke 25": "Food 60 (siomai) + Food 25 (coke)",
  "mrt 28x2 lunch 150": "Transport 56 (mrt) + Food 150 (lunch)",
  "3 kape @40 lunch 150": "Food 120 (3 kape) + Food 150 (lunch)",
  "7-eleven 45 jeep 13": "Food 45 (7-eleven) + Transport 13 (jeep)",
  "7-eleven 20 jeep 100": "Food 20 (7-eleven) + Transport 100 (jeep)",
  "7-eleven 25 lunch 150": "Food 25 (7-eleven) + Food 150 (lunch)", // nobody buys 25 lunches
  "7-eleven 25 coffee 130": "Food 25 (7-eleven) + Food 130 (coffee)",
  "7-eleven 25 haircut 150": "Food 25 (7-eleven) + Health 150 (haircut)",
  "mcdo 30 movie 350": "Food 30 (mcdo) + Leisure 350 (movie)",
  "7-eleven 30 groceries 1500": "Food 30 (7-eleven) + Groceries 1500 (groceries)",
  "jollibee 25 fries 90": "Food 25 (jollibee) + Food 90 (fries)",
  "palengke 85 isda 450": "Groceries 85 (palengke) + Groceries 450 (isda)",
  "shopee 150 sticker 300": "Shopping 150 (shopee) + Shopping 300 (sticker)",
  "20 jeep 150 jollibee 90 fries": "Transport 20 (jeep) + Food 150 (jollibee) + Food 90 (fries)",
  "mama 500 papa 300": "Other 500 (mama) + Other 300 (papa)",
  "bus 15 jeep 13": "Transport 15 (bus) + Transport 13 (jeep)",
  "globe 25 merienda 150": "Bills 25 (globe) + Food 150 (merienda)",
  "tv 15000, table 2500": "Shopping 15000 (tv) + Shopping 2500 (table)",
  "condo 850, parking 500": "Bills 850 (condo) + Transport 500 (parking)",
  "sahod 15000 rent 5000": "in 15000 (sahod) + Bills 5000 (rent)",
  "raket 3000 materials 500": "in 3000 (raket) + Other 500 (materials)",
  "foodpanda 349 delivery fee 49": "Food 349 (foodpanda) + Other 49 (delivery fee)",
  "lunch 150, coffee 90 + iphone 15 case 500": "Food 150 (lunch) + Food 90 (coffee) + Shopping 500 (iphone 15 case)",
  "lunch 150 kahapon, coffee 90": "Food 150 (lunch) 2026-12-09 + Food 90 (coffee)",
  "lunch 150 dec 8, coffee 90 dec 9": "Food 150 (lunch) 2026-12-08 + Food 90 (coffee) 2026-12-09",
  "suweldo 18500, paid rent dec 15 6500": "in 18500 (suweldo) + Bills 6500 (paid rent dec 15)",
  "2 siomai 30 each coke 25": "Food 60 (2 siomai) + Food 25 (coke)",
  "siomai 30 each coke 25": "Food 30 (siomai each) + Food 25 (coke)", // not 25 of them
  "coke 25 2 siomai 30 each": "Food 25 (coke) + Food 60 (2 siomai)",
  "12 eggs 9 each coke 25": "Groceries 108 (12 eggs) + Food 25 (coke)",
  "10 pandesal 30 kape 25": "Food 30 (10 pandesal) + Food 25 (kape)",
  "12 itlog 110 tinapay 60": "Groceries 110 (12 itlog) + Food 60 (tinapay)",
  "mercury 25 haircut 150": "Health 25 (mercury) + Health 150 (haircut)",
  "watsons 25 salon 350": "Health 25 (watsons) + Health 350 (salon)",
  "southstar 20 checkup 500": "Health 20 (southstar) + Health 500 (checkup)",
  "ulam 80 kanin 15 zzqx 20": "Food 80 (ulam) + Food 15 (kanin) + Other 20 (zzqx)",
  "taho 25 pandesal 30 mineral 20": "Food 25 (taho) + Food 30 (pandesal) + Food 20 (mineral)",
  "rent 5k, 2k kuryente": "Bills 5000 (rent) + Bills 2000 (kuryente)",
  "grocery 1500, 200 load, jeep 13": "Groceries 1500 (grocery) + Bills 200 (load) + Transport 13 (jeep)",
  "lunch 150, 90 coffee": "Food 150 (lunch) + Food 90 (coffee)", // nobody has 90 coffees
  "lunch 150 withdrawal fee 18": "Food 150 (lunch) + Other 18 (withdrawal fee)",
  "grab 180 h and m 500": "Transport 180 (grab) + Shopping 500 (h and m)",
  "grab 180 going home, dinner 250": "Transport 180 (grab going home) + Food 250 (dinner)",
  "lunch 150 + 2 coffee 180": "Food 150 (lunch) + Food 180 (2 coffee)",
  "lunch 150 + 2 kape @45": "Food 150 (lunch) + Food 90 (2 kape)",
  "lunch 150, downpayment sa motor 5000": "Food 150 (lunch) + Other 5000 (downpayment sa motor)",
  "kape 35 & pandesal 20": "Food 35 (kape) + Food 20 (pandesal)",
  "benta 1200 bili ng paninda 800": "in 1200 (benta) + Other 800 (bili ng paninda)",
  "sent mama 5000 load 100": "Other 5000 (sent mama) + Bills 100 (load)",
  "rent dec 6000 kuryente 900": "Bills 6000 (rent dec) + Bills 900 (kuryente)",
  "jeep 13 + 13 lunch 85": "Transport 26 (jeep) + Food 85 (lunch)",
  "jeep 13 + 13 pandesal 30": "Transport 26 (jeep) + Food 30 (pandesal)", // the same fare again, not 13 pandesal
  "grab 180 + 20 tip lunch 150": "Transport 200 (grab) + Food 150 (tip lunch)",
  "lunch 150 + 12 eggs 110": "Food 150 (lunch) + Groceries 110 (12 eggs)",
  "load 50 + 5 dec 8": "Bills 55 (load) 2026-12-08",
  "kuha sa ipon 2500, shoes 1200": "from savings 2500 + Shopping 1200 (shoes)",
  "binuksan ko alkansya 500, shoes 1200": "from savings 500 + Shopping 1200 (shoes)",
  "coke 25, galing sa alkansya 2000": "Food 25 (coke) + from savings 2000",
  "laptop 45000, 30000 from savings": "Shopping 45000 (laptop)",
})

table("a total isn't something else bought", {
  "milk 95, bread 60, eggs 90, total 245": "Groceries 95 (milk) + Food 60 (bread) + Groceries 90 (eggs)",
  "milk 95 bread 60 total 155": "Groceries 95 (milk) + Food 60 (bread)",
  "lunch 150, coffee 90, grand total 240": "Food 150 (lunch) + Food 90 (coffee)",
  "lunch 150, coffee 90, total 230": "Food 230 (lunch 150, coffee 90, total)", // one that doesn't add up shows, with what's left
  "total gas 500, snacks 100": "Transport 500 (total gas) + Food 100 (snacks)",
  "milk 95, eggs 90, bread 60 = 245": "Groceries 95 (milk) + Groceries 90 (eggs) + Food 60 (bread)",
  "milk 95 + bread 60 = 155": "Groceries 95 (milk) + Food 60 (bread)",
})

table("a loan on a line with other things stays apart from them", {
  "sahod 15000, utang ni ana 500": "in 15000 (sahod) + to Ana 500",
  "sahod 15000 utang ni ana 500": "in 15000 (sahod) + to Ana 500",
  "lunch 150, utang ni ana 500": "Food 150 (lunch) + to Ana 500",
  "lent ana 500, grab 180": "to Ana 500 + Transport 180 (grab)",
  "lent ana 500, lent ben 300": "to Ana 500 + to Ben 300",
  "lent ana 500, ben 300": "to Ana 500", // his 300 isn't spending, and the preview says it's left
  "rent 5000 utang 1500": "Bills 5000 (rent utang 1500)",
  "dinner 1200, ana owes me 400": "Food 1200 (dinner), Ana 400",
  "dinner 1200, ana owes 1400": "? Their share is more...",
  "loan to kuya jun 300 manok 180": "to Kuya Jun 300 + Groceries 180 (manok)",
  "lent ana 500 and ben 300": "to Ana 500",
  "sahod 15000, bayad utang kay ana 500": "in 15000 (sahod) + to Ana 500",
  "lunch 150, sundo 60, bayad utang ni ben 500": "Food 150 (lunch) + Other 60 (sundo) + from Ben 500",
  "bayad utang ni ben 500, sundo 60": "from Ben 500 + Other 60 (sundo)",
  "sundo 60, lent ana 500": "Other 60 (sundo) + to Ana 500",
  "hiram kay ana 500, ben 300": "from Ana 500",
  "utang ni ana 500, ben 300": "to Ana 500",
  "dinner 1200 ana owes 400, grab 180": "Food 1200 (dinner), Ana 400 + Transport 180 (grab)",
})

table("a number about the same purchase isn't another one", {
  "water 10 gallons 300": "Bills 300 (water 10 gallons)",
  "meralco 210 kwh 2300": "Bills 2300 (meralco 210 kwh)",
  "yosi 10 sticks 100": "Leisure 100 (yosi 10 sticks)",
  "milk tea 22 oz 120": "Food 120 (milk tea 22 oz)",
  "gas 10 litro 620": "Transport 620 (gas 10 litro)",
  "hotel 10 nights 35000": "Leisure 35000 (hotel 10 nights)",
  "losartan 50 mg 150": "Health 150 (losartan 50 mg)",
  "forever 21 shirt 500": "Shopping 500 (forever 21 shirt)",
  "spf 50 sunscreen 350": "Groceries 350 (spf 50 sunscreen)",
  "lunch 12 noon 150": "Food 150 (lunch 12 noon)",
  "apt 12 rent 5000": "Bills 5000 (apt 12 rent)",
  "dorm 12 rent 5000": "Bills 5000 (dorm 12 rent)",
  "puregold 12 eggs 110": "Groceries 110 (puregold 12 eggs)",
  "500 puregold 12 eggs": "Groceries 500 (puregold 12 eggs)",
  "jollibee 10 burger 500": "Food 500 (jollibee 10 burger)",
  "mang inasal 10 bbq 250": "Food 250 (mang inasal 10 bbq)",
  "divisoria 12 shirts 1200": "Shopping 1200 (divisoria 12 shirts)",
  "palengke 12 itlog 110": "Groceries 110 (palengke 12 itlog)",
  "puregold 36 eggs 300": "Groceries 300 (puregold 36 eggs)",
  "savemore 12 canned goods 300": "Groceries 300 (savemore 12 canned goods)",
  "puregold 12 candy 24": "Food 24 (puregold 12 candy)",
  "shopee 50 ballpen 300": "Shopping 300 (shopee 50 ballpen)",
  "tgp 30 losartan 105": "Health 105 (tgp 30 losartan)",
  "mercury 12 biogesic 60": "Health 60 (mercury 12 biogesic)",
  "shopee 599 voucher 50": "Shopping 599 (shopee voucher 50)",
  "shopee 599, voucher 50": "Shopping 599 (shopee voucher 50)",
  "shopee 599, voucher 50, grab 180": "Shopping 599 (shopee voucher 50) + Transport 180 (grab)",
  "lunch 150 discount 30": "Food 150 (lunch discount 30)",
  "shopee 599 less 50": "Shopping 599 (shopee less 50)",
  "lunch 150 change 50": "Food 150 (lunch change 50)",
  "sapatos 1500 tawad 200": "Shopping 1500 (sapatos tawad 200)",
  "laptop 25000 downpayment 5000": "Shopping 25000 (laptop downpayment 5000)",
  "grocery 850 paid 1000 change 150": "Groceries 1000 (grocery 850 paid change 150)",
  "grocery 850, paid 1000, change 150": "Groceries 1000 (grocery 850, paid change 150)",
  "lunch 150 cash 200": "Food 200 (lunch 150 cash)",
  "netflix 549 my share 137": "Bills 549 (netflix my share 137)",
  "photo frame 8x10 print 100": "Shopping 100 (photo frame 8x10 print)",
  "bedsheet 36x75 pillow 300": "Shopping 300 (bedsheet 36x75 pillow)",
  "grocery 900, 12 eggs": "Groceries 900 (grocery 12 eggs)",
  "netflix 549, my share 137": "Bills 549 (netflix my share 137)",
  "shopee 599 voucher 50 grab 180": "Shopping 599 (shopee voucher 50) + Transport 180 (grab)",
  "laptop 25000, downpayment 5000": "Shopping 25000 (laptop downpayment 5000)",
  "shopee 599 voucher 50 lazada 300 voucher 20": "Shopping 599 (shopee voucher 50) + Shopping 300 (lazada voucher 20)",
  "shopee 599, less voucher 50, grab 180": "Shopping 599 (shopee less voucher 50) + Transport 180 (grab)",
  "shopee 599, voucher 50, less coins 10, grab 180": "Shopping 599 (shopee voucher 50 less coins 10) + Transport 180 (grab)",
  "lunch 350, less senior discount 70, grab 180": "Food 350 (lunch less senior discount 70) + Transport 180 (grab)",
  "laptop 25000 monthly 2100": "Shopping 25000 (laptop monthly 2100)",
  "lunch 150 coffee 90 cash 300": "Food 300 (lunch 150 coffee 90 cash)",
  "350 pen 20": "Shopping 350 (pen 20)",
})

table("beside a total, the price of one is only a detail", {
  "gas 500 @ 62": "Transport 500 (gas @ 62)",
  "gas 200 @ 58.50": "Transport 200 (gas @ 58.50)",
  "500 gas @ 62": "Transport 500 (gas @ 62)",
  "gas 500 tig 62": "Transport 500 (gas tig 62)",
  "lunch @ 12 150": "Food 150 (lunch @ 12)",
  "movie @ 7 350": "Leisure 350 (movie @ 7)",
  "stickers @ 5 50": "Shopping 50 (stickers @ 5)",
  "baboy 380 @ 380": "Groceries 380 (baboy 380)",
  "kape 3 @40": "Food 120 (kape 3)",
  "kape @40 3": "Food 120 (kape 3)",
  "itlog 12 @ 9": "Groceries 108 (itlog 12)",
  "100 pcs sticker @ 5": "Shopping 500 (100 pcs sticker)",
  "100 pandesal 5 each": "Food 500 (100 pandesal)",
  "isaw 5 each 10 pcs": "Food 50 (isaw 10 pcs)",
  "kape 40 each 3": "Food 120 (kape 3)",
  "siomai 30 each with coke 25 kanina": "Food 30 (siomai each with coke 25 kanina)",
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
  "dinner 900 split 3, grab 240": "Food 900 (dinner), others 600 + Transport 240 (grab)",
  "dinner 900 split 3 grab 240": "Food 900 (dinner), others 600 + Transport 240 (grab)",
  "dinner 900 split with ana, grab 240": "Food 900 (dinner), Ana 450 + Transport 240 (grab)",
  "dinner 900 split with ana grab 240": "Food 900 (dinner grab 240), Ana 450",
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
  "pagkain 200": "Food 200 (pagkain)",
  "pa-xerox 15": "Shopping 15 (pa-xerox)",
  "pang-load 100": "Bills 100 (pang-load)",
  "namalengke 850": "Groceries 850 (namalengke)",
  "palaundry 150": "Bills 150 (palaundry)",
  "home credit cellphone 1100": "Bills 1100 (home credit cellphone)",
})

test("what a line leaves out or changes is said before it's saved", () => {
  const preview = (text: string) => {
    const r = readLine(text, context())
    return r.kind === "entry" || r.kind === "later" ? previewOf(r.draft, today) : null
  }
  assert.equal(preview("lunch 150 with coffee 90 kanina"), "90 stays in the note")
  assert.equal(preview("globe plan 999 1200"), "999 stays in the note")
  assert.equal(preview("siomai 25x10 with coke 25"), "25x10 stays in the note")
  assert.equal(preview("aling nena ₱150 taxi 1,200"), "₱150 stays in the note")
  assert.equal(preview("puregold 12 eggs 110"), "12 stays in the note", "it could have been a price")
  assert.equal(preview("lent ana 500, ben 300"), "To Ana, not spending. 300 stays in the note")
  assert.equal(preview("dinner 1200 split 3 paid 500 cash"), "Your share of ₱1,200, with the others. 500 stays in the note")
  assert.match(preview("credit card payment 3000")!, /Skip it if you logged/)
  for (const plain of ["jollibee 245", "2 coffees 240", "12 eggs 100", "iphone 15 45000", "planner 2027 350", "unit 245 repair 700", "gifts 500, 10 kids", "water 10 gallons 300", "frame 11x14 250"])
    assert.equal(preview(plain), null, plain)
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
  for (const line of ["bigay kay nanay 2000", "binigyan ko ng 1000 si mama", "sent to mama 1000", "gave mama 1000", "gcash kay mama 1000", "pinadala ko kay nanay 3000"])
    assert.ok(!entry(line).asks, `${line}: it went out`)
  assert.ok(entry("zumbayanihan nov 16 to 30 5000").asks, "those are days, not somebody it went to")
  assert.ok(entry("nakuha kay ana 5000").asks)
  for (const line of ["kinuha ko kay ana 5000", "nakolekta kay ana 3000", "naningil ako kay ana 5000", "nabawi kay ana 2000"]) assert.ok(entry(line).asks, `${line}: it came from her`)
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
const dates = [
  "dec 20 to 22",
  "dec 3 to 5",
  "nov 20 to dec 20",
  "12/1-12/15",
  "bukas",
  "kahapon",
  "yesterday",
  "next friday",
  "last friday",
  "nung lunes",
  "dec 18",
  "jan 5",
  "12/18",
  "dec 3 2026",
  "sa sabado",
  "3 days ago",
  "tomorrow",
]
const names = ["ana", "ben", "carlo", "mama", "tita baby", "ate"]

const MET: People = [
  { name: "Ana", balance: 50000 },
  { name: "Ben", balance: 30000 },
  { name: "Mama", balance: -100000 },
]
table(
  "someone you know in a list was given money, unless it's their share of what was bought",
  {
    "lunch 150, mama 1000": "Food 150 (lunch) + Other 1000 (mama)",
    "sahod 18000, rent 8000, mama 3000, save 2000": "in 18000 (sahod) + Bills 8000 (rent) + Other 3000 (mama) + to savings 2000",
    "dinner 1200, ana 400": "Food 1200 (dinner ana 400)",
    "dinner 1200, ana 400, ben 400": "Food 1200 (dinner ana 400, ben 400)",
    "grab 300 ambag ni ana 150": "Transport 300 (grab) + from Ana 150",
  },
  MET
)
table(
  "where the money was or went next doesn't change who it's with",
  {
    "utang kay mama 1000 gcash": "from Mama 1000",
    "borrowed 500 from ana via gcash": "from Ana 500",
    "hiram kay mama 5000 pambayad sa bank": "from Mama 5000",
    "lent ana 500 from gcash": "to Ana 500",
    "ana owes 500": "to Ana 500",
    "ana owes 500 for lunch": "to Ana 500",
    "utang ana 500": "? Whose?...",
    "allowance ng anak 500": "Other 500 (allowance ng anak)",
  },
  MET
)
table("a line said to the keyboard's microphone, which writes it as a sentence", {
  "Coffee, 120 pesos.": "Food 120 (Coffee)",
  "Lunch 150 pesos, coffee 90 pesos.": "Food 150 (Lunch) + Food 90 (coffee)",
  "Lunch 150 pesos and coffee 90 pesos.": "Food 150 (Lunch) + Food 90 (coffee)",
  "Lunch 150 pesos tapos kape 90 pesos": "Food 150 (Lunch) + Food 90 (kape)",
  "Grab 180 pesos, jeep 13 pesos, coffee 95 pesos.": "Transport 180 (Grab) + Transport 13 (jeep) + Food 95 (coffee)",
  "Grab 120 pesos yesterday.": "Transport 120 (Grab) 2026-12-09",
  "Sahod 18500 pesos, rent 6500 pesos": "in 18500 (Sahod) + Bills 6500 (rent)",
  "Dinner 1200 pesos split with Ana.": "Food 1200 (Dinner), Ana 600",
  "Save 500 pesos.": "to savings 500",
  "piso wifi 10": "Bills 10 (piso wifi)",
  "dr. reyes 500": "Health 500 (dr. reyes)",
  "coffee 120.50": "Food 120.5 (coffee)",
})
table("a category's own name says which one it is", {
  "transport 50": "Transport 50 (transport)",
  "health 300": "Health 300 (health)",
  "leisure 200": "Leisure 200 (leisure)",
  "utilities 1500": "Bills 1500 (utilities)",
  "transport 60 food 150": "Transport 60 (transport) + Food 150 (food)",
})
table("the turn of an installment isn't a date, whoever lent the money", {
  "tala 4/6 500": "Other 500 (tala 4/6)",
  "atome 4/6 500": "Bills 500 (atome 4/6)",
  "lazpaylater 4/6 500": "Bills 500 (lazpaylater 4/6)",
  "tiktok paylater 4/6 500": "Bills 500 (tiktok paylater 4/6)",
  "loan from juanhand 3000": "from Juanhand 3000",
})
table("what work will pay back is owed by work, and it's never income when it comes", {
  "grab 350 for reimbursement": "to Work 350",
  "lunch meeting 800 reimbursable": "to Work 800",
  "taxi 300 pa reimburse": "to Work 300",
  "grab 350 work reimburse": "to Work 350",
  "reimbursement 800": "refund 800 (reimbursement)",
  "+800 reimbursement": "refund 800 (reimbursement)",
  "received reimbursement 800 from work": "refund 800 (received reimbursement from work)",
  "office reimbursed me 800": "refund 800 (office reimbursed me)",
  "transpo reimbursement 800": "refund 800 (transpo reimbursement)",
  "grab reimbursement 350": "refund 350 (grab reimbursement)",
  "nareimburse na yung grab 350": "refund 350 (nareimburse na yung grab)",
  "ana reimbursed me 500": "from Ana 500",
  "reimbursement from ana 500": "from Ana 500",
  "reimbursed ana 500": "Other 500 (reimbursed ana)",
})
table("and it settles what work owes", { "reimbursement 350": "from Work 350", "got reimbursed 350": "from Work 350", "received reimbursement 350 from work": "from Work 350" }, [
  { name: "Work", balance: 35000 },
])
table("a message pasted from a bank or a wallet holds the price first and then what's left", {
  "You have paid P245.00 to JOLLIBEE on 12-08-2026 08:14 AM. Your new balance is P7,755.10. Ref. No. 9012345678901.": "Food 245 (paid to JOLLIBEE) 2026-12-08",
  "You have paid P245.00 of GCash to JOLLIBEE on 12-08-2026. Ref. No. 9012345678901. Your new balance is P7,755.10.": "Food 245 (paid of GCash to JOLLIBEE) 2026-12-08",
  "Sent GCash to ANA S. with account ending in 1234 PHP 500.00 on 12-08-2026. Your new balance is P7,255.10.": "Other 500 (Sent GCash to ANA S. with account ending in) 2026-12-08",
  "You received P1,000.00 from ANA S. Your balance is now P8,255.10.": "in 1000 (received from ANA S)",
  "Payment of PHP 1,250.00 to MERALCO was successful. Available balance: PHP 12,340.55": "Bills 1250 (Payment to MERALCO was successful)",
  "Your account 1234 was debited PHP 5,000.00 on 12/08/26. Outstanding balance: PHP 38,750.00": "Other 5000 (Your account was debited) 2026-12-08",
  "Purchase of PHP 356.00 at GRAB using card ending 1234. Remaining credit limit PHP 38,394.00": "Transport 356 (Purchase at GRAB using card ending)",
  "PHP 1,250.00 was withdrawn from your account ending 1234 at SM ATM on 8 Dec. Avail bal PHP 12,340.55": "? Same money, now in cash...",
  "Your OTP is 483920. Do not share it. Purchase PHP 1,999.00 at SHOPEE": "Shopping 1999 (Your OTP is Do not share it. Purchase at SHOPEE)",
  "shoes 4500 new balance": "Shopping 4500 (shoes new balance)",
  "new balance 550 shoes 5495": "Shopping 5495 (new balance 550 shoes)",
})
table("a price over how many is a split, where that's what it can mean", {
  "dinner 1200/4": "Food 1200 (dinner), others 900",
  "dinner 1200, split 4": "Food 1200 (dinner), others 900",
  "dinner 900, drinks 300, split 3": "Food 900 (dinner), others 600 + Leisure 300 (drinks), others 200",
  "grab 320/2 with ana": "Transport 320 (grab), Ana 160",
  "load 149/7": "? Add an amount...",
  "planner 2027/1": "? Add an amount...",
  "samgyup 2,400/4 ana paid": "Food 600 (samgyup) + from Ana 600",
})
table("what each place holds adds up to one balance", {
  "balance cash 2000 gcash 3500 bpi 12000": "cash is 17500",
  "balance cash 2000, gcash 3500, bpi 12000": "cash is 17500",
  "balance gcash 3500": "? Tally keeps one balance...",
})
table("money a shop gave back", {
  "got back 500 from lazada": "refund 500 (got back from lazada)",
  "return shopee keyboard 2199": "? For money back, type refund: refund 500 shopee",
  "return ticket cebu 5000": "Leisure 5000 (return ticket cebu)",
})

table("ana paid you, or her own part, or it's you who paid", {
  "dinner 1200 split 3 i paid": "Food 1200 (dinner i paid), others 800",
  "dinner 1200 split 3 paid by me": "Food 1200 (dinner paid by me), others 800",
  "dinner 1200 split 3 ako muna nagbayad": "Food 1200 (dinner ako muna nagbayad), others 800",
  "dinner 1200 split 3 already paid": "Food 1200 (dinner already paid), others 800",
  "dinner 1200 split 3 not yet paid": "Food 1200 (dinner not yet paid), others 800",
  "dinner 1200 split 3 ben not paid": "Food 1200 (dinner ben not paid), others 800",
  "dinner 1200 split 3, ben already paid": "Food 1200 (dinner ben already paid), others 800",
  "dinner 1200 split 3, ana paid 400": "Food 1200 (dinner ana paid 400), others 800",
  "dinner 1200 split 3 ana paid her share": "Food 1200 (dinner ana paid her share), others 800",
  "dinner 1200 split 3 ana paid me": "Food 1200 (dinner ana paid me), others 800",
  "dinner 1200 split 3 ana paid back": "Food 1200 (dinner ana paid back), others 800",
  "dinner 1200 split 3 nagbayad na si ana": "Food 1200 (dinner nagbayad na si ana), others 800",
  "rent 6500 split 2 paid": "Bills 6500 (rent paid), others 3250",
})
const PAID_FOR = {
  "dinner 1200, split 3, paid by ana": "Food 400 (dinner) + from Ana 400",
  "ana paid dinner 1200, split with ben": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split 3 nagbayad si ana": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split 3 bayad ni ana": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split 3 ana covered": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split 3 ana paid via gcash": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 hati kami ni ana, ana paid": "Food 600 (dinner) + from Ana 600",
  "dinner 1200 split 2 paid by my kuya": "Food 600 (dinner) + from Kuya 600",
  "dinner 400 utang ko kay ana": "Food 400 (dinner) + from Ana 400",
  "dinner 400, i owe ana 400": "Food 400 (dinner) + from Ana 400",
  "grab 220 sagot muna ni ana": "Transport 220 (grab) + from Ana 220",
  "dinner 1200 split 3 ana paid": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split 3 paid by ana": "Food 400 (dinner) + from Ana 400",
  "ana paid dinner 1200 split 3": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split with ana, ben, ana paid": "Food 400 (dinner) + from Ana 400",
  "dinner 1200 split with ana, ben paid": "Food 400 (dinner) + from Ben 400",
  "dinner 1200 hati kami ni ana, si ana nagbayad": "Food 600 (dinner) + from Ana 600",
  "lunch 150 ana paid for me": "Food 150 (lunch) + from Ana 150",
  "ana paid for my lunch 150": "Food 150 (lunch) + from Ana 150",
  "tita baby paid for my lunch 200": "Food 200 (lunch) + from Tita Baby 200",
  "binayaran ni ana ang lunch ko 150": "Food 150 (lunch) + from Ana 150",
  "si ana muna nagbayad ng dinner 400": "Food 400 (dinner) + from Ana 400",
  "nagbayad si ana ng dinner 400": "Food 400 (dinner) + from Ana 400",
  "utang ko kay ana lunch 150": "Food 150 (lunch) + from Ana 150",
  "i owe ana 400 for dinner": "Food 400 (dinner) + from Ana 400",
  "lunch 150, coffee 90 paid by ana": "Food 150 (lunch) + Food 90 (coffee) + from Ana 90",
  "dinner 1200 split 3 ana paid, grab 200": "Food 400 (dinner) + from Ana 400 + Transport 200 (grab)",
  "kahapon dinner 400 paid by ana": "Food 400 (dinner) 2026-12-09 + from Ana 400 2026-12-09",
  "puregold 2000: food 1500, health 500 paid by ana": "Food 2000 (puregold) + from Ana 2000",
}
table("somebody else paid: your part is spent and owed to them, whether or not Tally knows them", PAID_FOR)
table("the same with people it knows, also when they owe you", PAID_FOR, MET)
table("paid says nothing about who, or it's money that came to you", {
  "rent 5000 already paid": "Bills 5000 (rent already paid)",
  "meralco 2300 fully paid": "Bills 2300 (meralco fully paid)",
  "rent 8000 december paid": "Bills 8000 (rent december paid)",
  "load 100 gcash paid": "Bills 100 (load gcash paid)",
  "dinner 900 ana and ben paid": "Food 900 (dinner ana and ben paid)",
  "ana paid me 500": "in 500 (ana paid me)",
  "utang kay mama 500 pang lunch": "from Mama 500",
  "i owe ana 500": "from Ana 500",
  "nilibre ako ni ana dinner 400": "? It cost you nothing...",
})
table(
  "with a friend who's settled it's clear, and one who owes you may have paid you back",
  {
    "lunch 150 ana paid": "Food 150 (lunch) + from Ana 150",
    "lunch 150, coffee 90, ana paid": "Food 150 (lunch) + Food 90 (coffee) + from Ana 240",
    "ana muna lunch 150": "Food 150 (lunch) + from Ana 150",
  },
  [{ name: "Ana", balance: 0 }]
)

test("when it isn't clear, somebody else having paid is offered and not assumed", () => {
  const offer = (line: string, people?: People) => readPaidBy(line, context(people))?.map(says).join(" + ") ?? null
  assert.equal(read("lunch 150 ana paid"), "Food 150 (lunch ana paid)")
  assert.equal(offer("lunch 150 ana paid"), "Food 150 (lunch) + from Ana 150")
  assert.equal(read("ana paid lunch 150", MET), "from Ana 150", "she owes you")
  assert.equal(offer("ana paid lunch 150", MET), "Food 150 (lunch) + from Ana 150")
  for (const line of ["rent 5000 already paid", "ana paid 500", "lunch 150", "grab 300 boss paid"]) assert.equal(offer(line), null, line)
  const drafts = (line: string) => (readMany(line, context()) ?? []).map((r) => r.draft)
  assert.deepEqual([payerOf(drafts("dinner 1200 split 3 ana paid")), payerOf(drafts("lunch 150, coffee 90")), payerOf(drafts("lunch 150, borrowed 500 from ana"))], ["Ana", null, null])
})

table("money that only moved is left out of a list, and one more thing is still logged", {
  "transfer to bpi 5000, lunch 150": "Food 150 (lunch)",
  "lunch 150, transfer to bpi 5000": "Food 150 (lunch)",
  "withdraw 2000 atm, lunch 150": "Food 150 (lunch)",
  "cash in 1000, load 100, grab 90": "Bills 100 (load) + Transport 90 (grab)",
  "sukli 50, lunch 150": "Food 150 (lunch)",
  "returned shoes 1200, grab 90": "? For money back...",
})
table("a shop's total and what was bought there are one receipt", {
  "palengke 850 baboy 380 gulay 120 isda 350": "Groceries 850 (palengke baboy 380 gulay 120 isda 350)",
  "sm 3500 damit 2000 grocery 1500": "Shopping 3500 (sm)",
  "jollibee 350 (chickenjoy 199, burger 151)": "Food 350 (jollibee (chickenjoy 199, burger 151))",
  "lunch 150 coffee 90 grab 60": "Food 150 (lunch) + Food 90 (coffee) + Transport 60 (grab)",
})
table("how long an installment goes on isn't how many were paid", {
  "home credit 1250 x 12": "Bills 1250 (home credit x 12)",
  "motor hulog 3200x36 months": "Bills 3200 (motor hulog x 36 months)",
  "jeep 13 x 5 days": "Transport 65 (jeep days)",
})
table("what's put aside from the pay isn't all of it", {
  "salary 25000 save 5000 laptop": "in 25000 (salary) + to savings 5000 (laptop)",
  "+18000 sahod save 2000": "in 18000 (sahod) + to savings 2000",
  "sahod 18000 rent 8000 save 2000": "in 18000 (sahod) + Bills 8000 (rent) + to savings 2000",
  "transfer 1000 savings to gcash": "from savings 1000 (gcash)",
})
table("a day after a price is that one's, and one that opens the line is for the rest", {
  "lunch 120 dec 8 coffee 90 dec 9": "Food 120 (lunch) 2026-12-08 + Food 90 (coffee) 2026-12-09",
  "grab 180 yesterday dinner 250 today": "Transport 180 (grab) 2026-12-09 + Food 250 (dinner) 2026-12-10",
  "lunch 120 kahapon coffee 90": "Food 120 (lunch) 2026-12-09 + Food 90 (coffee)",
  "dec 8 lunch 120 dec 9 coffee 90": "Food 120 (lunch) 2026-12-08 + Food 90 (coffee) 2026-12-09",
})
table("a split at the end is for all of it, and a discount comes off what it could", {
  "dinner 900 drinks 300 split 3": "Food 900 (dinner), others 600 + Leisure 300 (drinks), others 200",
  "lazada 899 shipping 38 less 100": "Shopping 899 (lazada less 100) + Shopping 38 (shipping)",
})

test("a receipt's parts need no commas", () => {
  for (const line of ["puregold 2000: food 1500 health 500", "puregold: food 1500 health 500", "puregold 2000: food 1500, health 500"]) {
    const r = readLine(line, context())
    assert.ok(r.kind === "entry" && r.draft.amount === 200000, line)
    assert.deepEqual([r.draft.category, r.draft.parts], ["food", [{ category: "health", amount: 50000 }]], line)
  }
  const [r] = readMany("sm 3500 damit 2000 grocery 1500", context())!
  assert.deepEqual(r.draft.parts, [{ category: "groceries", amount: 150000, note: "grocery" }])
})

test("no line at all breaks it, or gives an amount that wasn't typed", () => {
  const next = random(20261210)
  const pick = <T>(list: readonly T[]) => list[next(list.length)]
  for (let i = 0; i < (process.env.FUZZ ? 20_000 : 4_000); i++) {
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

table("money from a bank came in, and a loan by itself is one being paid", {
  "borrowed 50000 from bdo": "from BDO 50000",
  "nag loan ako sa bdo 50000": "from BDO 50000",
  "nagloan ako sa sss 20000": "from SSS 20000",
  "got a loan from bdo 50000": "from BDO 50000",
  "took out a loan from sss 20000": "from SSS 20000",
  "hiram 500 from savings": "from savings 500 (hiram)",
  "loan bdo 5000": "Bills 5000 (loan bdo)",
  "loan payment bdo 5000": "Bills 5000 (loan payment bdo)",
  "paid loan bdo 5000": "Bills 5000 (paid loan bdo)",
})

table(
  "who owes, who collected and who treated whom",
  {
    "owe ana 200": "from Ana 200",
    "owe 200": "Other 200 (owe)",
    "collected 300 from ana": "from Ana 300",
    "nasingil ko si ana 300": "from Ana 300",
    "nasingil ako ni ana 300": "Other 300 (nasingil ako ni ana)",
    "collected 300 for party": "Leisure 300 (collected for party)",
    "received 300 from ana for lunch": "from Ana 300",
    "yaya paid back 500": "from Yaya 500",
    "bdo paid back 500": "in 500 (bdo paid back)",
    "i reimbursed yaya 500": "Bills 500 (i reimbursed yaya)",
    "sagot ni ana lunch 200": "? It cost you nothing...",
    "sagot ko lunch ni ana 200": "Food 200 (sagot ko lunch ni ana)",
    "dinner 1200 /4": "Food 1200 (dinner), others 900",
    "dinner 1200 divided by 4": "Food 1200 (dinner), others 900",
    "cake 1/2 kilo 300": "Food 300 (cake 1/2 kilo)",
    "jeep 13 / trike 20": "Transport 13 (jeep) + Transport 20 (trike)",
    "checkup 800 lab 1200": "Health 800 (checkup) + Health 1200 (lab)",
  },
  [{ name: "Ana", balance: 50000 }]
)

table(
  "a loan that's written down is paid back, whatever the payment is called",
  { "bdo loan 5000": "to BDO 5000", "loan payment bdo 5000": "to BDO 5000", "paid bdo 5000": "to BDO 5000", "nag loan ako sa bdo 5000": "from BDO 5000", "sss 760": "Bills 760 (sss)" },
  [{ name: "BDO", balance: -5000000 }]
)

const ADD = "? Add an amount, like coffee 120"
table("a space a quick thumb left out is put back, and a size or a model is no price", {
  lunch150: "Food 150 (lunch)",
  "lunch:150": "Food 150 (lunch)",
  "lunch=150": "Food 150 (lunch)",
  "150lunch": "Food 150 (lunch)",
  "lunch 150!!": "Food 150 (lunch)",
  grab180: "Transport 180 (grab)",
  "rice 5kg": ADD,
  "3pcs siomai": ADD,
  iphone16: ADD,
  "covid19 test": ADD,
  b1t1: ADD,
  "covid-19 test": ADD,
  "lunch-150 coffee-90": "Food 150 (lunch) + Food 90 (coffee)",
  "lunch150, coffee90": "Food 150 (lunch) + Food 90 (coffee)",
  "netflix 2026": "...",
})

const PESOS = "? Tally counts in pesos. Type what it came to in pesos"
table("a price in another money is asked for in pesos", {
  "hotel 300 usd": PESOS,
  "ramen 1200 yen": PESOS,
  "$5 coffee": PESOS,
  "coffee $5": PESOS,
  "usd 20 book": PESOS,
  "shirt 40sgd": PESOS,
  "hotel 300 usd 17000": "Leisure 17000 (hotel 300 usd)",
  "euro cake 25": "...",
  "yen burger 150": "...",
})

table("a line about the budget opens it, and one about food that's called budget is food", {
  "budget 20000": "2026-12 budget 20000",
  "my budget is 20k": "2026-12 budget 20000",
  "monthly budget 20,000": "2026-12 budget 20000",
  "badyet ko 15000": "2026-12 budget 15000",
  "budget december 20000": "2026-12 budget 20000",
  "budget next month 20000": "2027-01 budget 20000",
  "budget for january 18000": "2027-01 budget 18000",
  "food budget 5000": '2026-12 budget {"food":500000}',
  "budget for groceries 6000": '2026-12 budget {"groceries":600000}',
  "limit shopping 3000": '2026-12 budget {"shopping":300000}',
  "grocery budget 3000": '2026-12 budget {"groceries":300000}',
  "budget meal 150": "Food 150 (budget meal)",
  "budget food 120": "Food 120 (budget food)",
  "budget airline 2500": "...",
  "speed limit fine 1000": "...",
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
