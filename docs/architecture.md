# Architecture

Tally is a static, offline web app: React on the phone, two copies of the data in the phone's own storage, no server. The
code is in layers, and each one only imports from the ones below it.

```
src/
  app/         puts it together: App, what buttons do (actions), updates, code loaded later (chunks)
  screens/     one per tab: Today (with EntryLine), Budget, Insights
  sheets/      everything that slides up, one at a time, in SheetHost
  components/  shared parts; ui/ is the kit: Button, Card, Field, Choice, Bar
  store/       the only code that touches storage: the notebook, its second copy, this phone's choices, files
  sync/        signing in and syncing, built and switched off (ADR 0008)
  lib/         plain TypeScript: no React, no DOM, no clock. Tested under Node
```

## How a line becomes a figure

```
"dinner 1200 split 3"
   parse.ts      reads it: ₱1,200, Food, ₱800 of it other people's
   ledger.ts     adds the entry, stamped with the time
   notebook.ts   shows it at once, then writes both copies
   book.ts       your ₱400, in Food, on that day        ← every total starts here
   budget.ts, forecast.ts, bills.ts, advice/            ← what's left, what's likely, what to do
```

## `lib/`, the core

| Module | Owns |
| --- | --- |
| `model.ts` | The stored shape, the categories, and what counts as spending, income or neither |
| `parse.ts`, `people-line.ts`, `when.ts` | Reading a typed line: amounts, splits, people, dates, balances |
| `words.ts`, `classifier.ts` | The words Tally knows, and learning yours (ADR 0002) |
| `items.ts` | What an entry is about: "grab home" is Grab |
| `book.ts` | One pass over the entries that every total reads |
| `budget.ts`, `people.ts`, `cash.ts` | Budgets and carry-over; who owes whom; money in hand (ADR 0005) |
| `bills.ts`, `forecast.ts` | Bills found by their dates; the month's likely total and its range (ADR 0006) |
| `advice/` | Facts, the rules that read them, "Can I afford it?" |
| `search.ts` | Words, amounts, dates and typos over an index |
| `ledger.ts`, `merge.ts`, `backup.ts` | Changes, merging two copies, files in and out (ADR 0004) |

## Rules that keep it easy to change

- **Money rules live in `lib/`** as functions from data to data. Screens call them and never work a sum out themselves.
- **Totals come from the Book**, never from `entry.amount`: that's the money that moved, not what was yours. Whether a bill is paid goes by
  all of it (`payments` in the Book), also what savings paid or others owe you.
- **Changes go through `change(d => next)`**, with a function from `ledger.ts` or `budget.ts` that stamps them. An unstamped change can be
  undone by a merge.
- **The stored shape only grows by optional fields.** `readData` in `merge.ts` rebuilds whatever comes from outside. What it doesn't know it
  carries along untouched, and an item it can't read goes in `unread`, so an older build never erases what a newer one added. A new field is
  still added to the type, its list of `fields`, `readData` and `merge`, or it's carried without being checked or merged properly.
- **Dates are the phone's local day**, through `dates.ts`. Never `toISOString()`.
- **A new rule for the advisor** goes in `advice/rules.ts` with the facts it needs, in its place in the order. The tests hold its length.

## Checks

| Command | Checks |
| --- | --- |
| `npm test` | Everything in `lib/` and `sync/`, the design floors |
| `FUZZ=1 npm test` | The same, with new and many more random notebooks and lines in `tests/money.test.ts` |
| `npm run build && npm run sizes` | Types, and what a first visit downloads |
| `npm run e2e` | The main flows in a browser, with real storage and the security headers from `vercel.json`. CI runs it, with the sizes, in a job of its own |
| `npm run eval:classifier`, `eval:forecast`, `eval:bills` | How good the guesses are, on made-up people |
| `npm run bench` | Search at 40,000 entries |
| `npm run check:vault` | The account's database rules on a throwaway Postgres, tried as another account. Run it after any change in `supabase/` |

`node scripts/sample-notebook.ts > sample.json` makes twelve weeks of a made-up life to try things on. Real notebooks never go in this
repository.
