// `npm run facts`: the outside facts Tally cites that expire within 45 days, or already have. Open each page, then move its
// `checked` and `until` in src/lib/advice/sources.ts, or take the fact out. Run it at the start of a month and before a release.
import { daysBetween, localDate } from "../src/lib/dates.ts"
import { FACTS } from "../src/lib/advice/sources.ts"

const today = localDate()
const due = Object.entries(FACTS)
  .map(([id, f]) => ({ id, ...f, left: daysBetween(today, f.until) }))
  .filter((f) => f.left <= 45)
  .sort((a, b) => a.left - b.left)
for (const f of due) console.log(`${f.left < 0 ? `expired ${-f.left} days ago` : `${f.left} days left`}  ${f.id}: ${f.line}\n    ${f.url}`)
if (!due.length) console.log(`All ${Object.keys(FACTS).length} facts hold for more than 45 days.`)
