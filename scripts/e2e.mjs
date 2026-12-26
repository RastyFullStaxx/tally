// The main flows in a real browser at iPhone size: `npm run e2e` after `npm run build`. It serves dist/ and uses the app the
// way a person does, storage and all, under the same security headers as the real site (vercel.json). Playwright isn't a
// dependency, so `npm ci` stays light: install it once with `npm i --no-save playwright@1.66.1 && npx playwright install chromium webkit`.
// Pass webkit to run it on Safari's engine. CHROME uses a browser that's already there, PORT another port, ONLY just the
// flows whose name has that text.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { preview } from "vite"

let playwright
try {
  playwright = await import("playwright").catch(() => createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright"))
} catch {
  console.error("Playwright isn't installed. Run: npm i --no-save playwright@1.66.1 && npx playwright install chromium webkit")
  process.exit(1)
}
const engine = process.argv[2] === "webkit" ? "webkit" : "chromium"
const PORT = Number(process.env.PORT ?? 4179)
const headers = Object.fromEntries((JSON.parse(readFileSync("vercel.json", "utf8")).headers ?? []).flatMap((rule) => rule.headers.map((h) => [h.key, h.value])))
const server = await preview({ preview: { port: PORT, strictPort: true, headers }, logLevel: "error" })
const url = `http://localhost:${PORT}/`
const browser = await playwright[engine].launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
const NOW = "2026-12-10T10:30:00+08:00"
const failures = []

/** Each flow gets a fresh phone: its own storage, with the first-launch help already seen unless asked for. */
async function flow(name, seed, run, { first = false, worker = false, agent, errors: expected } = {}) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return
  const { defaultBrowserType: _, ...iphone } = playwright.devices["iPhone 13"]
  const context = await browser.newContext({ ...iphone, ...(agent ? { userAgent: agent } : {}), timezoneId: "Asia/Manila", serviceWorkers: worker ? "allow" : "block", acceptDownloads: true })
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
  page.on("pageerror", (e) => !expected?.test(e.message) && errors.push(e.message))
  page.on("console", (m) => /Content Security Policy/.test(m.text()) && errors.push(m.text()))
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
/** What the second copy holds, and the daily versions beside it. */
const second = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("tally", 1)
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(["current", "snapshots"])
          const current = tx.objectStore("current").get("notebook")
          const days = tx.objectStore("snapshots").getAll()
          tx.oncomplete = () => (db.close(), resolve({ current: current.result, days: days.result }))
        }
      })
  )
const notes = (data) => data.entries.map((e) => e.note)
/** Leaves the app ("hidden"), or comes back to it ("visible"). */
const turn = (page, state) =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { value, configurable: true })
    document.dispatchEvent(new Event("visibilitychange"))
  }, state)
const settings = (page) => page.getByRole("button", { name: /^Settings/ }).click()
const give = (page, file) => page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) })
const hand = (page) => page.getByRole("button", { name: /In hand/ })
/** Takes both copies of the notebook away, as clearing the browser's data does. */
const clear = (page) =>
  page.evaluate(async () => {
    localStorage.removeItem("tally:v1")
    await new Promise((done) => (indexedDB.deleteDatabase("tally").onsuccess = done))
  })
/** The app as it opens on another phone. */
const anew = async (page) => {
  await clear(page)
  await page.reload()
}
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

await flow("several entries are saved from a line that would be refused as one", null, async (page) => {
  await type(page, "suweldo 18500, paid rent dec 15 6500")
  assert.deepEqual(
    (await stored(page)).entries.map((e) => [e.note, e.amount, e.income]),
    [
      ["suweldo", 1850000, true],
      ["paid rent dec 15", 650000, false],
    ]
  )
})

await flow("typing a line saves it, and it's there after a restart", null, async (page) => {
  await type(page, "jollibee 245")
  await page.getByRole("listitem").getByText("jollibee").waitFor()
  const [e] = (await stored(page)).entries
  assert.deepEqual([e.note, e.amount, e.category, e.date], ["jollibee", 24500, "food", "2026-12-10"])
  await page.reload()
  await page.getByRole("listitem").getByText("jollibee").waitFor()
})

await flow("the first launch shows how it works, once, and the way to the Home Screen before the first line", null, async (page) => {
  await sheet(page).getByText("Type it like a note").waitFor()
  // Only what a first line needs. What's typed in a tab stays in the tab, so the icon comes first.
  assert.equal(await sheet(page).getByText("Lend and borrow").count(), 0)
  const install = sheet(page).getByRole("button", { name: "Put it on your home screen" })
  await page.waitForTimeout(500)
  const box = await install.boundingBox()
  assert.ok(box.y + box.height <= page.viewportSize().height, "the way there is in view")
  await sheet(page).getByRole("button", { name: "Try it here first" }).click()
  await sheet(page).waitFor({ state: "detached" })
  assert.ok(await line(page).evaluate((e) => e === document.activeElement), "ready to type")
  await page.reload()
  await page.waitForTimeout(600)
  assert.equal(await sheet(page).count(), 0)
}, { first: true }) // prettier-ignore

await flow("the first launch of the installed app goes straight to writing", null, async (page) => {
  await sheet(page).getByText("Type it like a note").waitFor()
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true })
    localStorage.removeItem("tally:help-seen")
  })
  await page.reload()
  await sheet(page).getByRole("button", { name: "More ways to write" }).click()
  await sheet(page).getByText("Lend and borrow").waitFor()
  await sheet(page).getByRole("button", { name: "Start writing" }).click()
  await sheet(page).waitFor({ state: "detached" })
}, { first: true }) // prettier-ignore

await flow("a wiped first copy comes back from the second one", coffees, async (page) => {
  await type(page, "taho 50")
  await stored(page)
  await page.evaluate(() => localStorage.removeItem("tally:v1"))
  await page.reload()
  await page.getByText(/brought back 6 entries/).waitFor()
  assert.equal((await stored(page)).entries.length, 6)
})

await flow("a notebook that was cleared while the app was away is written back when it returns", coffees, async (page) => {
  await type(page, "taho 50")
  await stored(page)
  await turn(page, "hidden")
  await clear(page)
  await turn(page, "visible")
  await page.getByText("Tally brought back 6 entries this phone had lost.").waitFor()
  assert.equal((await stored(page)).entries.length, 6)
  assert.equal((await second(page)).current.entries.length, 6)
  await page.reload()
  await page.getByRole("listitem").getByText("taho").waitFor()
  // With nothing cleared, coming back has nothing to say.
  for (const state of ["hidden", "visible"]) await turn(page, state)
  assert.equal(await page.getByText(/brought back/).count(), 0)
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

const amountOf = async (page, note) => (await stored(page)).entries.find((e) => e.note === note).amount
await flow("an edit says what changed, can be undone, and says nothing when nothing did", null, async (page) => {
  await type(page, "lunch 2870")
  const row = page.getByRole("listitem").getByText("lunch")
  await row.click()
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await sheet(page).waitFor({ state: "detached" })
  assert.equal(await notice(page).count(), 0)
  await row.click()
  await sheet(page).getByLabel("Amount in pesos").fill("287")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await notice(page).getByText("₱2,870 is now ₱287.").waitFor()
  await notice(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(100)
  assert.equal(await amountOf(page, "lunch"), 287000)
})

await flow("closing an entry with changes in it offers to save them", null, async (page) => {
  await type(page, "lunch 2870")
  const row = page.getByRole("listitem").getByText("lunch")
  await row.click()
  await sheet(page)
    .getByRole("button", { name: /^Groceries/ })
    .click()
  await sheet(page).getByRole("button", { name: "Close" }).click()
  await notice(page).getByText("Your changes weren't saved.").waitFor()
  await notice(page).getByRole("button", { name: "Save them" }).click()
  await notice(page).getByText("Lunch is in Groceries now.").waitFor()
  await row.click()
  await sheet(page).getByLabel("Amount in pesos").fill("")
  await sheet(page).getByText("Add an amount").waitFor()
  await page.keyboard.press("Escape")
  await sheet(page).getByText("Not saved yet. Save, or close with the X.").waitFor()
  await sheet(page).getByRole("button", { name: "Close" }).click()
  await sheet(page).waitFor({ state: "detached" })
  assert.equal(await amountOf(page, "lunch"), 287000)
})

await flow("a friend's part follows a corrected amount, and one added later gets an even part", null, async (page) => {
  const parts = async (note) => (await stored(page)).entries.find((e) => e.note.startsWith(note)).people
  await type(page, "dinner 520 split with ana")
  await page.getByRole("listitem").getByText("dinner").click()
  await sheet(page).getByLabel("Amount in pesos").fill("620")
  assert.equal(await sheet(page).getByLabel("Amount for Ana").inputValue(), "310")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await notice(page).getByText("₱520 is now ₱620. Ana's part is ₱310.").waitFor()
  await type(page, "lent ben 500")
  await page.getByRole("listitem").getByText("lent ben").click()
  await sheet(page).getByLabel("Amount in pesos").fill("600")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await notice(page).getByText("₱500 is now ₱600.").waitFor()
  assert.equal((await parts("lent"))[0].amount, 60000)
  await type(page, "movie 1047")
  await page.getByRole("listitem").getByText("movie").click()
  await sheet(page).getByRole("button", { name: "Share or lend" }).click()
  await sheet(page).getByLabel("Name").fill("Ben")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await sheet(page).waitFor({ state: "detached" })
  assert.deepEqual(await parts("movie"), [{ name: "Ben", amount: 52350 }])
})

await flow("others of the same name move along to the new category, back in the list they were found in", coffees, async (page) => {
  const groceries = async () => (await stored(page)).entries.filter((e) => e.category === "groceries").length
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await page.getByRole("searchbox").fill("coffee")
  await sheet(page).getByRole("listitem").getByRole("button").first().click()
  await sheet(page)
    .getByRole("button", { name: /^Groceries/ })
    .click()
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await sheet(page).getByRole("heading", { name: "Search" }).waitFor()
  assert.equal(await page.getByRole("searchbox").inputValue(), "coffee")
  assert.ok(!(await page.getByRole("searchbox").evaluate((e) => e === document.activeElement)), "the keyboard would cover the list")
  await sheet(page)
    .getByText(/4 more are called coffee\. Move them to Groceries too\?/)
    .waitFor()
  await sheet(page).getByRole("button", { name: "Move them" }).click()
  await sheet(page).getByText("5 entries are in Groceries now.").waitFor()
  assert.equal(await groceries(), 5)
  await sheet(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(100)
  assert.equal(await groceries(), 0)
})

await flow("a budget typed in the line opens its sheet, and nothing is logged", null, async (page) => {
  await line(page).fill("budget 20000")
  await page.getByText("Opens December's budget at ₱20,000").waitFor()
  await line(page).press("Enter")
  await sheet(page).getByRole("heading", { name: "December's budget" }).waitFor()
  assert.equal(await sheet(page).getByLabel("Budget for the month in pesos").inputValue(), "20,000")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
  await sheet(page).waitFor({ state: "detached" })
  await type(page, "food budget 5000")
  assert.equal(await sheet(page).getByLabel("Limit for Food").inputValue(), "5,000")
  assert.equal((await stored(page)).entries.length, 0)
})

await flow("after midnight, what's written down can go to the evening it was for", coffees, async (page, context) => {
  await context.clock.setFixedTime(new Date("2026-12-11T00:20:00+08:00"))
  await page.reload()
  await page.getByRole("button", { name: "Write on 10 December" }).click()
  await page.getByRole("heading", { name: /10 December/ }).waitFor()
  assert.ok(await line(page).evaluate((e) => e === document.activeElement), "ready to type")
  await type(page, "taxi home 310")
  const { entries } = await stored(page)
  assert.equal(entries.find((e) => e.note === "taxi home").date, "2026-12-10")
})

await flow("money back for a purchase is a line of its own", null, async (page) => {
  await type(page, "uniqlo jacket 1990")
  await page.getByRole("listitem").getByText("uniqlo jacket").click()
  await sheet(page).getByRole("button", { name: "I got money back" }).click()
  await page.waitForFunction(() => document.querySelector("#entry-line").value === "refund uniqlo jacket 1990")
  await line(page).press("Enter")
  await page.waitForTimeout(100)
  const { entries } = await stored(page)
  assert.deepEqual(entries.map((e) => [e.income, e.amount]), [[false, 199000], [true, 199000]]) // prettier-ignore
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

await flow("what's said after a saved line stays above the keyboard that lies over the page", null, async (page) => {
  const KEYBOARD = 336
  await line(page).focus()
  await page.evaluate((covered) => {
    const view = window.visualViewport
    const full = view.height
    Object.defineProperty(view, "height", { configurable: true, get: () => full - covered })
    view.dispatchEvent(new Event("resize"))
  }, KEYBOARD)
  await type(page, "dentist dec 28 1500")
  await notice(page).getByText("₱1,500 kept for 28 December").waitFor()
  await page.waitForTimeout(300)
  const [box, full] = [await notice(page).boundingBox(), await page.evaluate(() => innerHeight)]
  assert.ok(box.y + box.height <= full - KEYBOARD, `it ends at ${box.y + box.height}, and the keyboard starts at ${full - KEYBOARD}`)
})

await flow("a shared bill counts your share, and getting it back isn't income", null, async (page) => {
  await type(page, "dinner 1200 split with ana, ben")
  await page.getByText("Your share of ₱1,200, with Ana, Ben").waitFor()
  await tab(page, "Budget")
  await page.getByRole("heading", { name: "₱800 to get back" }).waitFor()
  await page.getByRole("button", { name: /Ana.*owes you/ }).click()
  await sheet(page).getByRole("button", { name: "Got it back" }).click()
  await notice(page).getByText("All settled with Ana.").waitFor()
  await notice(page).getByRole("button", { name: "Undo" }).waitFor()
  await page.getByRole("heading", { name: "₱400 to get back" }).waitFor()
  const back = (await stored(page)).entries.at(-1)
  assert.deepEqual([back.income, back.people], [true, [{ name: "Ana", amount: 40000 }]])
})

const november = {
  budget: 1000000,
  entries: [entry("n", "2026-11-10", 8000, "rent share", { category: "bills" }), entry("d", day(2), 500, "lunch")],
  quiet: Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`),
}
await flow("what was left in November carries over, on its own line", november, async (page) => {
  await tab(page, "Budget")
  await page.getByText("November closed ₱2,000 under").waitFor()
  await page.getByRole("button", { name: "Carry it over" }).click()
  await page.getByText("+ ₱2,000 from November").waitFor()
  await page.getByText("₱11,500", { exact: true }).waitFor()
  assert.deepEqual((await stored(page)).carry, { auto: false, months: { "2026-12": "carry" } })
})

const away = {
  ...november,
  quiet: november.quiet.slice(0, 18),
  carry: { auto: true },
  checks: [{ id: "c", of: "cash", date: "2026-11-02", at: 1, amount: 1200000 }],
  entries: november.entries.slice(0, 1),
}
await flow("after weeks away, the page says how to pick it up, and what's missing goes to the days nobody wrote down", away, async (page) => {
  await tab(page, "Budget")
  await page.getByText("November has 12 blank days").waitFor()
  if (await page.getByText("from November").count()) throw new Error("carried without asking")
  await tab(page, "Today")
  await page.getByText("Last written on 18 November").waitFor()
  await page.getByRole("button", { name: "Catch up" }).click()
  assert.equal(await line(page).inputValue(), "balance ")
  await page.keyboard.type("1000")
  await page.keyboard.press("Enter")
  await notice(page).getByText("₱3,000 went out without being logged.").waitFor()
  await notice(page).getByRole("button", { name: "Log it" }).click()
  await notice(page).getByText("Logged ₱3,000 in Other, on 29 November.").waitFor()
  await page.getByText("A fresh page").waitFor()
  assert.equal((await stored(page)).entries.at(-1).date, "2026-11-29")
  await tab(page, "Budget")
  await page.getByText("₱10,000 less ₱1,000 overspent in November").waitFor() // over is over, so that's carried by itself
})

const paidTwice = ["2026-09-30", "2026-10-15", "2026-10-30", "2026-11-15"].map((date, i) => entry(`p${i}`, date, 15000, "salary", { income: true, category: "income" }))
const unpaid = { budget: 0, entries: paidTwice, checks: [{ id: "c", of: "cash", date: "2026-11-20", at: 1, amount: 1000000 }] }
await flow("a balance asks about pay that was due and never written down", unpaid, async (page) => {
  await type(page, "balance 5000")
  await notice(page).getByText("Did your pay of ₱15,000 come on 30 November? Then ₱20,000 went out without being logged.").waitFor()
  await notice(page).getByRole("button", { name: "Log both" }).click()
  await notice(page).getByText("Logged ₱15,000 in and ₱20,000 out.").waitFor()
  const logged = (await stored(page)).entries.slice(-2)
  assert.deepEqual(logged.map((e) => [e.date, e.amount, e.income, e.note]), [["2026-11-30", 1500000, true, "salary"], ["2026-11-30", 2000000, false, "not logged"]]) // prettier-ignore
  await notice(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(100)
  assert.equal((await stored(page)).entries.length, 4)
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
    // By amount it's one list, without months.
    await box.fill("since october")
    await sheet(page).getByRole("heading", { name: "October 2026" }).waitFor()
    await sheet(page).getByRole("button", { name: "Biggest first" }).click()
    await sheet(page).getByRole("listitem").first().getByText("Jollibee").waitFor()
    if (await sheet(page).getByRole("heading", { name: "October 2026" }).count()) throw new Error("months are still there by amount")
    await sheet(page).getByRole("button", { name: "Newest first" }).click()
    // What a search comes to month by month, and a tap goes to one of them.
    await box.fill("over 100")
    const months = sheet(page).getByRole("group", { name: "By month" })
    await months.getByRole("button", { name: /^Oct/ }).click()
    await sheet(page)
      .getByText(/^1 entry, ₱245 spent$/)
      .waitFor()
    await months.getByRole("button", { name: /^Nov/ }).click()
    await sheet(page)
      .getByText(/^1 entry, ₱186 spent$/)
      .waitFor()
    await months.getByRole("button", { name: /^Nov/, pressed: true }).click()
    await sheet(page).getByRole("button", { name: "Clear the search" }).click()
    await box.fill("cheapest")
    await sheet(page).getByRole("listitem").first().getByText("coffee").waitFor()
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

await flow("several found entries are moved or deleted together, and undone", coffees, async (page) => {
  const kinds = async () => (await stored(page)).entries.map((e) => `${e.id} ${e.date} ${e.category}`).sort()
  const before = await kinds()
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await page.getByRole("searchbox").fill("coffee")
  await sheet(page).getByRole("button", { name: "Select", exact: true }).click()
  const rows = sheet(page).getByRole("listitem").getByRole("button")
  await rows.nth(0).click()
  await rows.nth(1).click()
  await sheet(page).getByRole("heading", { name: "2 selected" }).waitFor()
  await sheet(page).getByRole("button", { name: "Category", exact: true }).click()
  await sheet(page)
    .getByRole("button", { name: /^Groceries/ })
    .click()
  await notice(page).getByText("2 entries moved to Groceries.").waitFor()
  assert.equal((await kinds()).filter((k) => k.endsWith("groceries")).length, 2)
  await notice(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(100)
  assert.deepEqual(await kinds(), before)
  await sheet(page).getByRole("button", { name: "Select", exact: true }).click()
  await rows.nth(0).click()
  await sheet(page).getByRole("button", { name: "Day", exact: true }).click()
  await sheet(page)
    .getByRole("button", { name: /^2 December/ })
    .click()
  await notice(page).getByText("1 entry moved to 2 December").waitFor()
  await notice(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(100)
  assert.deepEqual(await kinds(), before)
  await sheet(page).getByRole("button", { name: "Select", exact: true }).click()
  await sheet(page).getByRole("button", { name: "All", exact: true }).click()
  await sheet(page).getByRole("button", { name: "Delete", exact: true }).click()
  await notice(page).getByText("Deleted 5 entries.").waitFor()
  await sheet(page).getByText("Nothing matches").waitFor()
  await notice(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(100)
  assert.deepEqual(await kinds(), before)
})

await flow(
  "when nothing can be drawn, there's still a way to the notebook",
  coffees,
  async (page) => {
    await page.addInitScript(() => {
      Object.defineProperty(Intl.NumberFormat.prototype, "format", { get: () => () => { throw new Error("made up") } }) // prettier-ignore
    })
    await page.reload()
    await page.getByText("Tally didn't open").waitFor()
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a copy" }).click()])
    assert.equal(JSON.parse(readFileSync(await download.path(), "utf8")).entries.length, 5)
  },
  { errors: /made up/ }
)

await flow(
  "inside a chat app's own browser it says so before anything is typed",
  null,
  async (page) => {
    await page.getByText("Tally is open inside another app").waitFor()
  },
  { agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/500.0]" }
)

await flow("a restore can be taken back", coffees, async (page) => {
  await settings(page)
  await give(page, { app: "tally", version: 2, entries: [entry("z", "2026-12-08", 900, "shoes", { category: "shopping" })], budget: 2000000 })
  await sheet(page).getByRole("button", { name: "Restore", exact: true }).click()
  await notice(page)
    .getByText(/^Restored 1 entry/)
    .waitFor()
  assert.equal((await stored(page)).entries.length, 6)
  await notice(page).getByRole("button", { name: "Undo" }).click()
  await page.waitForTimeout(300)
  await page.reload()
  assert.deepEqual([(await stored(page)).entries.length, (await stored(page)).budget], [5, 0])
})

const rents = ["2026-09-05", "2026-10-05", "2026-11-05"].map((date, i) => entry(`r${i}`, date, 6500, "rent", { category: "bills" }))
await flow("a bill logged late is paid, stays known, and opens from next month's list", { budget: 2000000, entries: rents }, async (page) => {
  await tab(page, "Budget")
  await page
    .getByRole("button", { name: /Log it/ })
    .first()
    .click()
  await line(page).press("Enter")
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Next month" }).click()
  await page.getByRole("button", { name: /^5.*Rent/s }).click()
  await sheet(page).getByRole("heading", { name: "Rent" }).waitFor()
  await sheet(page).getByRole("button", { name: "Stop counting on it" }).click()
  await notice(page).getByText("Rent isn't counted on any more.").waitFor()
})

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

await flow("a change to one month's budget can stay in that month, and says what changed", november, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await sheet(page).getByLabel("Budget for the month in pesos").fill("15000")
  await page.waitForFunction(() => !document.querySelector(".sheet").getAnimations().length) // it slides in, and a forced click doesn't wait
  await sheet(page).getByRole("radio", { name: "Only December" }).check({ force: true })
  await sheet(page).getByRole("button", { name: "Save" }).click()
  await notice(page).getByText("Only December: budget ₱15,000.").waitFor()
  await page.getByText("of ₱15,000").waitFor()
  await page.getByRole("button", { name: "Next month" }).click()
  await page.getByText("to spend in January").waitFor()
  await page.getByText("₱10,000", { exact: true }).waitFor()
})

await flow(
  "next month can be planned before it starts, bills and all",
  { ...november, planned: [{ id: "p", name: "Rent", amount: 400000, category: "bills", every: "month", from: "2026-12-28", at: 1 }] },
  async (page) => {
    await tab(page, "Budget")
    await page.getByRole("button", { name: "Next month" }).click()
    await page.getByText("Bills take ₱4,000. That leaves ₱190 a day.").waitFor()
    assert.ok(await page.getByRole("button", { name: "Next month" }).isDisabled(), "one month ahead is as far as it goes")
    await page.getByRole("button", { name: "Change January's budget" }).click()
    await sheet(page).getByLabel("Budget for the month in pesos").fill("12000")
    await sheet(page).getByRole("button", { name: "Save" }).click()
    await sheet(page).waitFor({ state: "detached" })
    await page.getByText("₱12,000", { exact: true }).waitFor()
    const { budgets } = await stored(page)
    assert.deepEqual([budgets["2027-01"].amount, budgets["2026-12"], budgets["2026-11"].amount], [1200000, undefined, 1000000], "December keeps its own")
    await page.getByRole("button", { name: "This month" }).click()
    await page.getByText("left in December", { exact: true }).waitFor()
  }
)

await flow("removing a budget can be undone", november, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await sheet(page).getByRole("button", { name: "Remove the budget" }).click()
  await page.getByText("Give December a budget").waitFor()
  await page.getByRole("button", { name: "Undo" }).click()
  await page.getByText("left in December", { exact: true }).waitFor()
})

await flow("removing a budget for one month leaves the months after it", november, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await sheet(page).getByText("Only December").click()
  await sheet(page).getByRole("button", { name: "Remove the budget" }).click()
  await page.getByText("Only December: no budget.").waitFor()
  assert.deepEqual(Object.entries((await stored(page)).budgets).map(([m, b]) => [m, b.amount]).sort(), [["2026-11", 1000000], ["2026-12", 0], ["2027-01", 1000000]]) // prettier-ignore
})

await flow(
  "next month doesn't promise what an overspent one will take",
  { ...november, carry: { auto: true }, entries: [...november.entries, entry("tv", day(9), 14500, "tv", { category: "shopping" })] },
  async (page) => {
    await tab(page, "Budget")
    await page.getByRole("button", { name: "Next month" }).click()
    await page.getByText("₱5,000", { exact: true }).waitFor()
    await page.getByText(/₱10,000 less ₱5,000, if December ends like this/).waitFor()
  }
)

await flow(
  "a bill you changed and then removed is gone, also the one Tally found",
  { budget: 0, entries: ["2026-08-28", "2026-09-28", "2026-10-28", "2026-11-28"].map((d, i) => entry(`r${i}`, d, 8000, "rent", { category: "bills" })) },
  async (page) => {
    await tab(page, "Budget")
    await page.getByRole("button", { name: "All bills" }).click()
    const rent = sheet(page).getByRole("button", { name: /Rent/ })
    await rent.click()
    await sheet(page).getByRole("button", { name: "Save" }).click()
    await rent.click()
    await sheet(page).getByRole("button", { name: "Stop counting on it" }).click()
    await page.getByText("Rent isn't counted on any more.").waitFor()
    assert.equal(await sheet(page).getByRole("listitem").count(), 0)
    await page.getByRole("button", { name: "Undo" }).click()
    await rent.waitFor()
    assert.equal(await sheet(page).getByRole("listitem").count(), 1)
  }
)

await flow("the Today tab opens today, unless a line is half typed for another day", coffees, async (page) => {
  const back = () => page.getByRole("button", { name: "Previous day" }).click()
  await back()
  await tab(page, "Budget")
  await tab(page, "Today")
  await page.getByRole("textbox", { name: "New entry for today" }).waitFor()
  await back()
  await line(page).fill("dinner 45")
  await tab(page, "Budget")
  await tab(page, "Today")
  assert.equal(await line(page).inputValue(), "dinner 45")
  assert.equal(await page.getByRole("textbox", { name: "New entry for today" }).count(), 0)
})

await flow("the way back through the months stays under the finger", november, async (page) => {
  await tab(page, "Budget")
  const spot = await page.getByRole("button", { name: "Previous month" }).boundingBox()
  const tap = async () => {
    await page.touchscreen.tap(spot.x + spot.width / 2, spot.y + spot.height / 2)
    await page.waitForTimeout(300)
  }
  await tap()
  await page.getByRole("heading", { level: 1, name: "November" }).waitFor()
  await tap()
  await page.getByRole("heading", { level: 1, name: "October" }).waitFor()
  await page.getByRole("button", { name: "This month" }).click()
  await page.getByRole("heading", { level: 1, name: "December" }).waitFor()
})

await flow("Today's tab starts a line, from any screen in two taps", coffees, async (page) => {
  const typing = () => line(page).evaluate((el) => el === document.activeElement)
  await tab(page, "Budget")
  await tab(page, "Today")
  assert.equal(await typing(), false, "the first tap only goes there")
  await tab(page, "Today, write a line")
  assert.equal(await typing(), true)
  await line(page).blur()
  await page.getByRole("button", { name: "Previous day" }).click()
  await tab(page, "Today")
  await page.getByRole("textbox", { name: "New entry for today" }).waitFor()
  assert.equal(await typing(), false, "from a past day it goes back to today first")
})

await flow("tapping an amount selects it, so typing replaces it, and commas look after themselves", coffees, async (page) => {
  await type(page, "taho 1147")
  await page.getByRole("listitem").getByText("taho").click()
  const amount = sheet(page).getByLabel("Amount in pesos")
  await amount.tap()
  await page.waitForTimeout(100)
  await page.keyboard.type("2185")
  assert.equal(await amount.inputValue(), "2,185")
  // In the middle, the cursor stays where the digit went in.
  await amount.evaluate((el) => el.setSelectionRange(1, 1))
  await page.keyboard.type("9")
  await page.waitForTimeout(100)
  await page.keyboard.type("4")
  assert.equal(await amount.inputValue(), "294,185")
  // Just after a comma, the digit before it goes.
  await amount.evaluate((el) => el.setSelectionRange(4, 4))
  await page.keyboard.press("Backspace")
  assert.equal(await amount.inputValue(), "29,185")
  await amount.fill("294185")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  assert.equal((await stored(page)).entries.at(-1).amount, 29418500)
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
  await page.getByRole("button", { name: "Yes, Rent is a bill" }).click()
  await page.getByRole("button", { name: "All bills" }).click()
  await sheet(page)
    .getByRole("button", { name: /Rent.*Change it/ })
    .click()
  await sheet(page).getByRole("button", { name: "Stop counting on it" }).click()
  await sheet(page).getByRole("button", { name: "Undo" }).click()
  await sheet(page).getByText("Rent", { exact: true }).waitFor()
})

await flow("a likely bill asks once, and the answer is kept", rent, async (page) => {
  await tab(page, "Budget")
  await page.getByText("Is this a regular bill?").waitFor()
  await page.getByRole("button", { name: "Yes, Rent is a bill" }).click()
  await page.getByText(/Expected 1 Dec/).waitFor()
  assert.deepEqual((await stored(page)).bills, { rent: "bill" })
})

await flow("a bill can be added and then changed, and it stays one bill", null, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Add a bill" }).click()
  await sheet(page).getByLabel("What it is").fill("Rent")
  await sheet(page).getByLabel("How much").fill("6500")
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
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
  await sheet(page).getByRole("button", { name: "Save", exact: true }).click()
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
    // What a month left over isn't known until it's finished.
    assert.equal(await page.getByText("Short", { exact: true }).count(), 0)
    // A tap on a month reads it out and leaves the others where they are. Opening it is a second step.
    await page.getByRole("button", { name: /^Nov/ }).click()
    await page.getByText("November: ₱0 in, ₱9,000 spent").waitFor()
    await page.getByRole("button", { name: /^Dec.*so far/ }).waitFor()
    await page.getByRole("button", { name: "See November" }).click()
    await page.getByRole("heading", { level: 1, name: "November" }).waitFor()
    // The days are one row that opens the calendar on that month, and a day there opens its page.
    await page.getByRole("button", { name: /^Day by day/ }).click()
    await sheet(page).getByText("November 2026").waitFor()
    await sheet(page)
      .getByRole("button", { name: /^12 November/ })
      .click()
    await page.getByRole("textbox", { name: "New entry for 12 November" }).waitFor()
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
      if (name !== "Today") await tab(page, name)
      await page.waitForTimeout(400)
      // Against the phone, not innerWidth: a page that is too wide makes a phone widen that as well.
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - 320)
      assert.ok(wide <= 0, `${name} is ${wide}px too wide`)
    }
  }
)

// Your own categories, savings goals, the advisor's answers and the news.

await flow("a category of your own takes the past entries that name it, and Undo after removing it brings all of it back", { ...coffees, budget: 2000000 }, async (page) => {
  await settings(page)
  await sheet(page).getByRole("button", { name: /^Categories/ }).click() // prettier-ignore
  await sheet(page).getByRole("button", { name: "Add your own" }).click()
  await sheet(page).getByLabel("Name").fill("Coffee")
  await sheet(page).getByText("Move 5 past entries here").waitFor()
  await sheet(page).getByRole("button", { name: "Save" }).click()
  const filed = async () => (await stored(page)).entries.filter((e) => e.own).length
  assert.equal(await filed(), 5)
  await sheet(page).getByRole("button", { name: /^Coffee/ }).click() // prettier-ignore
  await sheet(page).getByRole("button", { name: "Remove this category" }).click()
  await page.getByText("Coffee removed. Its entries are in Food.").waitFor()
  assert.equal(await filed(), 0)
  await page.getByRole("button", { name: "Undo" }).click()
  assert.equal(await filed(), 5)
})

const saving = {
  budget: 2000000,
  goals: [
    { id: "goal", name: "First 100k", amount: 10000000, rest: true, at: 1 },
    { id: "g2", name: "Laptop", amount: 4500000, at: 2 },
  ],
  entries: [entry("l", day(2), 500, "lunch"), entry("s", day(1), 40000, "laptop", { category: "savings", goal: "g2" })],
}
await flow("a goal's own buttons write lines that come back to it, whatever it's called", saving, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: /First 100k/ }).click()
  await sheet(page).getByRole("button", { name: "Put in" }).click()
  await page.getByText(/First 100k then has/).waitFor()
  await line(page).press("Enter")
  const { entries } = await stored(page)
  assert.equal(entries.length, 3)
  assert.deepEqual([entries.at(-1).category, entries.at(-1).goal], ["savings", "goal"])
})

await flow("money back for something savings paid for can go back there", saving, async (page) => {
  await type(page, "laptop 39000 from savings")
  await page.getByRole("button", { name: "Yes" }).waitFor()
  await type(page, "refund 39000 laptop")
  await page.getByText("Laptop paid for that. Put it back there?").waitFor()
  await page.getByRole("button", { name: "Put it back" }).click()
  const back = (await stored(page)).entries.at(-1)
  assert.deepEqual([back.category, back.income, back.goal, back.amount], ["savings", false, "g2", 3900000])
  await page.getByText(/₱19,500 left in December/).waitFor()
})

await flow("changing what paid for something counts the same savings once", saving, async (page) => {
  await type(page, "laptop 39000 from savings")
  await page.getByRole("listitem").filter({ hasText: "Paid from Laptop" }).click()
  const from = sheet(page).getByLabel("Paid from")
  await from.selectOption({ label: "Savings" })
  await sheet(page).getByRole("button", { name: "Save" }).click()
  await page.getByText(/₱19,500 left in December/).waitFor()
  await page.getByRole("listitem").filter({ hasText: "Paid from savings" }).click()
  await from.selectOption({ label: "Laptop" })
  await sheet(page).getByLabel("Amount in pesos").fill("45000")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  const bought = (await stored(page)).entries.find((e) => e.category === "shopping")
  assert.deepEqual([bought.goal, bought.amount, bought.covered], ["g2", 4500000, 4000000])
})

const apart = {
  goals: [
    { id: "lap", name: "Laptop", amount: 4500000, at: 1 },
    { id: "trip", name: "Trip", amount: 1500000, at: 1 },
  ],
  entries: [
    entry("a", day(1), 5000, "", { category: "savings", goal: "lap" }),
    entry("b", day(1), 3000, "", { category: "savings", goal: "trip" }),
    entry("c", day(5), 2000, "", { category: "savings", income: true }),
    entry("l", day(9), 120, "lunch"),
  ],
}
await flow("goals that hold more than there is are put right from the card's own button", apart, async (page) => {
  await tab(page, "Insights")
  await page.getByText("₱2,000 came out without saying from where").waitFor()
  await page.getByRole("button", { name: "Pick the goal" }).click()
  await sheet(page).getByLabel("Out of").selectOption("trip")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  await page.getByText("₱2,000 came out without saying from where").waitFor({ state: "detached" })
  assert.equal((await stored(page)).entries.find((e) => e.id === "c").goal, "trip")
  // A savings balance lower than the goals has no line behind it, so the difference moves out of one of them.
  await tab(page, "Today")
  await type(page, "savings balance 5500")
  await tab(page, "Insights")
  await page.getByText("Your goals hold ₱500 too many").waitFor()
  const off = page.getByRole("button", { name: "Take it off Trip" })
  await off.click()
  await page.getByText("₱500 taken off Trip. It stays in your savings.").waitFor()
  await page.getByRole("button", { name: "Undo" }).click()
  await off.waitFor()
  assert.equal((await stored(page)).entries.length, 4)
  await off.click()
  await off.waitFor({ state: "detached" })
  const moved = (await stored(page)).entries.slice(-2)
  assert.deepEqual(
    moved.map((e) => [e.category, e.income, e.goal, e.amount]),
    [
      ["savings", true, "trip", 50000],
      ["savings", false, undefined, 50000],
    ]
  )
  await page.getByText("Can I afford it?").waitFor()
  assert.equal(await page.getByText("Your goals hold").count(), 0)
})

await flow("a goal takes the savings that name it, and pays for the thing itself", { budget: 2000000, entries: [entry("l", day(2), 500, "lunch")] }, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Set a goal" }).click()
  await sheet(page).getByLabel("What it's for").fill("Laptop")
  await sheet(page).getByLabel("How much it takes, in pesos").fill("30000")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  await page.keyboard.press("Escape")
  await tab(page, "Today")
  await line(page).fill("save 25000 laptop")
  await page.getByText("Laptop then has ₱25,000 of ₱30,000").waitFor()
  await line(page).press("Enter")
  await line(page).fill("laptop 30000 from savings")
  await page.getByText("₱25,000 of it from Laptop").waitFor()
  await line(page).press("Enter")
  await page.getByText("Spent ₱5,000").waitFor()
  await page.getByText("Finished with that goal?").waitFor()
  await page.getByRole("button", { name: "Yes" }).click()
  const { entries, goals } = await stored(page)
  const bought = entries.find((e) => e.note === "laptop" && e.category === "shopping")
  assert.deepEqual([bought.amount, bought.covered, bought.goal, goals[0].done], [3000000, 2500000, goals[0].id, day(10)])
  // Changing something else about it leaves what paid for it alone.
  await page.getByRole("listitem").filter({ hasText: "₱25,000 of it from Laptop" }).click()
  await sheet(page).getByLabel("What it was").fill("laptop and bag")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  const after = (await stored(page)).entries.find((e) => e.note === "laptop and bag")
  assert.deepEqual([after.covered, after.goal], [2500000, goals[0].id])
})

/** Two months of lunches and rides, paid twice a month. */
const steady = {
  budget: 1500000,
  entries: [
    ...["10", "11", "12"].flatMap((m) =>
      Array.from({ length: m === "12" ? 9 : 30 }, (_, i) => `2026-${m}-${String(i + 1).padStart(2, "0")}`).flatMap((d) => [
        entry(`l${d}`, d, 150, "lunch"),
        entry(`j${d}`, d, 40, "jeep", { category: "transport" }),
      ])
    ),
    ...["2026-10-15", "2026-10-30", "2026-11-15", "2026-11-30"].map((d) => entry(`p${d}`, d, 9000, "salary", { income: true, category: "income" })),
  ],
}
await flow("Tally answers a question, and stops bringing up what it's told to", steady, async (page) => {
  await tab(page, "Insights")
  await page.getByRole("group", { name: "Or ask" }).getByRole("button").first().click()
  await page.getByRole("group", { name: "Or ask" }).getByRole("button", { expanded: true }).waitFor()
  await page.getByRole("button", { name: "Choose what Tally watches" }).click()
  await sheet(page).getByText("What's due, new prices").click()
  assert.deepEqual((await stored(page)).muted, ["bills"])
})

await flow("a tip marked as not useful comes back with Undo, with the answer it had before", steady, async (page) => {
  await tab(page, "Insights")
  const tip = page.getByRole("heading", { name: "Decide on your 13th month pay now" })
  const why = () => page.getByRole("button", { name: "Why?" }).first().click()
  const answer = (name) => page.getByRole("button", { name, exact: true }).click()
  const votes = async () => [(await stored(page)).votes ?? [], (await second(page)).current.votes ?? []].map((all) => all.map((v) => v.vote))
  const back = async () => {
    await answer("Not useful")
    await tip.waitFor({ state: "detached" })
    await stored(page)
    await answer("Undo")
    await tip.waitFor()
    // The second copy has had the vote by now, and mustn't put it back.
    await page.waitForTimeout(400)
    await page.reload()
    await tab(page, "Insights")
    await tip.waitFor()
    await why()
  }
  await why()
  await back()
  assert.deepEqual(await votes(), [[], []])
  await answer("Useful")
  await back()
  await page.getByText("Thanks, noted").waitFor()
  assert.deepEqual(await votes(), [[1], [1]])
})

await flow("money news shows when it's switched on, goes when it's switched off, and is never fetched before", coffees, async (page) => {
  let asked = 0
  const items = [1, 2].map((n) => ({
    id: `/${n}`,
    topic: n === 1 ? "fares" : "banks",
    title: n === 1 ? "Jeepney fare stays <b>for now</b>" : "Banks end transfer fees",
    url: `https://www.gmanetwork.com/news/${n}`,
    source: "GMA News Online",
    at: "2026-12-09T00:00:00.000Z",
  }))
  await page.route("**/api/news", (route) => (asked++, route.fulfill({ json: { v: 1, at: "2026-12-10T00:00:00.000Z", items } })))
  await tab(page, "Insights")
  await page.waitForTimeout(300)
  assert.equal(asked, 0)
  const news = async () => {
    await page.getByRole("button", { name: "Choose what Tally watches" }).click()
    await sheet(page).getByText("Money news").click()
    await page.keyboard.press("Escape")
  }
  await news()
  await page.getByText("Banks end transfer fees").waitFor()
  assert.equal(await page.getByRole("link", { name: /Banks end/ }).getAttribute("href"), "https://www.gmanetwork.com/news/2")
  for (const name of ["Today", "Insights", "Budget", "Insights"]) await tab(page, name)
  assert.equal(asked, 1, "not again within six hours")
  await news()
  await page.getByText("Banks end transfer fees").waitFor({ state: "detached" })
  assert.equal(await page.evaluate(() => localStorage.getItem("tally:news")), null)
})

// Keeping the notebook safe.

/** Fills the rest of the phone's quick storage, down to the last few bytes. */
const fillUp = (page) =>
  page.evaluate(() => {
    let text = ""
    for (let n = 2 ** 22; n >= 8;) {
      try {
        localStorage.setItem("junk", text + "x".repeat(n))
        text += "x".repeat(n)
      } catch {
        n >>= 1
      }
    }
  })

await flow("lines kept only in the second copy come back when the first one was full", coffees, async (page) => {
  await page.waitForTimeout(400)
  await fillUp(page)
  await type(page, "taho 50")
  await type(page, "fishball 30")
  await page.getByText(/storage for Tally is full/).waitFor()
  assert.equal((await stored(page)).entries.length, 5, "the first copy couldn't take them")
  await page.reload()
  for (const note of ["taho", "fishball"]) await page.getByRole("listitem").getByText(note).waitFor()
  await type(page, "isaw 20")
  await page.waitForTimeout(400)
  assert.deepEqual(notes((await second(page)).current).slice(-3), ["taho", "fishball", "isaw"])
  await page.evaluate(() => localStorage.removeItem("junk"))
  await type(page, "banana cue 25")
  assert.equal((await stored(page)).entries.length, 9)
  await page.getByText(/storage for Tally is full/).waitFor({ state: "detached" })
})

/** IndexedDB that takes its time, or doesn't answer the first time it's asked. */
const slowly = (context, how) =>
  context.addInitScript((how) => {
    const open = indexedDB.open.bind(indexedDB)
    let asked = 0
    indexedDB.open = (...args) => {
      const real = open(...args)
      const first = ++asked === 1
      Object.defineProperty(real, "onsuccess", { set: (f) => real.addEventListener("success", (e) => (how === "late" ? setTimeout(() => f(e), 1200) : first || f(e))) })
      return real
    }
  }, how)

for (const [how, wait] of [
  ["late", 2000],
  ["never the first time", 4500],
])
  await flow(`a line typed before the second copy answers joins it, never replaces it (it answers ${how})`, coffees, async (page, context) => {
    await type(page, "taho 50")
    await page.waitForTimeout(500)
    await page.evaluate(() => localStorage.removeItem("tally:v1"))
    await slowly(context, how)
    await page.reload()
    await type(page, "lugaw 45")
    await page.waitForTimeout(wait)
    if (how !== "late") await type(page, "isaw 20")
    await page.getByText(/brought back 6 entries/).waitFor()
    await page.waitForTimeout(400)
    const all = [...coffees.entries.map((e) => e.note), "taho", "lugaw", ...(how === "late" ? [] : ["isaw"])].sort()
    assert.deepEqual(notes(await stored(page)).sort(), all)
    assert.deepEqual(notes((await second(page)).current).sort(), all)
  })

await flow("with the first copy full, a line typed before the second one answers still gets there", coffees, async (page, context) => {
  await page.waitForTimeout(400)
  await fillUp(page)
  await slowly(context, "late")
  await page.reload()
  await type(page, "taho 50")
  await page.waitForTimeout(3000)
  assert.deepEqual(notes((await second(page)).current).at(-1), "taho")
  await page.reload()
  await page.getByRole("listitem").getByText("taho").waitFor()
})

await flow("a line only one tab could keep isn't lost when the other one saves", coffees, async (page, context) => {
  await page.waitForTimeout(400)
  await fillUp(page)
  await type(page, "taho 50")
  await page.waitForTimeout(400)
  await page.evaluate(() => localStorage.removeItem("junk"))
  // The other tab was open before that line, and saves without it.
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem("tally:v1"))
    d.entries.push({ ...d.entries[0], id: "other", note: "isaw", createdAt: Date.now() })
    const frame = document.body.appendChild(document.createElement("iframe"))
    frame.contentWindow.localStorage.setItem("tally:v1", JSON.stringify(d))
  })
  await page.waitForTimeout(600)
  for (const copy of [await stored(page), (await second(page)).current]) assert.deepEqual(notes(copy).slice(-2).sort(), ["isaw", "taho"])
})

await flow("two tabs with the same notebook come to rest", coffees, async (page, context) => {
  const other = await context.newPage()
  await other.goto(url)
  await type(page, "taho 50")
  await type(other, "isaw 20")
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    window.writes = 0
    addEventListener("storage", () => window.writes++)
  })
  await page.waitForTimeout(700)
  assert.equal(await page.evaluate(() => window.writes), 0)
  assert.deepEqual(
    notes(await stored(page))
      .slice(-2)
      .sort(),
    ["isaw", "taho"]
  )
})

await flow("a copy that goes bad while the app is open is kept beside the notebook, not written over", coffees, async (page) => {
  await page.waitForTimeout(400)
  await page.evaluate(() => localStorage.setItem("tally:v1", '{"entries":[{"id":"half'))
  await type(page, "taho 50")
  assert.equal((await stored(page)).entries.length, 6)
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => localStorage[k] === '{"entries":[{"id":"half').length), 1)
})

await flow("a file too deep to be a backup is refused", coffees, async (page) => {
  await settings(page)
  const deep = `{"app":"tally","version":2,"budget":0,"entries":${JSON.stringify(coffees.entries)},"extra":${"[".repeat(5000)}${"]".repeat(5000)}}`
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(deep) })
  await notice(page)
    .getByText(/isn't a Tally backup/)
    .waitFor()
})

await flow("a notebook from a newer version keeps what this one doesn't know", null, async (page, context) => {
  const goals = [{ id: "g1", name: "Laptop", amount: 4500000, at: 3 }]
  const vet = entry("v", day(10), 900, "vet", { category: "pets" })
  const newer = { ...coffees, trips: goals, entries: [...coffees.entries, vet, entry("w", day(10), 300, "dog food", { trip: "g1" })] }
  await page.evaluate((d) => localStorage.setItem("tally:v1", JSON.stringify(d)), newer)
  await page.reload()
  await page.getByText(/couldn't read 1 line/).waitFor()
  await type(page, "taho 50")
  await page.getByRole("listitem").getByText("dog food").click()
  await sheet(page).getByLabel("What it was").fill("dog treats")
  await sheet(page).getByRole("button", { name: "Save" }).click()
  const whole = (d) => {
    assert.deepEqual(d.trips, goals)
    assert.deepEqual(d.unread, [vet])
    assert.deepEqual(notes(d).slice(-2), ["dog treats", "taho"])
    assert.equal(d.entries.find((e) => e.id === "w").trip, "g1")
  }
  whole(await stored(page))
  whole((await second(page)).current)
  await page.reload()
  await page.waitForTimeout(500)
  assert.equal(await page.getByText(/couldn't read/).count(), 0, "said once")
  await settings(page)
  const [download] = await Promise.all([page.waitForEvent("download"), sheet(page).getByRole("button", { name: /^Back up/ }).click()]) // prettier-ignore
  whole(JSON.parse(readFileSync(await download.path(), "utf8")))
})

await flow("an unreadable copy is kept once, handed over as a file, and only then removed", null, async (page, context) => {
  const broken = '{"entries":[{"id":' + "x".repeat(200_000)
  await context.addInitScript(() => Object.defineProperty(window, "indexedDB", { value: { open: () => { throw new Error("blocked") } } })) // prettier-ignore
  await page.evaluate((text) => localStorage.setItem("tally:v1", text), broken)
  for (let i = 0; i < 3; i++) await page.reload()
  await page.getByText(/couldn't read the notebook/).waitFor()
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => localStorage[k].startsWith('{"entries":[{"id":x')).length)
  assert.equal(await kept(), 1)
  await type(page, "taho 50")
  await settings(page)
  const [download] = await Promise.all([page.waitForEvent("download"), sheet(page).getByRole("button", { name: /^Save the unreadable copy/ }).click()]) // prettier-ignore
  assert.equal(readFileSync(await download.path(), "utf8"), broken)
  assert.equal(await kept(), 1, "saving it doesn't remove it")
  await sheet(page)
    .getByRole("button", { name: /^Remove the unreadable copy/ })
    .click()
  assert.equal(await kept(), 0)
  assert.deepEqual(notes(await stored(page)), ["taho"])
})

await flow("each day's earlier version is the notebook as that day began, also when the app stays open", coffees, async (page, context) => {
  for (const d of [10, 11, 12]) {
    await context.clock.setFixedTime(new Date(`2026-12-${d}T10:00:00+08:00`))
    await type(page, `line${d} 10`)
    await page.waitForTimeout(300)
  }
  const { days } = await second(page)
  assert.deepEqual(
    days.map((s) => [s.day, s.data.entries.length]),
    [
      ["2026-12-10", 5],
      ["2026-12-11", 6],
      ["2026-12-12", 7],
    ]
  )
})

await flow("a restore says what else the file brings, and brings it", coffees, async (page) => {
  await settings(page)
  await give(page, {
    app: "tally",
    version: 2,
    ...coffees,
    budget: 2000000,
    budgets: { "2026-12": { amount: 2000000, at: 5 } },
    goal: { name: "Laptop", amount: 4500000 },
    stamps: { goal: 5 },
    planned: [{ id: "p", name: "Rent", amount: 650000, category: "bills", every: "month", from: "2026-12-15", at: 5 }],
  })
  await sheet(page)
    .getByText(/a budget, 1 goal and 1 bill/)
    .waitFor()
  await sheet(page).getByRole("button", { name: "Restore", exact: true }).click()
  await notice(page)
    .getByText(/Restored/)
    .waitFor()
  const d = await stored(page)
  assert.deepEqual([d.budget, d.goal.name, d.planned.length], [2000000, "Laptop", 1])
  await settings(page)
  await give(page, { app: "tally", version: 2, ...coffees })
  await sheet(page).getByText("Nothing new in it").waitFor()
})

await flow("a goal made in a tab and one made in the installed app are both there after a restore", null, async (page) => {
  const begin = async (goal, pesos) => {
    await type(page, "lunch 200")
    await tab(page, "Budget")
    await page.getByRole("button", { name: "Set a goal" }).click()
    await sheet(page).getByLabel("What it's for").fill(goal)
    await sheet(page).getByLabel("How much it takes, in pesos").fill("30000")
    await sheet(page).getByRole("button", { name: "Save" }).click()
    await page.keyboard.press("Escape")
    await sheet(page).waitFor({ state: "detached" })
    await tab(page, "Today")
    await type(page, `save ${pesos}`)
    return stored(page)
  }
  const inTab = await begin("Baguio trip", 700)
  await anew(page)
  await begin("Laptop", 5000)
  await settings(page)
  await give(page, inTab)
  await sheet(page).getByText("It also has 1 goal.").waitFor()
  await sheet(page).getByRole("button", { name: "Restore", exact: true }).click()
  // Each took the savings that name no goal, and still has its own.
  await tab(page, "Budget")
  await page.getByRole("button", { name: /Baguio trip.*₱700/ }).waitFor()
  await page.getByRole("button", { name: /Laptop.*₱5,000/ }).waitFor()
})

await flow("an old file adds its entries and leaves the budget and the goal here alone", { ...coffees, budget: 3000000, goal: { name: "Laptop", amount: 3000000 } }, async (page) => {
  await type(page, "taho 50")
  await settings(page)
  await give(page, { app: "tally", version: 1, budget: 900000, goal: { name: "Phone", amount: 900000 }, entries: [coffees.entries[0], entry("old", day(7), 60, "jeep", { category: "transport" })] })
  await sheet(page).getByRole("button", { name: "Restore", exact: true }).click()
  const d = await stored(page)
  assert.deepEqual([d.entries.length, d.budget, d.goal.name], [7, 3000000, "Laptop"])
})

await flow("logging what a balance found missing leaves the balance as it was typed", null, async (page, context) => {
  for (const [i, text] of ["balance 10000", "lunch 500", "balance 8500"].entries()) {
    await context.clock.setFixedTime(new Date(Date.parse(NOW) + i * 60_000))
    await type(page, text)
  }
  await page.getByRole("button", { name: "Log it" }).click()
  await tab(page, "Budget")
  await hand(page).getByText("₱8,500", { exact: true }).waitFor()
  await tab(page, "Today")
  await type(page, "taho 50")
  await tab(page, "Budget")
  await hand(page).getByText("₱8,450", { exact: true }).waitFor()
})

// Taking things back.

await flow("putting last month's rest in savings moves it today, after the balances typed before", november, async (page, context) => {
  await context.clock.setFixedTime(new Date("2026-12-05T10:00:00+08:00"))
  await type(page, "balance 10000")
  await type(page, "savings balance 5000")
  await context.clock.setFixedTime(new Date("2026-12-08T10:00:00+08:00"))
  await page.reload()
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Save it" }).click()
  await hand(page).getByText("₱8,000", { exact: true }).waitFor()
  assert.deepEqual([(await stored(page)).entries.at(-1).date, (await stored(page)).carry.months], [day(8), { "2026-12": "fresh" }])
  await page.getByRole("button", { name: "Undo" }).click()
  await hand(page).getByText("₱10,000", { exact: true }).waitFor()
  await page.getByRole("button", { name: "Save it" }).waitFor()
})

await flow("carrying over and starting fresh can both be taken back, now or later", november, async (page) => {
  await tab(page, "Budget")
  for (const choice of ["Carry it over", "Start fresh"]) {
    await page.getByRole("button", { name: choice }).click()
    await page.getByRole("button", { name: choice }).waitFor({ state: "detached" })
    await page.getByRole("button", { name: "Undo" }).click()
    await page.getByRole("button", { name: choice }).waitFor()
  }
  // November's rent, seen once, is likely to come again.
  await page.getByText("of ₱10,000. ₱8,000 is for likely bills, so ₱1,500 is free to spend", { exact: true }).waitFor()
  await page.getByRole("button", { name: "Start fresh" }).click()
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await sheet(page).getByRole("button", { name: "Ask again" }).click()
  await sheet(page).getByRole("button", { name: "Close" }).click()
  await page.getByRole("button", { name: "Start fresh" }).waitFor()
})

const limited = { ...coffees, budget: 1000000, budgets: { "2026-12": { amount: 1000000, at: 5, limits: { food: 300000 } } } }
await flow("removing the budget can be undone, with its limits", limited, async (page) => {
  await tab(page, "Budget")
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await sheet(page).getByRole("button", { name: "Remove the budget" }).click()
  await page.getByText("Give December a budget").waitFor()
  await page.getByRole("button", { name: "Undo" }).click()
  await page.getByText("of ₱10,000", { exact: true }).waitFor()
  const { amount, limits } = (await stored(page)).budgets["2026-12"]
  assert.deepEqual([amount, limits], [1000000, { food: 300000 }])
})

await flow("marking an old line as lent can be undone", { ...coffees, entries: [...coffees.entries, entry("l", day(5), 500, "ana borrowed", { category: "other" })] }, async (page) => {
  const lent = async () => (await stored(page)).entries.find((e) => e.id === "l").people
  await tab(page, "Insights")
  await page.getByRole("button", { name: "Mark it" }).click()
  assert.deepEqual(await lent(), [{ name: "Ana", amount: 50000 }])
  await page.getByRole("button", { name: "Undo" }).click()
  assert.equal(await lent(), undefined)
})

await flow("something logged and deleted on the same day can still come back days later", null, async (page, context) => {
  await type(page, "shoes 2500")
  await page.getByRole("listitem").getByText("shoes").click()
  await sheet(page).getByRole("button", { name: "Delete" }).click()
  await page.waitForTimeout(300)
  await context.clock.setFixedTime(new Date("2026-12-13T10:00:00+08:00"))
  await page.reload()
  await settings(page)
  await sheet(page)
    .getByRole("button", { name: /^Recently deleted/ })
    .click()
  await sheet(page).getByRole("button", { name: "Bring back shoes" }).click()
  await sheet(page)
    .getByRole("button", { name: /^Recently deleted/ })
    .waitFor({ state: "detached" })
  const [e] = (await stored(page)).entries
  assert.deepEqual([e.note, e.date], ["shoes", day(10)])
})

await flow("a message about the last line is gone once the next one is saved", coffees, async (page) => {
  await type(page, "coffee 1200")
  await notice(page)
    .getByText(/An extra zero/)
    .waitFor()
  await type(page, "lunch 150")
  await page.getByRole("listitem").getByText("lunch").waitFor()
  assert.equal(await page.getByText(/An extra zero/).count(), 0)
})

await flow("a message in a sheet never covers its last buttons", coffees, async (page) => {
  await page.getByRole("button", { name: "Previous day" }).click()
  await type(page, "taho 50")
  await type(page, "isaw 20")
  await page.getByRole("listitem").getByText("taho").click()
  await sheet(page).getByRole("button", { name: "Delete" }).click()
  await sheet(page).waitFor({ state: "detached" })
  await page.getByRole("listitem").getByText("isaw").click()
  await sheet(page).getByRole("button", { name: "Undo" }).waitFor()
  await sheet(page).getByRole("button", { name: "Delete" }).click({ timeout: 2000 })
  await page.getByRole("listitem").getByText("isaw").waitFor({ state: "detached" })
})

await flow("correcting the category on a past day stays on that day", coffees, async (page) => {
  await page.getByRole("button", { name: "Previous day" }).click()
  await line(page).fill("zumbra 300")
  await page.getByRole("button", { name: /Change the category/ }).click()
  await sheet(page)
    .getByRole("button", { name: /^Leisure/ })
    .click()
  await sheet(page).waitFor({ state: "detached" })
  await page.getByRole("listitem").getByText("zumbra").waitFor()
  await page.getByText("9 December").waitFor()
  assert.equal(await line(page).inputValue(), "")
  assert.ok(await line(page).evaluate((el) => el === document.activeElement), "ready for the next line")
  // Typed on today's page for another day, it says where it went.
  await page.getByRole("button", { name: "Next day" }).click()
  await line(page).fill("yesterday zumbra 300")
  await page.getByRole("button", { name: /Change the category/ }).click()
  await sheet(page)
    .getByRole("button", { name: /^Leisure/ })
    .click()
  await notice(page).getByText("Saved to 9 December.").waitFor()
})

await flow("a sheet that can't load says so, and messages after it still show", null, async (page, context) => {
  await context.route(/SheetHost-/, (route) => route.abort())
  await page.reload()
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await notice(page).getByText("This part didn't open. Your entries are safe.").waitFor()
    await page.getByRole("button", { name: "Try again" }).waitFor()
    await type(page, "balance 100")
    await notice(page)
      .getByText(/In hand: ₱100/)
      .waitFor()
  }
})

await flow("focus goes into a sheet, stays there, and comes back to what opened it", coffees, async (page) => {
  const inside = () => page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))
  const opener = page.getByRole("button", { name: /^Settings/ })
  for (const open of [opener, page.getByRole("button", { name: "Search", exact: true })]) {
    await open.focus()
    await page.keyboard.press("Enter")
    await sheet(page).waitFor()
    await page.waitForTimeout(400)
    for (let i = 0; i < 12; i++) {
      assert.ok(await inside(), `after ${i} tabs`)
      await page.keyboard.press("Tab")
    }
    await page.keyboard.press("Escape")
    await sheet(page).waitFor({ state: "detached" })
    await page.waitForTimeout(100)
    assert.ok(await open.evaluate((el) => el === document.activeElement), "back where it was")
  }
  await opener.press("Enter")
  await sheet(page).getByRole("button", { name: "Bills" }).press("Enter")
  await sheet(page).getByRole("heading", { name: "Bills" }).waitFor()
  assert.ok(await inside(), "in the sheet that took its place")
  await page.keyboard.press("Escape")
  await sheet(page).waitFor({ state: "detached" })
  await page.waitForTimeout(100)
  assert.ok(await opener.evaluate((el) => el === document.activeElement), "and still back to the first one")
})

await flow("a half-typed line survives a reload, on the day it was for", coffees, async (page) => {
  await page.getByRole("button", { name: "Previous day" }).click()
  await line(page).fill("lunch 15")
  await page.reload()
  assert.equal(await line(page).inputValue(), "lunch 15")
  await page.getByText("9 December").waitFor()
  await line(page).press("Enter")
  await page.reload()
  assert.equal(await line(page).inputValue(), "")
  assert.equal((await stored(page)).entries.at(-1).date, day(9))
})

await flow(
  "after one visit it opens and saves with no connection",
  coffees,
  async (page, context) => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
    await context.setOffline(true)
    await page.reload()
    await type(page, "taho 50")
    await tab(page, "Budget")
    await page.getByText("Give December a budget").waitFor()
    await tab(page, "Insights")
    await settings(page)
    await sheet(page).getByText("Paper").click()
    await page.locator("html.light").waitFor()
    assert.equal((await stored(page)).entries.length, 6)
  },
  { worker: true }
)

await browser.close()
await new Promise((resolve) => server.httpServer.close(resolve))
if (failures.length) {
  console.log(`\n${failures.length} failed`)
  process.exit(1)
}
console.log("\nAll flows passed.")
