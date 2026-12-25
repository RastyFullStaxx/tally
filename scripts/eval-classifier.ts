// How well does Tally guess categories? `npm run eval:classifier` answers three questions, each with its own score:
//
// 1. The word list alone, on notes it wasn't written from (HELD_OUT): what a new phone knows.
// 2. The first 100 entries of a notebook: the weeks when a wrong guess is most annoying.
// 3. The long run, once it has had time to learn someone's habits.
//
// The notebooks are seeded and synthetic, so nobody's spending belongs here. Each persona has places Tally can't know
// (the script stops if the word list learns one), filing habits that go against the list, typos, a habit that changes
// halfway, new places with made-up names, and about one entry in five is a thing it has never typed before. Every entry
// is guessed from the ones before it, the way the chip on the entry line does.
//
// Read the first score as an upper bound: the same hand wrote HELD_OUT and the word list, so they share a vocabulary that
// a stranger's notebook won't. Numbers here compare one classifier with another. They don't predict yours.
//
// Give it the path of another classifier.ts to score that one on the same notebooks, side by side.
import { pathToFileURL } from "node:url"
import { localDate } from "../src/lib/dates.ts"
import { EXPENSES, type Entry, type ExpenseId } from "../src/lib/model.ts"
import { predictCategory, trainCategoryModel, type Prediction } from "../src/lib/classifier.ts"

type ByCategory = Record<ExpenseId, string>
const split = (list: string) => list.split(",").map((s) => s.trim())

/**
 * Notes someone might type for the first time, filed by the category guide. Written before the word list was extended and
 * not changed since. Don't add a word to the list because it is missing here: then this stops measuring anything.
 */
export const HELD_OUT: ByCategory = {
  food: `lugaw with egg, adobo lunch, sinigang, tapsilog, kwek kwek, isaw 5pcs, banana cue, halo-halo, siopao, chickenjoy, burger steak, large fries, iced latte, cappuccino, spanish latte,
    wintermelon, buko juice, taho, beef pares, batchoy, unli wings, samgyup with officemates, kbbq, ramen, sushi, pancit bihon, lechon manok, pizza delivery, donuts, cake slice, ice cream,
    chips, softdrinks, coke, bottled water, mineral water, energy drink, carinderia, canteen, shawarma, siomai rice, tusok tusok, balut, turon at juice, army navy burrito, jco, mary grace,
    angels burger, tim hortons, late night snack, brunch with ana, kakanin, bibingka, mais, corndog, matcha, food court`,
  groceries: `bigas 5kg, itlog isang tray, gulay, isda, baboy 1 kilo, sibuyas at bawang, mantika, toyo suka, asukal, sardinas, pancit canton, loaf bread, gardenia, peanut butter, gatas, diaper,
    shampoo sachet, sabon, facial wash, toothpaste, deodorant, tissue, dishwashing liquid, zonrox, downy, sanitary pads, cat food, dog food 2kg, cat litter, fruits, saging, tofu, tocino,
    sm hypermarket, robinsons supermarket, waltermart, dali, osave, sari sari store, uling, trash bags, water refill, cooking oil, kamatis, malunggay`,
  transport: `pamasahe, jeep to cubao, trike pauwi, uv express, p2p bus, beep card load, joyride to bgc, indrive, gasolina, diesel, unleaded, full tank, motor gas, parking sm, easytrip, autosweep load,
    rfid, nlex toll, vulcanize, carwash, change oil, habal habal, van to tagaytay, bus ticket baguio, victory liner, taxi airport, ejeep, carousel bus, angkas pasig, lto renewal, bagong gulong`,
  bills: `kuryente, tubig bill, water bill, manila water, globe at home, gomo load, dito sim load, tnt load, postpaid plan, fiber internet, house rent, condo dues, upa sa bahay, dorm, home credit,
    sss contribution, philhealth, pag-ibig, sun life premium, credit card payment, spaylater, motor loan monthly, tuition, disney plus, youtube premium, chatgpt, canva pro, google one, hbo max,
    amortization, association dues, hulugan`,
  shopping: `tsinelas, medyas, pants, polo for work, jacket ukay, dress sa sm, bag, wallet, relo, earphones, charger, powerbank, phone case, usb cable, electric fan, kaldero, bedsheet, unan,
    notebook and pen, bond paper, school supplies, pabango, lipstick, regalo kay mama, birthday gift, ukay ukay, shein haul, temu, ikea, miniso, national bookstore, ace hardware, laptop stand,
    tumbler, payong, sinturon, h&m shirt`,
  health: `biogesic, paracetamol, gamot ni lola, neozep, antibiotics, cough syrup, vitamin c, ascorbic acid, consultation, check up fee, x-ray, blood test, laboratory, tooth extraction, pasta sa ngipin,
    braces adjustment, anytime fitness, gym membership, face mask, betadine, band aid, eye checkup, southstar drug, rose pharmacy, therapy session, derma, vaccine, haircut, gupit, barber`,
  leisure: `sine, movie tickets, karaoke with friends, videoke, inuman, red horse, san mig, wine, soju, beach trip, resort entrance, hotel booking, airbnb tagaytay, cebu pacific ticket, piso fare, arcade,
    bowling, billiards, mobile legends diamonds, genshin topup, steam sale, ps5 game, concert ticket, museum entrance, hiking fee, swimming, badminton court, basketball court rental, party,
    timezone, lotto, yosi, enchanted kingdom, escape room, gala sa bgc, outing contribution`,
  other: `donation, simbahan offering, abuloy, limos, gcash fee, bank charge, atm withdrawal fee, notaryo, nbi clearance, passport renewal, lost cash, nawalang pera, penalty, barangay clearance,
    padala sa probinsya, remittance`,
}

type Habit = [category: ExpenseId, weight: number, notes: string, change?: { from?: number; until?: number }]
type Persona = { name: string; perDay: number; habits: Habit[] }

const DAYS = 180
const DAY = 86_400_000
const COLD = 100
/** How often a persona writes something it never has before, taken from HELD_OUT. */
const ONE_OFF = 0.2
/** How often it's at a place with a made-up name, and how often that place is new. The first visit can't be guessed. */
const LOCAL = 0.12
const NEW_LOCAL = 0.35
const PESOS: Record<ExpenseId, [number, number]> = {
  food: [25, 420],
  groceries: [40, 1800],
  transport: [13, 380],
  bills: [50, 3200],
  shopping: [60, 2200],
  health: [20, 1500],
  leisure: [50, 1200],
  other: [10, 600],
}

/** Places and people only these personas know. */
const INVENTED = split("kanto brew, manang tess, kuya dodong, aling cora, kuya mar, tropang marites, aling rosa, jm corner, bahay ni becca, dado works, nanay mely, dok reyes")

const PERSONAS: Persona[] = [
  {
    name: "office worker",
    perDay: 5,
    habits: [
      ["transport", 6, "jeep, jeep work, jeep pauwi, sakay ortigas, mrt"],
      ["transport", 2, "kuya dodong, kuya dodong pauwi, trike kuya dodong"],
      ["food", 5, "manang tess, manang tess ulam, rice meal manang tess, silog, lunch"],
      ["food", 2, "kanto brew, kanto brew latte, kape"],
      ["leisure", 2, "starbucks, starbucks with ana, starbucks frappe, starbucks muna"], // coffee out is a treat to this person
      ["groceries", 2, "aling cora, aling cora itlog, aling cora sabon, aling cora kulang"],
      ["bills", 1.2, "load, meralco, converge, spotify"],
      ["shopping", 0.8, "watsons, watsons pabango, watsons sale"], // against the list
      ["health", 0.4, "dok reyes, dok reyes follow up, biogesic"],
      ["other", 1, "ambagan office, paluwagan, ambagan birthday ni ben"],
      ["health", 1, "zumba, zumba class, zumba tess", { until: 90 }],
      ["leisure", 1, "zumba, zumba class, zumba tess", { from: 90 }], // the habit that changes
    ],
  },
  {
    name: "student",
    perDay: 4,
    habits: [
      ["transport", 5, "jeep campus, ikot, sakay, trike dorm, bus uwi"],
      ["food", 5, "kuya mar, kuya mar sisig, isaw, lomi, turo turo"],
      ["food", 3, "milktea, tropang marites, tropang marites sago, fishball"],
      ["groceries", 1.5, "canton, tinapay, jm corner, jm corner noodles"],
      ["shopping", 2.5, "readings, print, print thesis, yellow pad, ballpen, highlighter"],
      ["leisure", 1.5, "valo points, ml skin, inom w/ ben, org night, inom"],
      ["bills", 0.8, "dorm, load, ambag wifi"],
      ["health", 0.4, "infirmary, bioflu"],
      ["other", 0.8, "org fee, library fine, ambag org shirt"],
    ],
  },
  {
    name: "parent",
    perDay: 6,
    habits: [
      ["groceries", 5, "palengke, gulay palengke, aling rosa, aling rosa mantika, bigas, gatas ni baby, diapers"],
      ["groceries", 1.5, "puregold, puregold kulang, 7-eleven, 7-eleven gatas"], // 7-Eleven against the list
      ["other", 3, "baon kids, baon, baon carlo"], // pocket money to this person
      ["transport", 3, "service kids, trike school, gas, service ni carlo"],
      ["food", 3, "merienda, pandesal, jollibee kids, merienda kids"],
      ["bills", 1, "meralco, maynilad, tuition carlo, gasul, yaya"],
      ["health", 1, "mercury, gamot ni lolo, pedia, pedia carlo"],
      ["other", 0.8, "simbahan, ambag pta, ninang duties"],
      ["shopping", 0.6, "uniform carlo, school supplies, sapatos carlo"],
    ],
  },
  {
    name: "freelancer",
    perDay: 4,
    habits: [
      ["groceries", 3, "cat food, litter, wet food ni mingming, dali, dali kulang"],
      ["food", 4, "foodpanda, panda chicken, grabfood, bahay ni becca, bahay ni becca ulam"],
      ["bills", 1.5, "pldt, figma, adobe, domain renewal, icloud, hosting"],
      ["leisure", 1, "netflix, steam sale, climbing, climbing with ana"], // Netflix against the list
      ["health", 1.2, "vet, vet ni mingming, gym"],
      ["transport", 3, "grab, grab client, grab pauwi, angkas"],
      ["shopping", 1.5, "shopee, lazada, shopee cable, shopee budol"],
      ["other", 0.8, "paypal fee, wise fee, conversion fee"],
    ],
  },
  {
    name: "delivery rider",
    perDay: 6,
    habits: [
      ["transport", 5, "gas, gas motor, full tank, parking, pagas"],
      ["transport", 1.5, "dado works, dado works goma, vulcanizing, change oil"],
      ["food", 6, "nanay mely, nanay mely silog, lugaw, kape, softdrinks, tubig"],
      ["groceries", 2, "ulam palengke, aling rosa, bigas, gatas, itlog"],
      ["bills", 1, "hulog motor, upa, load, sss"],
      ["other", 1.5, "padala nanay, padala, padala bunso"],
      ["leisure", 2, "yosi, yosi break, inom, pisonet"],
    ],
  },
]

const DETAILS = split("w/ ana, kay mama, ulit, 2x, sa mall, para kay ben, today, again, kanina, with carlo")

// Seeded, so every run (and every machine) replays the same notebooks.
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SYLLABLES = "ba be bo da di ga gi ka ki la li lu ma mi mo na ni no pa pe ra ri sa si so ta te ti wa ya".split(" ")
/** A place no list has: "mang rikaso", "delutima". */
function madeUp(pick: <T>(list: T[]) => T) {
  const name = Array.from({ length: pick([2, 3, 3, 4]) }, () => pick(SYLLABLES)).join("")
  return `${pick(["", "", "mang ", "ate "])}${name}`
}

/** How people actually type on a phone: mostly clean, sometimes short, misspelled or with an extra word. */
function typed(note: string, next: () => number) {
  const words = note.split(" ")
  const r = next()
  const i = Math.floor(next() * words.length)
  const w = words[i]
  if (r < 0.04 && w.length >= 6)
    words[i] = w.slice(0, 4 + Math.floor(next() * 2)) // short form: "pureg", "jolli"
  else if (r < 0.12 && w.length >= 5) {
    const at = 1 + Math.floor(next() * (w.length - 2))
    const kind = next()
    words[i] =
      kind < 0.4
        ? w.slice(0, at) + w.slice(at + 1) // a dropped letter: "jolibee"
        : kind < 0.7
          ? w.slice(0, at) + w[at + 1] + w[at] + w.slice(at + 2) // swapped: "jollbiee"
          : w.slice(0, at) + w[at] + w.slice(at) // doubled: "puregoold"
  } else if (r < 0.24) words.push(DETAILS[Math.floor(next() * DETAILS.length)])
  if (next() < 0.15) return words.join(" ").replace(/^./, (c) => c.toUpperCase())
  return words.join(" ")
}

export function notebook(persona: Persona, seed: number): Entry[] {
  const next = random(seed)
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]
  const oneOffs = EXPENSES.flatMap((category) => split(HELD_OUT[category]).map((note) => ({ category, note })))
  const start = new Date(2026, 3, 1, 12)
  const entries: Entry[] = []
  const locals: { category: ExpenseId; note: string }[] = []
  for (let day = 0; day < DAYS; day++) {
    const live = persona.habits.filter(([, , , change]) => (change?.from ?? 0) <= day && day < (change?.until ?? DAYS))
    const total = live.reduce((n, [, weight]) => n + weight, 0)
    const count = Math.max(1, Math.round(persona.perDay * (0.5 + next())))
    for (let k = 0; k < count; k++) {
      let at = next() * total
      const [category, , notes] = live.find(([, weight]) => (at -= weight) < 0) ?? live[0]
      const kind = next()
      let said = { category, note: pick(split(notes)) }
      if (kind < ONE_OFF && oneOffs.length) said = oneOffs.splice(Math.floor(next() * oneOffs.length), 1)[0]
      else if (kind > 1 - LOCAL) {
        if (!locals.length || next() < NEW_LOCAL) locals.push({ category, note: madeUp(pick) })
        said = pick(locals)
      }
      const [low, high] = PESOS[said.category]
      const createdAt = start.getTime() + day * DAY + k * 60_000
      entries.push({
        id: `${persona.name}-${entries.length}`,
        date: localDate(new Date(createdAt)),
        amount: (low + Math.floor(next() ** 2 * (high - low + 1))) * 100,
        income: false,
        note: typed(said.note, next),
        category: said.category,
        createdAt,
      })
    }
  }
  return entries
}

export type Guesser = (history: Entry[], note: string, amount: number) => Prediction

class Score {
  n = 0
  right = 0
  add(ok: boolean) {
    this.n++
    this.right += Number(ok)
  }
  toString() {
    return `${((this.right / this.n) * 100).toFixed(1)}%`
  }
}

/** The list alone, on the held-out notes; what it gets wrong comes back as "note: guess, not category". */
export function heldOut(guess: Guesser) {
  const score = new Score()
  const wrong: string[] = []
  for (const category of EXPENSES) {
    for (const note of split(HELD_OUT[category])) {
      const found = guess([], note, 15_000).category
      score.add(found === category)
      if (found !== category) wrong.push(`${note}: ${found}, not ${category}`)
    }
  }
  return { score, wrong }
}

/** Each entry is guessed from the ones before it, then joins them, like typing day by day. */
export function replay(guess: Guesser, seeds = [1, 2, 3]) {
  const scores = { cold: new Score(), later: new Score(), coldFresh: new Score(), laterFresh: new Score() }
  const people = new Map<string, Score>()
  const sources = new Map<string, Score>()
  const wrong = new Map<string, number>()
  for (const persona of PERSONAS) {
    const own = new Score()
    people.set(persona.name, own)
    for (const seed of seeds) {
      const entries = notebook(persona, seed * 7919 + persona.name.length)
      const seen = new Set<string>()
      entries.forEach((e, i) => {
        const p = guess(entries.slice(0, i), e.note, e.amount)
        const ok = p.category === e.category
        const key = e.note.toLowerCase()
        const early = i < COLD
        own.add(ok)
        ;(early ? scores.cold : scores.later).add(ok)
        if (!seen.has(key)) (early ? scores.coldFresh : scores.laterFresh).add(ok)
        seen.add(key)
        if (!sources.has(p.source)) sources.set(p.source, new Score())
        sources.get(p.source)!.add(ok)
        if (!ok) wrong.set(`${e.note}: ${p.category} (${p.source}), not ${e.category}`, (wrong.get(`${e.note}: ${p.category} (${p.source}), not ${e.category}`) ?? 0) + 1)
      })
    }
  }
  return { ...scores, people, sources, wrong }
}

/** Milliseconds to train on `count` entries: the middle of 15 runs, on notebooks laid end to end. */
export function trainingTime(train: (entries: Entry[]) => unknown, count = 6000) {
  const entries = PERSONAS.flatMap((p) => [11, 12, 13].flatMap((seed) => notebook(p, seed))).slice(0, count)
  const times = Array.from({ length: 15 }, () => {
    const from = performance.now()
    train(entries)
    return performance.now() - from
  })
  return { count: entries.length, ms: times.sort((a, b) => a - b)[7] }
}

type Classifier = { trainCategoryModel: typeof trainCategoryModel; predictCategory: typeof predictCategory }

function report(name: string, { trainCategoryModel: train, predictCategory: predict }: Classifier, verbose: boolean) {
  const guess: Guesser = (history, note, amount) => predict(train(history), note, amount)
  const list = heldOut(guess)
  const r = replay(guess)
  const time = trainingTime(train)
  console.log(`${name}
  word list alone     ${list.score} of ${list.score.n} held-out notes
  first ${COLD} entries   ${r.cold}, first-time notes ${r.coldFresh} of ${r.coldFresh.n}
  after that          ${r.later}, first-time notes ${r.laterFresh} of ${r.laterFresh.n}
  by person           ${[...r.people].map(([who, s]) => `${who} ${s}`).join(", ")}
  by source           ${[...r.sources].map(([source, s]) => `${source} ${s} of ${s.n}`).join(", ")}
  training            ${time.ms.toFixed(1)} ms for ${time.count} entries`)
  if (!verbose) return
  console.log(`  held-out notes it missed\n    ${list.wrong.join("\n    ")}`)
  console.log(
    `  most missed in the replay\n    ${[...r.wrong]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .map(([what, n]) => `${n}x ${what}`)
      .join("\n    ")}`
  )
}

if (import.meta.main ?? process.argv[1]?.endsWith("eval-classifier.ts")) {
  for (const name of INVENTED) {
    if (predictCategory(trainCategoryModel([]), name, 15_000).source !== "default") throw new Error(`"${name}" is meant to be unknown to the word list`)
  }
  const args = process.argv.slice(2)
  const other = args.find((a) => !a.startsWith("--"))
  const verbose = args.includes("--misses")
  if (other) report(other, (await import(pathToFileURL(other).href)) as Classifier, verbose)
  report("now", { trainCategoryModel, predictCategory }, verbose)
}
