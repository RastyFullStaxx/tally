// The words Tally knows before you've taught it any: places, and what things are, in English, Tagalog and the mix people
// really type. Your own entries soon outweigh them (classifier.ts). Categories follow the guide in the app: did I eat it,
// will I use it at home, did it get me somewhere, do I pay it regularly, do I keep it, was it fun, was it for my body.
import type { ExpenseId } from "./model.ts"

/** Lowercase without accents, so "Piña" and "pina" are the same word. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** A list of words to look one up in. */
export const wordSet = (text: string): ReadonlySet<string> => new Set(text.split(" "))

export const wordsOf = (note: string) =>
  fold(note)
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean)

/** Phrases by category, separated by commas. One spelling each: `canonical` finds the others, and the plurals. */
type List = Record<ExpenseId, string>

/**
 * Names of places and services, two words at most: these also name the item, so "noche buena puregold" is Puregold. Leave
 * out a name that people type more often for something else: "apple" is a fruit, "max" is someone's name.
 */
export const PLACES: List = {
  food: `jollibee, mcdonalds, kfc, chowking, mang inasal, greenwich, burger king, wendys, popeyes, shakeys, pizza hut, dominos, yellow cab, army navy, bonchon, andoks, baliwag, maxs, kenny rogers,
    tokyo tokyo, yoshinoya, sbarro, tropical hut, goldilocks, red ribbon, contis, mary grace, jco, krispy kreme, dunkin, mister donut, cinnabon, starbucks, tim hortons, zus, gong cha, chatime,
    macao imperial, tiger sugar, serenitea, happy lemon, mixue, dairy queen, potato corner, samgyupsalamat, romantic baboy, 7-eleven, ministop, family mart, lawson, foodpanda, grab food`,
  groceries: `puregold, savemore, landers, s&r, alfamart, waltermart, shopwise, rustans, dali, osave, super8, gaisano`,
  transport: `grab, angkas, joyride, move it, indrive, uber, petron, shell, caltex, seaoil, cleanfuel, mrt, lrt, pnr, autosweep, easytrip, nlex, slex, sctex, cavitex, skyway, victory liner, partas,
    dltb, jac liner, ceres, ube express, 2go, oceanjet`,
  bills: `meralco, maynilad, manila water, primewater, pldt, converge, globe, smart, dito, gomo, tnt, cignal, home credit, billease, spaylater, lazpaylater, tiktok paylater, atome, sloan, gloan, gcredit, ggives, sss, philhealth, pag-ibig, sun life,
    pru life, manulife, axa, st peter, netflix, spotify, youtube, apple music, icloud, disney plus, hbo max, prime video, crunchyroll, google one, microsoft 365, adobe, canva, figma, chatgpt, capcut, grammarly`,
  shopping: `shopee, lazada, tiktok, uniqlo, zalora, shein, temu, amazon, h&m, zara, penshoppe, nike, adidas, skechers, converse, crocs, miniso, muji, daiso, ikea, ace hardware, wilcon,
    forever 21, national bookstore, fully booked, datablitz, abenson, power mac, decathlon`,
  health: `mercury, watsons, southstar, generika, tgp, maxicare, medicard`,
  leisure: `steam, playstation, nintendo, valorant, mobile legends, genshin, roblox, airbnb, agoda, klook, booking.com, reddoorz, cebu pacific, airasia, timezone, enchanted kingdom, red horse,
    san miguel, tanduay, emperador, ginebra, marlboro`,
  other: `palawan express, cebuana, mlhuillier, lbc, j&t, lalamove`,
}

/** Food nobody counts by the dozen, and what's done for your body, which nobody counts at all: 25 before one of these is a price. */
const MEALS = "food, meal, lunch, dinner, breakfast, brunch, almusal, tanghalian, hapunan, merienda, snack, baon, ulam, coffee, kape"
const CARE = `doctor, doktor, dr, dra, clinic, klinika, hospital, ospital, check up, consultation, medical, pedia, derma, dermatologist, therapy, therapist, psychiatrist, counseling, dentist, dental, tooth extraction, bunot,
    pasta sa ngipin, teeth cleaning, root canal, x-ray, ultrasound, laboratory, lab, lab test, blood test, swab test, vaccine, bakuna, flu shot, anti rabies, vet, veterinary, eye exam, gym, workout, fitness, yoga, pilates,
    zumba, haircut, gupit, pagupit, barber, barbershop, salon, parlor, rebond, hair color, hair treatment, manicure, pedicure, mani pedi, spa, massage, masahe, hilot, facial, eyelash`

/**
 * What things are. Where the guide leaves room: a haircut, a salon or a massage is Health, being for your body; a laundry
 * shop is Bills, a chore paid for week after week, while the soap is Groceries; flights are Leisure, as part of a trip;
 * cooking gas is Bills, like the electricity it stands in for.
 */
export const THINGS: List = {
  food: `${MEALS}, take out, dine in, eat out, dining, buffet, kain, kainan, food trip, drive thru, restaurant, resto, cafe, carinderia, canteen, cafeteria, turo turo, jollijeep, bakery, panaderya, latte, americano, cappuccino, espresso, mocha,
    frappe, cold brew, matcha, tea, milk tea, boba, wintermelon, smoothie, shake, juice, buko, sago, gulaman, samalamig, softdrinks, soda, coke, royal, mountain dew, gatorade, sting, energy drink,
    c2, yakult, bottled water, mineral water, adobo, sinigang, tinola, kare kare, kaldereta, menudo, bulalo, nilaga, sisig, lechon, lechon manok, bicol express, laing, pinakbet, dinuguan, tokwat baboy, inasal,
    inihaw, ihaw, liempo, barbeque, tapa, silog, tapsilog, longsilog, tosilog, sinangag, garlic rice, extra rice, unli rice, kanin, lugaw, goto, arroz caldo, champorado, pares, mami, lomi, batchoy,
    pancit, bihon, palabok, spaghetti, sopas, chicken, chickenjoy, wings, burger, cheeseburger, fries, pizza, pasta, carbonara, lasagna, sandwich, hotdog, steak, salad, soup, seafood, ramen, sushi,
    tempura, takoyaki, katsu, gyudon, kbbq, samgyupsal, hotpot, shabu shabu, dimsum, dumpling, gyoza, beef noodles, chicken noodles, burrito, taco, nachos, kebab, shawarma, curry, fishball, kikiam,
    squidball, kwek kwek, tokneneng, isaw, tusok tusok, balut, chicharon, siomai, siopao, taho, turon, saba, banana cue, kamote cue, maruya, mais, corndog, halo halo, ice cream, yogurt, chips, piattos, chippy, skyflakes, popcorn,
    mani, candy, ice candy, chocolate, cookie, biscuit, cracker, bread, tinapay, pandesal, ensaymada, pan de coco, hopia, croissant, waffle, pancake, cake, cupcake, brownies, pastry, pie, donut, dessert, puto,
    kutsinta, bibingka, suman, kakanin, biko, leche flan`,
  groceries: `grocery, groceries, supermarket, hypermarket, market, palengke, sari sari, tindahan, minimart, noche buena, rice, bigas, egg, itlog, meat, karne, baboy, pork, beef, baka, manok,
    whole chicken, giniling, porkchop, fish, isda, bangus, tilapia, galunggong, tuyo, daing, tinapa, hipon, shrimp, pusit, gulay, vegetable, veggies, kangkong, pechay, repolyo, cabbage, lettuce,
    talong, ampalaya, sitaw, kalabasa, malunggay, kamatis, tomato, sibuyas, onion, bawang, garlic, luya, patatas, potato, carrot, kamote, sili, calamansi, prutas, fruit, saging, banana, mangga,
    mango, apple, orange, grapes, pakwan, watermelon, papaya, pinya, lansones, cooking oil, olive oil, mantika, asin, salt, asukal, sugar, paminta, toyo, soy sauce, suka, vinegar, patis, bagoong, ketchup,
    mayonnaise, oyster sauce, magic sarap, sinigang mix, gata, flour, butter, margarine, cheese, keso, milk, gatas, cereal, oatmeal, oats, milo, coffee beans, nescafe, loaf bread, gardenia, palaman,
    nutella, canned goods, de lata, sardines, sardinas, tuna, spam, ham, bacon, tocino, longganisa, tofu, tokwa, noodles, pancit canton, canton, lucky me, water refill, refilling station,
    gallon water, distilled water, purified water, yelo, condiments, toiletries, soap, sabon, body wash, shampoo, conditioner, toothpaste, colgate, toothbrush, mouthwash, deodorant, facial wash,
    face wash, skincare, sunscreen, moisturizer, lotion, napkin, sanitary pad, diaper, pampers, wipes, tissue, toilet paper, paper towel, cotton, razor, shaver, hand sanitizer, rubbing alcohol,
    isopropyl alcohol, detergent, fabcon, downy, bleach, zonrox, dishwashing, sponge, garbage bag, trash bag, insecticide, baygon, katol, air freshener, lysol, cleaning supplies, uling, charcoal,
    kandila, candle, pet food, cat food, dog food, wet food, litter, cat treat`,
  transport: `transport, transportation, transpo, jeep, jeepney, tricycle, trike, pedicab, habal habal, bus, minibus, carousel, van, uv express, uv, taxi, cab, grab car, grab bike, train, tren, ferry, bangka, roro, pamasahe, fare,
    commute, sakay, byahe, ride, carpool, shuttle, school service, terminal fee, p2p, beep, gas, gasolina, gasoline, fuel, diesel, unleaded, full tank, pagas, parking, toll, rfid,
    car wash, change oil, oil change, engine oil, brake pad, motor oil, airport, tire, gulong, goma, vulcanize, talyer, mechanic, mekaniko, car repair, motor repair, car maintenance, tune up, car battery, lto, car registration,
    motor registration, drivers license`,
  bills: `bill, utilities, electric, electricity, kuryente, water, tubig, water bill, internet, wifi, fiber, broadband, cable tv, load, data, phone bill, postpaid, prepaid, phone plan, lpg, gasul, rent, renta, upa,
    apartment, condo, dorm, dormitory, boarding house, bedspace, dues, hoa, amortization, mortgage, loan, hulugan, hulog, installment, credit card, insurance, tax, tuition,
    school fee, enrollment, subscription, annual fee, membership fee, pension plan, streaming, cloud storage, hosting, domain, laundry, laundromat, labada, labandera, yaya, kasambahay, katulong, maid`,
  shopping: `clothes, clothing, damit, shirt, t-shirt, blouse, polo, pants, jeans, shorts, skirt, dress, jacket, hoodie, sweater, uniform, sock, medyas, underwear, panty, bra, brief, boxers, pajama,
    swimsuit, shoes, sapatos, sneaker, sandals, tsinelas, slipper, heels, boots, bag, backpack, wallet, pitaka, belt, sinturon, cap, sumbrero, hat, relo, watch, jewelry, earring, hikaw, ring, necklace, kwintas, bracelet,
    shades, sunglasses, umbrella, payong, kapote, raincoat, helmet, bike, gadget, phone, cellphone, iphone, screen protector, tempered glass, charger, powerbank, cable, usb, earphone, headphone,
    headset, earbud, airpod, speaker, laptop, computer, pc, keyboard, mouse, monitor, printer, ink, tablet, ipad, camera, sd card, flash drive, hard drive, extension cord, battery, batteries,
    furniture, appliance, tv, electric fan, aircon, rice cooker, air fryer, kettle, gas stove, gas range, kalan, refrigerator, washing machine, blender, kaldero, kawali, plato, baso, kutsara, lunch box,
    tupperware, tumbler, water bottle, mug, bedsheet, kumot, blanket, unan, pillow, mattress, towel, tuwalya, curtain, shelf, table, chair, upuan, lamp, bulb, walis, broom, dustpan, mop, balde, trash can, hanger, organizer, storage box, cutting board, chopping board, pan, pot, knife, kutsilyo, scissors, gunting, tape, mirror, salamin, clock, rug, carpet, vase, frame, cabinet, desk, paint, pintura, tools, screwdriver, hammer, nails, pako, padlock, phone case, case,
    hardware, plant, halaman, school supplies, office supplies, notebook, ballpen, pen, lapis, pencil, yellow pad, bond paper, folder, envelope, highlighter, marker, glue, art materials, book,
    planner, calculator, print, printing, photocopy, xerox, laminate, sticker, gift, regalo, birthday gift, gift card, wrapper, pasalubong, flower, bulaklak, toy, laruan, souvenir, makeup, cosmetics,
    lipstick, nail polish, perfume, pabango, cologne, mall, sm, robinsons, department store, ukay ukay, ukay, thrift, divisoria, bazaar, budol, online shopping, online order, parcel, shipping`,
  health: `${CARE}, health, medicine, medication, meds, gamot, pharmacy, botika, drugstore, braces, retainer, vitamin, multivitamin, supplement, ascorbic, whey, protein powder, biogesic, paracetamol, neozep, bioflu, tempra,
    alaxan, medicol, ibuprofen, advil, mefenamic, amoxicillin, loperamide, cetirizine, solmux, lagundi, antibiotic, losartan, metformin, insulin, gaviscon, inhaler, cough syrup, eye drops, ointment, betadine, salonpas,
    vicks, bandage, band-aid, first aid, mask, thermometer, pills, condom, pregnancy test, optical, eyeglasses, contact lens`,
  leisure: `leisure, entertainment, movie, cinema, sine, theater, concert, gig, festival, party, birthday, date night, gala, lakwatsa, hangout, tambay, picnic, bar, pub, beer, san mig, wine, vodka, whiskey, gin, rum, soju,
    alak, inom, inuman, pulutan, cocktail, drinks, karaoke, videoke, ktv, photobooth, ticket, game, gaming, computer shop, comshop, pisonet, diamonds, battle pass, robux, ps4, ps5, console, lego, kpop, manga, comics, anime,
    arcade, bowling, billiards, swimming, pool, resort, cottage, beach, outing, staycation, vacation, bakasyon, trip, travel, tour, hotel, flight, airfare, piso fare, travel tax, entrance, museum, zoo, theme park, amusement park, hiking, camping, surfing, diving, island hopping, hobby, guitar, painting, badminton, basketball, volleyball, pickleball, court rental,
    fun run, climbing, dance class, escape room, perya, lotto, bingo, casino, sabong, sugal, yosi, sigarilyo, cigarette, vape`,
  other: `donation, abuloy, limos, offering, simbahan, church, charity, ambag, ambagan, tip, padala, remittance, money transfer, bank fee, charge, service fee, gcash fee,
    transfer fee, atm fee, transaction fee, withdrawal fee, penalty, multa, lost, lost wallet, nawala, nawalang pera, nanakaw, notary, notaryo, nbi, police clearance, barangay clearance, cedula, psa, passport,
    courier, funeral, lamay, labor, plumber, tubero, electrician, miscellaneous, misc`,
}

/** Other names and common misspellings, under the list's own spelling. Joined, split and hyphenated ones need no line. */
const OTHER_NAMES: Record<string, string> = {
  watsons: "watson",
  jollibee: "jolibee, jollibe, jollybee, jabee",
  mcdonalds: "mcdo, mcdonald, macdo, mcd",
  starbucks: "sbux, starbs, starbuck",
  "7-eleven": "711, seven eleven, seven 11",
  foodpanda: "panda",
  "s&r": "snr",
  mrt: "mrt3",
  lrt: "lrt1, lrt2",
  meralco: "meralko",
  "pag-ibig": "hdmf",
  chatgpt: "gpt",
  "disney plus": "disney",
  "hbo max": "hbo",
  shopee: "shoppee, shoppe",
  lazada: "laz, lzd",
  uniqlo: "uniclo",
  "h&m": "hnm, h and m",
  "national bookstore": "nbs",
  "mobile legends": "mlbb",
  merienda: "meryenda, miryenda",
  "mineral water": "mineral",
  palengke: "namalengke, mamalengke, pamamalengke, pinamalengke",
  carinderia: "karinderya, karinderia",
  barbeque: "bbq, barbecue",
  samgyupsal: "samgyup, samgyeopsal, samgyeop",
  chicharon: "tsitsaron, chicharron",
  coffee: "cofee, coffe",
  restaurant: "resturant, restaurent, restau",
  groceries: "grocries, groceris",
  tricycle: "traysikel, trycicle, tricyle",
  jeepney: "dyip, jip",
  pamasahe: "pamasahi",
  "habal habal": "habal",
  vulcanize: "vulcanizing",
  "car registration": "lto registration",
  "drivers license": "lto license",
  electricity: "electricty",
  subscription: "subs",
  apartment: "apt",
  medicine: "medicin",
  birthday: "bday",
  "computer shop": "compshop",
  "credit card": "cc",
  kain: "kumain, kinain, kakain",
  inom: "uminom",
  sakay: "sumakay",
  load: "paload",
  laundry: "palaundry, palaba, laba",
  print: "paprint",
}

/** The same thing in two languages. A search for one finds the other, and a bill called one is paid by the other. */
const SAME = [
  "rent renta upa",
  "electricity electric kuryente meralco",
  "water tubig",
  "installment hulugan hulog",
  "coffee kape",
  "lunch tanghalian",
  "dinner hapunan",
  "breakfast almusal",
  "snack merienda",
  "bread tinapay",
  "rice bigas",
  "egg itlog",
  "fish isda",
  "chicken manok",
  "meat karne",
  "vegetable veggies gulay",
  "fruit prutas",
  "milk gatas",
  "market palengke",
  "fare pamasahe",
  "gas gasolina gasoline",
  "medicine gamot",
  "haircut gupit",
  "clothes damit",
  "shoes sapatos",
  "gift regalo",
  "church simbahan",
  "salary sweldo suweldo sahod",
]

const toMap = (list: List) => {
  const map = new Map<string, ExpenseId>()
  for (const [category, phrases] of Object.entries(list) as [ExpenseId, string][]) for (const p of phrases.split(",")) map.set(p.trim(), category)
  return map
}

/** Every other name with the one the list uses: "mcdo" with "mcdonalds". */
export const ALIASES: ReadonlyMap<string, string> = new Map(Object.entries(OTHER_NAMES).flatMap(([name, others]) => others.split(",").map((o): [string, string] => [o.trim(), name])))

/** The same words with each other name of theirs, so looking up "mcdo" needs no second step. */
const withAliases = (map: Map<string, ExpenseId>) => {
  for (const [other, name] of ALIASES) if (map.has(name)) map.set(other, map.get(name)!)
  return map
}

/** What a number under a hundred before it can't be counting. */
export const UNCOUNTED: ReadonlySet<string> = new Set(`${MEALS}, ${CARE}`.split(/,\s+/))
export const MERCHANTS: ReadonlyMap<string, ExpenseId> = withAliases(toMap(PLACES))
export const KNOWN: ReadonlyMap<string, ExpenseId> = new Map([...withAliases(toMap(THINGS)), ...MERCHANTS])

/** Where people buy anything at all: repeats there are never one bill. */
export const MARKETS: ReadonlySet<string> = new Set(["shopee", "lazada", "tiktok", "temu", "amazon", "sm", "robinsons", "mall"])

/** Where your own money sits. Moving it between these isn't spending, and none of them is a person. */
export const ACCOUNTS: ReadonlySet<string> = new Set(
  "gcash maya paymaya grabpay shopeepay coins bank bangko bpi bdo metrobank unionbank landbank rcbc pnb gotyme seabank maribank cimb tonik card atm account".split(" ")
)

/** People join, split and hyphenate the same words ("milktea", "milk-tea"), and phones turn ' into ’: all one spelling here. */
export const squash = (phrase: string) => phrase.replace(/[\s'’./-]+/g, "")

/** Every known name and phrase, squashed, with the list's own spelling of it. */
export const SPELLINGS: ReadonlyMap<string, string> = new Map([...KNOWN.keys()].map((phrase) => [squash(phrase), ALIASES.get(phrase) ?? phrase]))

/** The list's own spelling of a folded word or phrase: "7/11", "711" and "seven eleven" are all "7-eleven". Others stay as typed. */
export function canonical(phrase: string): string {
  const key = squash(phrase)
  const found = SPELLINGS.get(key)
  if (found || key.length < 4) return found ?? phrase
  // A plural: "eggs", "burgers", "sandwiches".
  const one = key.endsWith("s") ? (SPELLINGS.get(key.slice(0, -1)) ?? (key.endsWith("es") ? SPELLINGS.get(key.slice(0, -2)) : undefined)) : undefined
  // Tagalog makes a verb of any noun: "nagpaload" is to buy load, "nagkape" and "nag-grab" are what they look like, and
  // "pagkain" is what's eaten. "Pa-" and "pang-" need their hyphen: "paring jun" isn't a ring.
  return one ?? (/^[nmp]ag./.test(key) ? (SPELLINGS.get(key.replace(/^[nmp]agpa/, "")) ?? SPELLINGS.get(key.slice(3))) : SPELLINGS.get(squash(phrase.replace(/^pa(?:ng)?-/, "")))) ?? phrase
}

/** The longest phrase Tally knows among these words, in the list's spelling. */
export function thingIn(words: string[]): string {
  for (const n of [3, 2, 1]) {
    for (let i = 0; i + n <= words.length; i++) {
      const name = canonical(words.slice(i, i + n).join(" "))
      if (KNOWN.has(name)) return name
    }
  }
  return ""
}
/** The category of the thing these words name. */
export const listed = (words: string[]): ExpenseId | undefined => KNOWN.get(thingIn(words))
/** The built-in guess: what the word list says, else Other. */
export const keywordCategory = (note: string): ExpenseId => listed(wordsOf(note)) ?? "other"

/** Each name with all the others for the same thing: the rows of SAME, and the other spellings of every name. */
const ALIKE: ReadonlyMap<string, readonly string[]> = (() => {
  const others = new Map<string, string[]>()
  for (const [other, name] of ALIASES) others.set(name, [...(others.get(name) ?? [name]), other])
  const all = new Map<string, readonly string[]>(others)
  for (const row of SAME) {
    const names = row.split(" ").flatMap((name) => others.get(name) ?? [name])
    for (const name of names) all.set(name, names)
  }
  return all
})()

/** Everything a folded word is also called, the same list whichever of them is asked about: "kape" and "coffee" both give both. */
export function alsoCalled(word: string): readonly string[] {
  const name = canonical(word)
  return ALIKE.get(name) ?? [name]
}
