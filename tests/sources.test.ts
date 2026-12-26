// The shape of the outside facts, and that an expired one is never shown. Not whether today's are still good: that's
// `npm run facts`, because a date passing must never stop an unrelated release.
import assert from "node:assert/strict"
import test from "node:test"
import { fact, FACT_GROUPS, FACTS, type FactId } from "../src/lib/advice/sources.ts"
import { daysBetween, isRealDay, shiftDay } from "../src/lib/dates.ts"

test("every fact has a source, a link and an end, and fits its line", () => {
  for (const [id, f] of Object.entries(FACTS)) {
    assert.ok(f.line.length <= 110 && f.source.length <= 24, `${id}: ${f.line.length} and ${f.source.length} characters`)
    assert.match(f.url, /^https:\/\//, id)
    assert.ok(isRealDay(f.checked) && isRealDay(f.until), id)
    const lasts = daysBetween(f.checked, f.until)
    assert.ok(lasts > 0 && lasts <= 366, `${id} holds for ${lasts} days`)
  }
  assert.deepEqual(FACT_GROUPS.flatMap(([, ids]) => ids).sort(), Object.keys(FACTS).sort())
})

test("a fact shows from the day it was checked to its last day, and not on a phone whose clock is behind", () => {
  for (const id of Object.keys(FACTS) as FactId[]) {
    const { checked, until } = FACTS[id]
    assert.equal(fact(id, shiftDay(until, 1)), null)
    assert.equal(fact(id, shiftDay(checked, -1)), null)
    assert.ok(fact(id, until))
  }
  assert.equal(fact("water", "2026-12-25"), null, "not before it starts")
})
