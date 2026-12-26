// What the words around an amount say about the money: that it came in, that it only changed pockets, or that there's
// nothing to log at all.
import type { Categories } from "../categories.ts"
import { monthOf, shiftMonth } from "../dates.ts"
import { ACCOUNTS, KNOWN, MARKETS, MERCHANTS, canonical, fold, listed, wordSet, wordsOf } from "../words.ts"
import { FOREIGN, IN_PESOS, type Found, isAmount, noteOf, parseAmount } from "./amounts.ts"
import { SAVE_WORDS, WITHDRAW_WORDS } from "./goal-line.ts"
import { PERSONS } from "./people-line.ts"
import type { Reading } from "./reading.ts"

// Pay, wherever it's said: "december salary", "christmas bonus".
const PAY_WORDS = wordSet("salary sweldo suweldo sahod sumahod nagsahod sumweldo payroll paycheck paycheque wage wages pension bonus incentive incentives honorarium")

/**
 * Costs that sound like pay, and help you gave: "sss pension contribution", "raket materials", "ayuda sa pamilya". Pay is
 * still pay when the line says what was taken out of it or wasn't: "salary after tax", "sahod bawas sss loan". "Bawas sa
 * sahod loan" is the loan.
 */
export const NOT_PAY =
  /(?<!\b(?:after|before|less|minus|net|no|walang|with|(?:bawas|nabawasan|kaltas|kinaltasan)(?! sa (?:sahod|salary|su?weldo)))\b.*)\b(?:pension plan|contributions?|premium|tax(?![ -]free)|loan|hulog|materials|gastos|puhunan|supplies|expenses|deductions?)\b(?!.* net\b)|^ayuda (?:sa|ng) (?:mga )?(?:pamilya|tropa|kapitbahay|kapatid)\b/
const NAMED_PAY =
  /^(?:(?:i|will|to|just|finally) )*(?:get|getting|got) paid\b|\b(?:1[34]th month|(?:holiday|overtime|ot|final|separation|hazard|maternity) pay|back ?pay|night diff(?:erential)?|talent fee|(?:sss|gsis|sickness|maternity|unemployment|retirement|disability) benefits?)\b/
// These count as the first word, unless the line goes on to say what was bought: "raket 3000", but not "raket lunch 150".
const INCOME_WORDS = wordSet("income allowance commission freelance raket sideline ayuda stipend dividend dividends winnings kita")
// Paydays and earnings that are also everyday words: only with nothing else but these. "Payday lunch 500" is lunch.
const ALONE = wordSet("payday kinsenas katapusan akinse kita")
const BESIDE = wordSet(
  "ko namin ngayon ngayong today kanina minus less sa ng ang na my the this for work office tindahan store shop negosyo business grab angkas joyride lalamove foodpanda pasada byahe biyahe online"
)
const SOLD = wordSet("sold nagbenta nagbebenta ibinenta benta nabenta naibenta binenta nakabenta")
const WON = wordSet("nanalo napanalunan panalo won")
export const RECEIVED = wordSet("received natanggap nakatanggap tinanggap napamaskuhan namasko kumita kinita")
/** "collected 300 from ana", "nasingil ko si ana 300". */
export const GOT_FROM = /^(?:collected|nasingil|nakasingil)\b(?! ako ni\b).* (?:from|kay|si) /
// Somebody else's pay: "sweldo ni yaya", "driver salary".
const PAID_TO = wordSet("to kay ni kina nina para mga yaya kasambahay katulong maid nanny helper driver tauhan staff employee employees workers labandera karpintero")
const PAYERS = wordSet("boss amo client customer company employer work")
const REFUND_WORDS = wordSet("refund refunded cashback")
const GAVE_BACK = wordSet("return returned nireturn binalik ibinalik sinoli sinauli isinauli")
/** Paluwagan is money your group holds for you: put aside each turn, and yours again when your turn to collect comes. */
export const COLLECTED = wordSet("sahod sumahod sweldo suweldo nakuha nakukuha kuha kinuha natanggap nakatanggap tinanggap tanggap received payout collected turn")
const BALANCE_WORDS = wordSet("balance bal")
const BALANCE_FILLER = wordSet("cash hand on in of is now my ko savings saved total left remaining current available wallet pesos peso php na lang nalang")
const ONE_BALANCE = "Tally keeps one balance for all your money: balance cash 2000 gcash 3500"
const MOVED = wordSet("instapay pesonet transfer transferred transfers nagtransfer nag-transfer lipat nilipat naglipat deposit deposited nagdeposit nag-deposit topup")
const MOVE_FILLER = wordSet("to sa from my ko ako ng nag mag na the in into galing papunta papuntang via money pera cash own top up out through using")
const NOW_CASH = "Same money, now in cash. Nothing to log"
const STILL_YOURS = "Still your money, so nothing to log. If it went to someone, say who"
export const FEES = wordSet("fee fees sf charge charges fine penalty multa")

/**
 * Money that only changed pockets, as a hint, or null. An ATM withdrawal or a transfer between your own accounts is
 * neither spending nor income, and it doesn't touch the savings. With a fee, a person or a purchase named, it's that.
 */
function ownMoney(said: string[]): string | null {
  const words = said.map((w) => w.replace(/^nag-?(?=cash)/, ""))
  if (words.some((w) => FEES.has(w) || SAVE_WORDS.has(w))) return null
  const accounts = words.filter((w) => ACCOUNTS.has(w)).length
  if (words.some((w) => WITHDRAW_WORDS.has(w))) return accounts || words.includes("cash") ? NOW_CASH : null
  const text = words.join(" ")
  const cash = /\bcash ?-?(?:in|out)\b/.test(text)
  // People cash in at a 7-Eleven, and "cash in gcash mrt" is at the station. "Cash in easytrip" is money put in a toll tag.
  const counter = (w: string) => cash && MERCHANTS.has(canonical(w)) && (accounts || !/^(?:transport|leisure)$/.test(MERCHANTS.get(canonical(w))!))
  const rest = words.filter((w) => !ACCOUNTS.has(w) && !MOVE_FILLER.has(w) && !MOVED.has(w) && !/^cash-?(?:in|out)$/.test(w) && !counter(w))
  if (rest.length) return null
  if (text === "atm") return NOW_CASH
  const moved = words.some((w) => MOVED.has(w)) || /\btop up\b/.test(text)
  return cash || (accounts && moved) || (accounts > 1 && /\b(?:to|sa|papunta|papuntang)\b/.test(text)) ? STILL_YOURS : null
}

/** "atm 1000 fee 18" without the 1000: only the fee was spent. Null when the money went to somebody or something else. */
export function onlyFee(words: string[]): string[] | null {
  const fee = words.findIndex((w, i) => FEES.has(fold(w)) && parseAmount(words[i + 1] ?? "") !== null)
  const moved = words.slice(0, Math.max(0, fee)).filter((w) => !isAmount(w))
  const said = moved.map(fold)
  // "Lunch 150 withdrawal fee 18" is a lunch as well.
  return moved.length && moved.length < fee && (ownMoney(said) || (said.some((w) => WITHDRAW_WORDS.has(w)) && !listed(said))) ? [...moved, ...words.slice(fee)] : null
}

/** A line about money that never was yours to log, or null. */
function nothingToLog(words: string[]): string | null {
  const text = words.join(" ")
  if (/\b(?:ni)?libre (?:ako|kami|tayo)\b|\b(?:libre|sagot) ni\b|\btreated (?:me|us)\b/.test(text) && !words.includes("ko") && words[0] !== "i") return "It cost you nothing, so there's nothing to log"
  return words[0] === "sukli" && !words.includes("kulang") ? "Change from what you paid, so there's nothing to log" : null
}

const shopIn = (words: string[]) => words.find((w) => MARKETS.has(canonical(w)) || KNOWN.get(canonical(w)) === "shopping")

/** What a refund was for, or null when the words aren't about one: "refund 500 lazada", "got back 500 from lazada". */
export function refundFor(words: string[]): string | null {
  const said = words.some((w) => REFUND_WORDS.has(w))
  if (!said && !(/\bgot (?:my )?(?:money )?back\b/.test(words.join(" ")) && shopIn(words))) return null
  return words.filter((w) => !REFUND_WORDS.has(w) && (said || !/^(?:i|got|my|money|back|from)$/.test(w))).join(" ")
}

const OFFICE = "work|office|company|employer|boss"
/**
 * Something paid for work. "grab 350 for reimbursement" is owed to you by work, and "transpo reimbursement 800" is that coming
 * back. `by` is the friend who gave it back: "ana reimbursed me 500".
 */
export function reimbursed(words: string[]): { owed: true } | { owed: false; by: string | null; about: string } | null {
  const text = words.join(" ")
  if (!text.includes("reimburs")) return null
  if (/\breimburs[ai]ble\b|\b(?:for|to be|will be|pending|not yet|pa) (?:reimburse(?:d|ment)?|reimburse)\b|\bi(?:pa)?re-?reimburse\b|. (?:to )?reimburse$/.test(text)) return { owed: true }
  const [, before, after] = /^(?!i |na )([\p{L}]+(?: [\p{L}]+)?) reimbursed (?:me|us)\b|\breimburse(?:d|ment) (?:from|by) ([\p{L}]+)$/u.exec(text) ?? []
  const by = before ?? after ?? null
  if (by && !new RegExp(`^(?:${OFFICE})$`).test(by) && !listed([by])) return { owed: false, by, about: "" }
  // "Reimburse ana 500" and "reimbursed ana 500" are what you gave her.
  if (!/\b(?:reimbursed|reimbursement|na-?(?:ire)?reimburse)\b/.test(text)) return null
  const about = words.filter((w) => !new RegExp(`reimburs|^(?:i|just|finally|got|received|natanggap|my|us|me|for|from|by|ng|yung|ang|sa|the|ko|na|ako|${OFFICE})$`).test(w))
  return (/^reimbursed (?!by )/.test(text) && about.length && !listed(about)) || /^i reimbursed (?!by |from )/.test(text) ? null : { owed: false, by: null, about: about.join(" ") }
}

/** How to write something taken back to the shop, or null. */
export function refundHint(words: string[]): string | null {
  // "Sinoli ni ana" is hers to settle, whatever else is named.
  if (/\b(?:ni|si|kay)\b/.test(words.join(" "))) return null
  const shop = shopIn(words)
  return shop && words.some((w) => GAVE_BACK.has(w)) && !words.some((w) => FEES.has(w)) ? `For money back, type refund: refund 500 ${shop}` : null
}

/** Why an amount is nothing to log, or null. */
export function stopOf({ rest, plus }: Pick<Found, "rest" | "plus">): string | null {
  const words = wordsOf(noteOf(rest))
  return plus ? null : (ownMoney(words) ?? nothingToLog(words))
}

/** "balance 12000", "cash on hand 5000", "savings balance 0": what you really have. Null when the line is about something else. */
export function readBalance(words: string[]): Reading | null {
  const plain = wordsOf(words.join(" "))
  if (!plain.some((w) => BALANCE_WORDS.has(w)) && !/\b(on|in) hand\b/.test(plain.join(" "))) return null
  const value = words.map((w) => (/^₱?0+(\.0+)?$/.test(w) ? 0 : parseAmount(w))).find((n) => n !== null)
  const other = plain.filter((w) => !BALANCE_WORDS.has(w) && !BALANCE_FILLER.has(w) && !isAmount(w) && !/^0+$/.test(w))
  if (value === undefined || !other.every((w) => ACCOUNTS.has(w))) return null
  const of = plain.some((w) => SAVE_WORDS.has(w)) ? "savings" : "cash"
  // "balance cash 2000 gcash 3500 bpi 12000": each place has its own amount, so together it's all there is.
  const amounts = words.map((w) => parseAmount(w)).filter((n) => n !== null)
  const places = new Set(plain.filter((w) => ACCOUNTS.has(w) || w === "cash" || w === "wallet"))
  if (amounts.length > 1 && amounts.length === places.size) return { kind: "balance", of, amount: amounts.reduce((n, x) => n + x, 0) }
  if (other.length) return { kind: "hint", text: ONE_BALANCE }
  return { kind: "balance", of, amount: value }
}

/** "hotel 300 usd", "ramen 1200 yen", with no amount in pesos beside it. */
export function foreignHint(words: string[]): string | null {
  const priced = words.map((w) => parseAmount(w) !== null)
  const money = words.map((w) => FOREIGN.test(w))
  // "usd 20" as well as "20 usd", but in "300 usd 17000" the second one is what it came to.
  const abroad = priced.map((is, i) => is && (money[i + 1] || (money[i - 1] && !priced[i - 2])))
  return abroad.includes(true) && priced.every((is, i) => !is || abroad[i]) ? IN_PESOS : null
}

const BUDGET_WORDS = wordSet("budget badyet limit")
const MONTHS = "january february march april may june july august september october november december".split(" ")
const BUDGET_FILLER = wordSet(`my ko the is ay a to at sa for this next per every monthly month set ${MONTHS.join(" ")}`)
/**
 * "budget 20000", "my budget is 20k", "food budget 5000": what this month may take, or one category in it. Null when the line
 * names anything else, like "budget meal 150", or an amount no month could live on.
 */
export function readBudget(words: string[], today: string, categories: Categories): Reading | null {
  const plain = wordsOf(words.join(" "))
  if (!plain.some((w) => BUDGET_WORDS.has(w))) return null
  const amount = words.map(parseAmount).find((n) => n !== null)
  if (!amount || amount < 50000) return null
  const about = plain.filter((w) => !BUDGET_WORDS.has(w) && !BUDGET_FILLER.has(w) && !isAmount(w)).join(" ")
  const category = about && categories.shown.find((c) => [about, about.replace(/y$/, "ies")].includes(wordsOf(c.name).join(" ")) || c.key === about)
  if (about ? !category : plain.includes("limit")) return null
  // Only the month after this one can be planned ahead.
  const next = shiftMonth(monthOf(today), 1)
  const month = plain.includes("next") || plain.includes(MONTHS[Number(next.slice(5)) - 1]) ? next : monthOf(today)
  return { kind: "budget", month, ...(category ? { limits: { [category.key]: amount } } : { amount }) }
}

/** A ride right after a job is as often what it cost as where it was earned: "raket grab 150". Interest from a bank came in, or was charged. */
export const eitherWay = (words: string[]) =>
  (/^(?:raket|sideline|freelance)$/.test(words[0]) && MERCHANTS.get(canonical(words[1] ?? "")) === "transport") || (words.includes("interest") && words.some((w) => ACCOUNTS.has(w)) && !listed(words))

/** Whether a note says money came in for you. */
export function isEarned(words: string[]) {
  const text = words.join(" ")
  const at = words[0] === "i" || words[0] === "just" ? 1 : 0
  const first = words[at]
  if (RECEIVED.has(first)) return !words.includes("si")
  if (WON.has(first)) return !/^won tons?\b/.test(text) && !words.includes("si")
  // "sold old phone", "phone sold". Not "sold out", and not what someone sold to you.
  if (SOLD.has(first) || SOLD.has(words.at(-1)!)) return words[at + 1] !== "out" && !words.some((w) => /^(?:ni|si|me|us|sakin|saken|akin)$/.test(w))
  // "sahod kay boss" is from the boss, and "sahod kay ate linda" is for her.
  if (words.some((w, i) => PAID_TO.has(w) && !PAYERS.has(words[i + 1]))) return false
  if (NOT_PAY.test(text) || eitherWay(words)) return false
  // A plan with an insurer is a bill too, whatever it's for: "st peter pension". The SSS pays one out.
  if (words.includes("pension") && !words.includes("sss") && listed(words) === "bills") return false
  // "rent from salary" says what paid for it. "Half from salary" is still the salary.
  const paidFrom = /^(?!(?:pera|cash|money|half|kalahati|natira|tira)(?: ko| na)* (?:from|galing)\b).+ (?:from|galing sa) (?:my |the )?(?:salary|su?weldo|sahod|bonus|pension)\b/.test(text)
  if (words.some((w) => PAY_WORDS.has(w)) && !/\bpension (?:house|haus|inn)\b/.test(text) && !paidFrom) return true
  if (NAMED_PAY.test(text) || / income$/.test(text) || (words.some((w) => ALONE.has(w)) && words.every((w) => ALONE.has(w) || BESIDE.has(w)))) return true
  // Where it was earned isn't what it bought: "raket sa kasal", "commission shopee".
  const bought = words.some((w, i) => i > 0 && KNOWN.has(canonical(w)) && !MERCHANTS.has(canonical(w)) && !/^(?:from|sa|ng|galing)$/.test(words[i - 1]))
  // "Kita" is meeting somebody too: "kita ana", "kita sa mall with friends", "kita sa jollibee".
  const met = words[0] === "kita" && (!BESIDE.has(words[1]) || words.some((w) => /^(?:kami|tayo|with|mall|sm)$/.test(w) || PERSONS.has(w)) || /^(?:food|leisure)$/.test(listed(words) ?? ""))
  // "Allowance ng kapatid" is what a brother gets.
  return INCOME_WORDS.has(words[0]) && !words.some((w, i) => w === "for" || (w === "ng" && PERSONS.has(words[i + 1]))) && !met && !bought
}

/** The money has already moved, whatever day the line goes on to name. "To be paid", "hindi pa nagbayad" and "will get paid" say it hasn't. */
export const HAPPENED =
  /^(?!.*\b(?:not|never|hindi|di|(?:ha[sv]e?|did|was|is)n['’]?t)\b).*(?<!\b(?:be|get|getting) |-)\b(?:paid|bought|received|na(?:ka)?tanggap|nagbayad|nakabayad|nabayaran|binayaran|bumili|nakabili|nabili|binili|bayad (?:ko )?na)\b/
/** When a loan comes back. */
export const DUE = /\b(?:due|until|till|hanggang)\b/

export const EARNS = /^(?:interest|tubo|dividends?)\b/

/** Who it went to: "bigay kay nanay", "sent to mama". "Nakuha kay ana" came from her, and "nov 16 to nov 30" is nobody. */
export const WENT_OUT = /^(?!.*(?:uha|awi|olekta|collect(?:ed)?|[sn]ingil|galing|from)\b).*\b(?:(?:kay|kina|(?<!\d )to) [a-z]|sent\b|gave\b|(?:bigay|binigyan) ko\b)/
/** Whether a price's words say what it was for: something on the word list, a fee or another cost, money for someone, or savings. */
export function saysWhat(piece: string): boolean {
  const words = wordsOf(piece)
  const text = words.join(" ")
  return (
    !!listed(words) ||
    PERSONS.has(words[0]) ||
    /^(?:bumili|binili|bili|bought)$/.test(words[0]) ||
    NOT_PAY.test(text) ||
    WENT_OUT.test(text) ||
    words.some((w) => FEES.has(w) || SAVE_WORDS.has(w) || w === "paluwagan")
  )
}
