// The word list: every phrase findable, none in two categories, and the many ways people spell one name.
process.env.TZ = "Asia/Manila"

import assert from "node:assert/strict"
import test from "node:test"
import { itemKeys, itemName } from "../src/lib/items.ts"
import { isExpenseId } from "../src/lib/model.ts"
import { ALIASES, KNOWN, MARKETS, MERCHANTS, PLACES, SPELLINGS, THINGS, alsoCalled, canonical, fold, squash, wordsOf } from "../src/lib/words.ts"

const phrases = (list: Record<string, string>) => Object.entries(list).flatMap(([category, text]) => text.split(",").map((p) => ({ category, phrase: p.trim() })))
const places = phrases(PLACES)
const all = [...places, ...phrases(THINGS)]

test("a phrase is listed once, however it's spelled", () => {
  const seen = new Map<string, string>()
  for (const { category, phrase } of all) {
    const key = squash(phrase)
    assert.equal(seen.get(key), undefined, `"${phrase}" is in ${category} and ${seen.get(key)}`)
    seen.set(key, category)
  }
})

test("every phrase can be found: folded, no stray punctuation, three words at most, in a real category", () => {
  for (const { category, phrase } of all) {
    assert.ok(isExpenseId(category))
    assert.equal(wordsOf(phrase).join(" "), phrase, "written the way a note is read")
    assert.ok(phrase.split(" ").length <= 3, phrase)
    assert.equal(KNOWN.get(phrase), category, phrase)
    assert.equal(canonical(phrase), phrase, "already the list's own spelling")
  }
})

test("a place fits the pairs items look for, and isn't a longer form of another in its category", () => {
  const listed = new Map(places.map((p) => [p.phrase, p.category]))
  for (const { category, phrase } of places) {
    const [first, ...rest] = phrase.split(" ")
    assert.ok(rest.length <= 1, phrase)
    if (rest.length) assert.notEqual(listed.get(first), category, `"${phrase}" would split the item "${first}"`)
  }
})

test("another name leads to a listed one and shares its category", () => {
  const listed = new Set(all.map((p) => p.phrase))
  for (const [other, name] of ALIASES) {
    assert.ok(listed.has(name), `${other}: ${name} isn't listed`)
    assert.ok(!listed.has(other), `${other} is listed and another name`)
    assert.equal(KNOWN.get(other), KNOWN.get(name))
    assert.equal(canonical(other), name)
  }
  assert.ok(MERCHANTS.has("mcdo"), "other names of places still name the item")
  assert.equal(SPELLINGS.get(squash("mcdo")), "mcdonalds")
})

test("one name, many spellings", () => {
  const same: Record<string, string[]> = {
    "7-eleven": ["7-Eleven", "7 eleven", "7eleven", "711", "7/11", "7-11", "seven eleven"],
    mcdonalds: ["McDonald's", "McDonald’s", "mcdo", "mcdonald"],
    jollibee: ["Jolibee", "JOLLIBEE"],
    starbucks: ["sbux", "Starbucks"],
    "milk tea": ["milktea", "milk-tea", "Milk Tea"],
    "ukay ukay": ["ukay-ukay", "ukayukay"],
    "pag-ibig": ["pagibig", "pag ibig"],
    "grab food": ["grabfood", "GrabFood"],
    burger: ["burgers"],
    sandwich: ["sandwiches"],
    pinya: ["pinya", "Piñya"],
    load: ["nagpaload", "magpaload", "paload"],
    grab: ["nag-grab", "naggrab", "mag grab"],
    pasta: ["nagpasta"],
    kain: ["pagkain"],
    xerox: ["pa-xerox", "nagpa-xerox"],
    grocery: ["pang-grocery"],
    laundry: ["palaundry", "palaba"],
  }
  for (const [name, ways] of Object.entries(same)) for (const way of ways) assert.equal(canonical(fold(way)), name, way)
})

test("words that aren't on the list, and short ones ending in s, stay as they are", () => {
  for (const word of ["bus", "gas", "sss", "zzqx", "manang tess", "", "150", "magnum", "magazine", "nagoya", "mag", "paring", "pagod"]) assert.equal(canonical(word), word)
})

test("all the names of one thing lead to the same list", () => {
  for (const [a, b] of [
    ["kape", "coffee"],
    ["renta", "upa"],
    ["mcdo", "mcdonalds"],
    ["Meralco", "kuryente"],
    ["nagkape", "coffees"],
  ])
    assert.deepEqual(alsoCalled(fold(a)), alsoCalled(fold(b)), `${a} and ${b}`)
  assert.deepEqual(alsoCalled("zzqx"), ["zzqx"])
  assert.ok(!alsoCalled("coffee").includes("tea"))
})

test("the guide's fine lines", () => {
  const filed: Record<string, string> = {
    "bottled water": "food",
    "mineral water": "food",
    "water bill": "bills",
    "ice cream": "food",
    "dog food": "groceries",
    "cat food": "groceries",
    shampoo: "groceries",
    haircut: "health",
    laundry: "bills",
    labandera: "bills",
    saba: "food",
    flight: "leisure",
    fare: "transport",
    netflix: "bills",
    regalo: "shopping",
    donation: "other",
  }
  for (const [phrase, category] of Object.entries(filed)) assert.equal(KNOWN.get(phrase), category, phrase)
  for (const market of MARKETS) assert.ok(KNOWN.has(market), market)
})

test("places name the item, and things don't", () => {
  const item = (note: string) => itemKeys([{ note, category: "groceries" }])[0]
  assert.equal(item("noche buena puregold"), "puregold")
  assert.equal(item("grab food dinner"), "grab food", "the longer name first")
  assert.equal(item("dog food sako"), "dog food sako")
  assert.deepEqual([item("mcdo"), item("mcdonalds"), item("7/11 snack"), item("711")], ["mcdonalds", "mcdonalds", "7-eleven", "7-eleven"], "one place, however it's spelled")
  assert.equal(item("sm gifts for family"), "sm gifts for family", "a mall sells everything, so it names nothing")
})

test("a name is shown the way people write it, and one typed another way stays as it was", () => {
  const names = {
    grab: "Grab",
    mrt: "MRT",
    "sm gifts for family": "SM gifts for family",
    "mang inasal": "Mang Inasal",
    mcdonalds: "McDonald's",
    "7-eleven": "7-Eleven",
    "s&r": "S&R",
    "phone plan": "Phone plan",
    "iphone case": "iPhone case",
    "Sm Mall": "Sm Mall",
    "": "",
  }
  for (const [item, name] of Object.entries(names)) assert.equal(itemName(item), name)
})
