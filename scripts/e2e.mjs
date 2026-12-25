// The main flows in a real browser at iPhone size: `npm run e2e` after `npm run build`. It serves dist/ and uses the app the
// way a person does, storage and all. Playwright isn't a dependency, so `npm ci` stays light: install it once with
// `npm i --no-save playwright && npx playwright install chromium webkit`. Pass webkit to run it on Safari's engine, and
// set CHROME to use a browser that's already there. PORT moves it when 4179 is taken.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { preview } from "vite"

let playwright
try {
  playwright = await import("playwright").catch(() => createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright"))
} catch {
  console.error("Playwright isn't installed. Run: npm i --no-save playwright && npx playwright install chromium webkit")
  process.exit(1)
}
const engine = process.argv[2] === "webkit" ? "webkit" : "chromium"
const PORT = Number(process.env.PORT ?? 4179)
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" })
const url = `http://localhost:${PORT}/`
const browser = await playwright[engine].launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
const NOW = "2026-12-10T10:30:00+08:00"
const failures = []

/** Each flow gets a fresh phone: its own storage, with the first-launch help already seen unless asked for. */
async function flow(name, seed, run, { first = false } = {}) {
  const { defaultBrowserType: _, ...iphone } = playwright.devices["iPhone 13"]
  const context = await browser.newContext({ ...iphone, timezoneId: "Asia/Manila", serviceWorkers: "block", acceptDownloads: true })
  await context.clock.setFixedTime(new Date(NOW))
  await context.addInitScript(
    ([data, skip]) => {
      if (localStorage.getItem("e2e")) return
      localStorage.setItem("e2e", "1")
      if (skip) localStorage.setItem("tally:help-seen", "1")
      localStorage.setItem("tally:snoozed", JSON.stringify({ backup: 9e15, tab: 9e15 }))
      if (data) localStorage.setItem("tally:v1", JSON.stringify(data))
    },
    [seed, !first]
  )
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  try {
    await page.goto(url)
    await run(page, context)
    assert.deepEqual(errors, [], "no errors in the page")
    console.log(`ok   ${name}`)
  } catch (error) {
    failures.push(name)
    console.log(`FAIL ${name}\n     ${String(error.stack).split("\n").slice(0, 4).join("\n     ")}`)
  } finally {
    await context.close()
  }
}

// Saving happens just after the screen paints, so give it a moment before reading storage.
const stored = async (page) => {
  await page.waitForTimeout(250)
  return page.evaluate(() => JSON.parse(localStorage.getItem("tally:v1") ?? '{"entries":[]}'))
}
const line = (page) => page.getByRole("textbox", { name: /New entry/ })
const type = async (page, text) => {
  await line(page).fill(text)
  await line(page).press("Enter")
}
const tab = (page, name) => page.getByRole("navigation", { name: "Screens" }).getByRole("button", { name }).click()
const notice = (page) => page.getByRole("status").locator("div").first()
const sheet = (page) => page.getByRole("dialog")
const entry = (id, date, pesos, note, extra = {}) => ({ id, date, amount: pesos * 100, income: false, note, category: "food", createdAt: Date.parse(`${date}T04:00:00Z`), ...extra })
const day = (n) => `2026-12-${String(n).padStart(2, "0")}`
const coffees = { budget: 0, entries: [120, 130, 110, 120, 150].map((p, i) => entry(`c${i}`, day(i + 2), p, "coffee")) }

await flow("two prices on one line are saved as two entries, and Undo takes both back", null, async (page) => {
  await line(page).fill("lunch 150, coffee 90")
  await page.getByText("2 entries").waitFor()
  await line(page).press("Enter")
  assert.deepEqual(
    (await stored(page)).entries.map((e) => [e.note, e.amount]),
    [
      ["lunch", 15000],
      ["coffee", 9000],
    ]
  )
  await page.getByRole("button", { name: "Undo" }).click()
  assert.equal((await stored(page)).entries.length, 0)
})

await flow("typing a line saves it, and it's there after a restart", null, async (page) => {
  await type(page, "jollibee 245")
  await page.getByRole("listitem").getByText("jollibee").waitFor()
  const [e] = (await stored(page)).entries
  assert.deepEqual([e.note, e.amount, e.category, e.date], ["jollibee", 24500, "food", "2026-12-10"])
  await page.reload()
  await page.getByRole("listitem").getByText("jollibee").waitFor()
})

await flow("the first launch shows how it works, once", null, async (page) => {
  await sheet(page).getByText("Type it like a note").waitFor()
  await sheet(page).getByRole("button", { name: "Start writing" }).click()
  await sheet(page).waitFor({ state: "detached" })
  await page.reload()
  await page.waitForTimeout(600)
  assert.equal(await sheet(page).count(), 0)
}, { first: true }) // prettier-ignore

await flow("a wiped first copy comes back from the second one", coffees, async (page) => {
  await type(page, "taho 50")
  await stored(page)
  await page.evaluate(() => localStorage.removeItem("tally:v1"))
  await page.reload()
  await page.getByText(/brought back 6 entries/).waitFor()
  assert.equal((await stored(page)).entries.length, 6)
})

await flow("an unreadable first copy is set aside, never overwritten, and the second one takes over", coffees, async (page) => {
  await type(page, "taho 50")
  await stored(page)
  await page.evaluate(() => localStorage.setItem("tally:v1", '{"entries":[{"id":'))
  await page.reload()
  await page.getByText(/brought back 6 entries/).waitFor()
  const aside = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("tally:corrupt:"))
      .map((k) => localStorage.getItem(k))
  )
  assert.deepEqual(aside, ['{"entries":[{"id":'])
})

await flow("two tabs never erase each other's entries", coffees, async (page, context) => {
  const other = await context.newPage()
  await other.goto(url)
  await type(page, "taho 50")
  await type(other, "isaw 20")
  await type(page, "fishball 30")
  await page.waitForTimeout(400)
  const notes = (await stored(page)).entries.map((e) => e.note)
  for (const n of ["taho", "isaw", "fishball"]) assert.ok(notes.includes(n), `${n} is missing from ${notes}`)
})

await flow("an amount far off its usual asks about a typo, and Fix opens it", coffees, async (page) => {
  await type(page, "coffee 1200")
  await notice(page)
    .getByText(/10× the usual .* An extra zero\?/)
    .waitFor()
  await page.getByRole("button", { name: "Fix" }).click()
  assert.equal(await sheet(page).getByLabel("Amount in pesos").inputValue(), "1,200")
})

await flow("delete, then Undo puts the entry back, and it stays back", coffees, async (page) => {
  await type(page, "taho 50")
  await page.getByRole("listitem").getByText("taho").click()
  await sheet(page).getByRole("button", { name: "Delete" }).click()
  await page.getByRole("button", { name: "Undo" }).click()
  await page.reload()
  await page.getByRole("listitem").getByText("taho").waitFor()
})

await flow("one receipt over two categories, typed and then edited", null, async (page) => {
  await type(page, "puregold 2000: food 1500, health 500")
  await page.getByText("Food ₱1,500, Health ₱500").waitFor()
  await page.getByRole("listitem").getByText("puregold").click()
  await sheet(page).getByLabel("Amount for Health").fill("800")
  await sheet(page).getByText("₱1,200").waitFor()
  await sheet(page).getByLabel("Amount for Health").fill("2100")
  await sheet(page)
    .getByText(/₱100 more than ₱2,000/)
    .waitFor()
  assert.ok(await sheet(page).getByRole("button", { name: "Save" }).isDisabled())
  await sheet(page).getByLabel("Amount for Health").fill("800")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  const [e] = (await stored(page)).entries
  assert.deepEqual([e.category, e.parts], ["food", [{ category: "health", amount: 80000 }]])
})

await flow("a shared bill counts your share, and getting it back isn't income", null, async (page) => {
  await type(page, "dinner 1200 split with ana, ben")
  await page.getByText("Your share of ₱1,200, with Ana, Ben").waitFor()
  await tab(page, "Budget")
  await page.getByText("₱800 to get back").waitFor()
  await page.getByRole("button", { name: /Ana.*owes you/ }).click()
  await sheet(page).getByRole("button", { name: "Got it back" }).click()
  await notice(page).getByText("All settled with Ana.").waitFor()
  await page.getByText("₱400 to get back").waitFor()
  const back = (await stored(page)).entries.at(-1)
  assert.deepEqual([back.income, back.people], [true, [{ name: "Ana", amount: 40000 }]])
})

const november = { budget: 1000000, entries: [entry("n", "2026-11-10", 8000, "rent share", { category: "bills" }), entry("d", day(2), 500, "lunch")] }
await flow("what was left in November carries over, on its own line", november, async (page) => {
  await tab(page, "Budget")
  await page.getByText("November closed ₱2,000 under").waitFor()
  await page.getByRole("button", { name: "Carry it over" }).click()
  await page.getByText("+ ₱2,000 from November").waitFor()
  await page.getByText("₱11,500", { exact: true }).waitFor()
  await page.getByRole("button", { name: "Do it every month" }).click()
  assert.deepEqual((await stored(page)).carry, { auto: true, months: { "2026-12": "carry" } })
})

await flow("a budget split into limits can't pass its total, and leaves last month's alone", november, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await sheet(page).getByRole("button", { name: "Add a limit" }).click()
  await sheet(page).getByLabel("Limit for Food").fill("12000")
  await sheet(page)
    .getByText(/₱2,000 more than the budget/)
    .waitFor()
  await sheet(page).getByLabel("Limit for Food").fill("3000")
  await sheet(page).getByLabel("Budget for the month in pesos").fill("9000")
  await sheet(page).getByText("Everything else shares ₱6,000.").waitFor()
  await sheet(page).getByRole("button", { name: "Save" }).click()
  await page.getByText("Everything else", { exact: true }).waitFor()
  await page.getByRole("button", { name: "Previous month" }).click()
  await page.getByText("of ₱10,000").waitFor()
})

await flow(
  "search: words, a typo, a month and an amount",
  { budget: 0, entries: [...coffees.entries, entry("g", "2026-11-20", 186, "grab to office", { category: "transport" }), entry("j", "2026-10-03", 245, "Jollibee")] },
  async (page) => {
    await page.getByRole("button", { name: "Search", exact: true }).click()
    const box = page.getByRole("searchbox")
    await box.fill("coffee")
    await sheet(page)
      .getByText(/5 entries, ₱630 spent/)
      .waitFor()
    await box.fill("jolibee")
    await sheet(page)
      .getByText(/Showing jollibee/)
      .waitFor()
    await box.fill("last month")
    await sheet(page).getByText("grab to office").waitFor()
    await box.fill("xylophone kape")
    await sheet(page)
      .getByText(/Nothing has “xylophone”/)
      .waitFor()
    await sheet(page)
      .getByText(/5 entries, ₱630 spent/)
      .waitFor()
    await box.fill("245")
    await sheet(page).getByRole("listitem").getByText("Jollibee").click()
    await sheet(page).getByText("Edit entry").waitFor()
  }
)

await flow("a backup downloads, restores on another phone, and an empty one is refused", coffees, async (page, context) => {
  await page.getByRole("button", { name: /^Settings/ }).click()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    sheet(page)
      .getByRole("button", { name: /^Back up/ })
      .click(),
  ])
  const path = await download.path()
  assert.equal(JSON.parse(readFileSync(path, "utf8")).contains.entries, 5)
  await page.evaluate(() => (localStorage.setItem("tally:v1", '{"entries":[],"budget":0}'), indexedDB.deleteDatabase("tally")))
  const fresh = await context.newPage()
  await fresh.goto(url)
  await fresh.getByRole("button", { name: /^Settings/ }).click()
  await fresh.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: readFileSync(path) })
  await sheet(fresh).getByRole("button", { name: "Restore", exact: true }).click()
  await notice(fresh)
    .getByText(/Restored/)
    .waitFor()
  assert.equal((await stored(fresh)).entries.length, 5)
})

const rent = { budget: 2000000, entries: ["2026-10-01", "2026-11-01"].map((d, i) => entry(`r${i}`, d, 8000, "rent", { category: "bills" })) }
await flow("backing up an empty notebook says so instead of handing over an empty file", null, async (page) => {
  await page.getByRole("button", { name: /^Settings/ }).click()
  await sheet(page)
    .getByRole("button", { name: /^Back up/ })
    .click()
  await notice(page)
    .getByText(/nothing to back up/)
    .waitFor()
})

await flow("Undo works while a sheet is open", rent, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Yes", exact: true }).click()
  await page.getByRole("button", { name: "All bills" }).click()
  await sheet(page).getByRole("button", { name: "Rent isn't a bill" }).click()
  await sheet(page).getByRole("button", { name: "Undo" }).click()
  await sheet(page).getByText("Rent", { exact: true }).waitFor()
})

await flow("a likely bill asks once, and the answer is kept", rent, async (page) => {
  await tab(page, "Budget")
  await page.getByText("Is Rent a regular bill?").waitFor()
  await page.getByRole("button", { name: "Yes", exact: true }).click()
  await page.getByText(/Expected 1 Dec/).waitFor()
  assert.deepEqual((await stored(page)).bills, { rent: "bill" })
})

await flow("a bill can be added and then changed, and it stays one bill", null, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Add a bill" }).click()
  await sheet(page).getByLabel("What it is").fill("Rent")
  await sheet(page).getByLabel("How much").fill("6500")
  await sheet(page).getByRole("button", { name: "Add", exact: true }).click()
  await sheet(page)
    .getByRole("button", { name: /Rent.*Change it/ })
    .click()
  await sheet(page).getByLabel("How much").fill("7000")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await sheet(page).getByText("₱7,000", { exact: true }).waitFor()
  assert.deepEqual(
    (await stored(page)).planned.map((p) => [p.name, p.amount]),
    [["Rent", 700000]]
  )
})

await flow("an installment counts down as its payments are logged", null, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Add a bill" }).click()
  await sheet(page).getByLabel("What it is").fill("Phone")
  await sheet(page).getByLabel("How much").fill("1000")
  await sheet(page).getByLabel("How many payments, if it ends").fill("12")
  await sheet(page).getByText("₱12,000 in all").waitFor()
  await sheet(page).getByRole("button", { name: "Add", exact: true }).click()
  await sheet(page).getByText("Payment 1 of 12").waitFor()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: /Phone.*Log it/ }).click()
  await line(page).press("Enter")
  await tab(page, "Budget")
  await page.getByRole("button", { name: "All bills" }).click()
  await sheet(page).getByText("Payment 2 of 12").waitFor()
  await sheet(page).getByText("₱11,000 to go").waitFor()
})

await flow("a line for a day ahead is kept as a bill, not spent, and Undo takes it back", null, async (page) => {
  await line(page).fill("dentist dec 18 1500")
  await page.getByText("Keep ₱1,500 for Fri 18 Dec. Not spent yet").waitFor()
  await line(page).press("Enter")
  await notice(page).getByText("₱1,500 kept for 18 December.").waitFor()
  const kept = await stored(page)
  assert.equal(kept.entries.length, 0)
  assert.deepEqual(
    kept.planned.map((p) => [p.name, p.amount, p.category, p.from, p.times]),
    [["dentist", 150000, "health", "2026-12-18", 1]]
  )
  await page.getByRole("button", { name: "Undo" }).click()
  assert.deepEqual((await stored(page)).planned, [])
  await type(page, "dentist dec 18 1500")
  await type(page, "dentist dec 18 1500")
  await notice(page)
    .getByText(/in your bills already/)
    .waitFor()
  assert.equal((await stored(page)).planned.length, 1)
  await tab(page, "Budget")
  await page.getByRole("button", { name: /Dentist.*Log it/ }).click()
  await line(page).press("Enter")
  await tab(page, "Budget")
  await page.getByText("Nothing more this month.").waitFor()
})

await flow("a line that may be money in is put right with one tap, and remembered", null, async (page) => {
  await line(page).fill("zumbayanihan 5000")
  await page.getByRole("button", { name: "It came in" }).click()
  await page.getByRole("listitem").getByText("+₱5,000").waitFor()
  assert.equal(await line(page).inputValue(), "")
  await line(page).fill("zumbayanihan 6000")
  await page.getByText("+₱6,000").waitFor()
  assert.equal(await page.getByRole("button", { name: "It came in" }).count(), 0)
  await line(page).press("Enter")
  assert.deepEqual(
    (await stored(page)).entries.map((e) => [e.income, e.category, e.amount]),
    [
      [true, "income", 500000],
      [true, "income", 600000],
    ]
  )
})

await flow("moving your own money says there's nothing to log, and saves nothing", null, async (page) => {
  await line(page).fill("transfer to bpi 5000")
  await page.getByText(/Still your money/).waitFor()
  await line(page).press("Enter")
  await page.getByRole("alert").getByText(/Still your money/).waitFor() // prettier-ignore
  assert.equal(await line(page).inputValue(), "transfer to bpi 5000")
  assert.equal((await stored(page)).entries.length, 0)
})

const planned = { id: "rent", name: "Rent", amount: 650000, category: "bills", every: "month", from: "2026-12-05", at: 1 }
await flow("a bill is paid by its name in another language, or by an answer when the name says nothing", { budget: 0, entries: [], planned: [planned] }, async (page) => {
  await type(page, "kay aling nena 6500")
  await page.getByRole("listitem").getByText("kay aling nena").click()
  await sheet(page).getByRole("button", { name: "Delete" }).click()
  await type(page, "bayad bahay kay aling nena 6500")
  await stored(page)
  await tab(page, "Budget")
  await page.getByRole("button", { name: /Rent.*Log it/ }).waitFor()
  await tab(page, "Today")
  await type(page, "bayad renta 6500")
  await tab(page, "Budget")
  await page.getByText("Nothing more this month.").waitFor()
})

await flow(
  "an entry of a due bill's exact amount asks if it was that bill",
  { budget: 0, entries: [entry("a", day(1), 6400, "aling nena", { category: "bills" })], planned: [planned] },
  async (page) => {
    await type(page, "aling nena 6500")
    await notice(page).getByText("Was this Rent?").waitFor()
    await page.getByRole("button", { name: "Yes", exact: true }).click()
    await notice(page).getByText("Rent is paid.").waitFor()
    assert.equal((await stored(page)).planned[0].item, "aling nena")
    await tab(page, "Budget")
    await page.getByText("Nothing more this month.").waitFor()
  }
)

const power = { budget: 0, entries: ["2026-09-08", "2026-10-08", "2026-11-08", day(8)].map((d, i) => entry(`m${i}`, d, 1700, "meralco", { category: "bills" })) }
await flow("a found bill that's renamed stays one bill", power, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "All bills" }).click()
  await sheet(page)
    .getByRole("button", { name: /Meralco.*Change it/ })
    .click()
  await sheet(page).getByLabel("What it is").fill("Ilaw sa bahay")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await sheet(page).getByText("Ilaw sa bahay", { exact: true }).waitFor()
  assert.equal(await sheet(page).getByText("Meralco", { exact: true }).count(), 0)
  await sheet(page).getByText("About ₱1,700 a month in all").waitFor()
})

await flow("a tap on the empty page starts a line, and a half-typed one is kept", null, async (page) => {
  await line(page).fill("lunch")
  await line(page).blur()
  await page.locator(".ruled").click({ position: { x: 200, y: 20 } })
  assert.equal(await line(page).evaluate((el) => el === document.activeElement), true)
  assert.equal(await line(page).inputValue(), "lunch")
})

await flow(
  "Insights: a verdict, at most three cards, and a price checked",
  { budget: 1500000, entries: Array.from({ length: 70 }, (_, i) => entry(`x${i}`, new Date(Date.UTC(2026, 9, 2 + i)).toISOString().slice(0, 10), 300, "lunch")) },
  async (page) => {
    await tab(page, "Insights")
    await page.getByText(/^Heading for/).waitFor()
    assert.ok((await page.getByRole("button", { name: "Why?" }).count()) <= 3)
    await page.getByLabel(/Price of what/).fill("1000")
    await page.getByText("Yes, with room to spare").waitFor()
  }
)

await flow(
  "nothing is wider than the phone at 320 px, on any screen",
  {
    ...rent,
    goal: { name: "A very long goal name that keeps going and going", amount: 99_999_999_900 },
    entries: [...rent.entries, entry("w", day(9), 999_999_999, "averyveryverylongnotewithoutanyspacesatallthatkeepsgoing")],
  },
  async (page) => {
    await page.setViewportSize({ width: 320, height: 640 })
    for (const name of ["Today", "Budget", "Insights"]) {
      await tab(page, name)
      await page.waitForTimeout(400)
      // Against the phone, not innerWidth: a page that is too wide makes a phone widen that as well.
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - 320)
      assert.ok(wide <= 0, `${name} is ${wide}px too wide`)
    }
  }
)

await browser.close()
await new Promise((resolve) => server.httpServer.close(resolve))
if (failures.length) {
  console.log(`\n${failures.length} failed`)
  process.exit(1)
}
console.log("\nAll flows passed.")
