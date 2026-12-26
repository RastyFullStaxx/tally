# Architecture

Tally is an offline web app: React on the phone, two copies of the data in the phone's own storage, no server that knows
anything about you. The one function there is hands the same list of headlines to anyone who asks, for whoever switches news on.
The code is in layers, and each one only imports from the ones below it, except that whatever has a button calls `app/actions`.

```
api/news.ts    reads public feeds, answers with a short list (ADR 0012). Everything else works without it
src/
  app/         puts it together: App, what buttons do (actions), updates, code loaded later (chunks)
  screens/     one per tab: Today (with EntryLine), Budget, Insights
  sheets/      everything that slides up, one at a time, in SheetHost
  components/  shared parts; ui/ is the kit: Button, Card, Field, Choice, Bar
  store/       the only code that touches storage: the notebook, its second copy, this phone's choices, files, news
  sync/        signing in and syncing, built and switched off (ADR 0008)
  lib/         plain TypeScript: no React and, but for `theme.ts`, no DOM. Tested under Node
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
| `parse.ts` | Reading a typed line: one entry, several, or a pasted list. The parts it's made of are in `line/` |
| `line/` | `amounts.ts` what a word is worth, `prices.ts` which numbers are prices, `money-words.ts` what the words say about the money, `pieces.ts` cutting a line into what it says, `receipt.ts` one receipt over categories, `people-line.ts` who lent, paid back or shared, `payer.ts` who paid when it wasn't you, `goal-line.ts` savings, `when.ts` days |
| `words.ts`, `classifier.ts` | The words Tally knows, and learning yours (ADR 0002) |
| `items.ts` | What an entry is about: "grab home" is Grab |
| `book.ts` | One pass over the entries that every total reads |
| `categories.ts` | The built-in categories with your names, your own, and which key an entry is filed under (ADR 0009) |
| `budget.ts`, `set-budget.ts`, `people.ts`, `reminder.ts`, `cash.ts` | Budgets and carry-over; who owes whom, and a reminder to them; money in hand (ADR 0005) |
| `goals.ts` | One pot of savings shared by goals: what each holds, what a month asks for, when it gets there (ADR 0010) |
| `bills.ts`, `bills-ahead.ts`, `forecast.ts` | Bills found by their dates, and what they come to in a month; the month's likely total and its range (ADR 0006) |
| `pay.ts` | When pay comes, and what has to last until then. Today and the advisor both go by it (ADR 0011) |
| `needs.ts` | What a day of needs costs, which Today and the advisor both go by, and the big buys that aren't everyday life (ADR 0011) |
| `advice/` | `facts.ts` works everything out once; `safety.ts`, `saving.ts` and `habits.ts` turn it into cards, `rules.ts` picks which show; `afford.ts` and `ask.ts` answer questions; `sources.ts` holds official rules with an end date (ADR 0011, 0012) |
| `news.ts` | Checks the list again, and picks the three that matter to this notebook |
| `search.ts` | Words, amounts, dates and typos over an index |
| `ledger.ts`, `changes.ts`, `editing.ts`, `own-categories.ts`, `several.ts`, `merge.ts`, `backup.ts`, `back-to.ts` | Changes the first line needs, and those the other screens make, what an edit does to other people's parts and says after, those to your own categories and to several entries at once, merging two copies, files in and out, and taking a restore back (ADR 0004) |

## Rules that keep it easy to change

- **Money rules live in `lib/`** as functions from data to data. Screens call them and never work a sum out themselves.
- **Totals come from the Book**, never from `entry.amount`: that's the money that moved, not what was yours. Whether a bill is paid goes by
  all of it (`payments` in the Book), also what savings paid or others owe you.
- **Changes go through `change(d => next)`**, with a function from `ledger.ts` or one of the files built on it, which stamps them. An unstamped change can be
  undone by a merge.
- **The stored shape only grows by optional fields.** `readData` in `merge.ts` rebuilds whatever comes from outside. What it doesn't know it
  carries along untouched, and an item it can't read goes in `unread`, so an older build never erases what a newer one added. A new field is
  still added to the type, its list of `fields`, `readData` and `merge`, or it's carried without being checked or merged properly.
- **Dates are the phone's local day**, through `dates.ts`. Never `toISOString()`.
- **A new rule for the advisor** goes beside the others about the same thing, reads only `Facts`, and gets its place in `rules.ts`. The tests hold
  its length, and that no two cards disagree.
- **A figure from outside** goes in `advice/sources.ts` with its source and the last day it may be shown.

## Checks

| Command | Checks |
| --- | --- |
| `npm test` | Everything in `lib/` and `sync/`, the design floors |
| `FUZZ=1 npm test` | The same, with new and many more random notebooks in `tests/money.test.ts`, and five times as many random lines |
| `npm run build && npm run sizes` | Types, those of the tests included, and what a first visit downloads |
| `npm run lint` | The code, and that no folder imports what it shouldn't: `lib` only itself, `store` nothing above it, components no screens |
| `npm run e2e` | The main flows in a browser, with real storage and the security headers from `vercel.json`. CI runs it, with the sizes, in a job of its own |
| `npm run eval:classifier`, `eval:forecast`, `eval:bills` | How good the guesses are, on made-up people. CI runs the last two, which stop when they get worse |
| `npm run bench` | Search at 40,000 entries |
| `npm run facts` | Which official figures are due to be checked by a person |
| `npm run check:vault` | The account's database rules on a throwaway Postgres, tried as another account. Run it after any change in `supabase/` |

`node scripts/sample-notebook.ts > sample.json` makes twelve weeks of a made-up life to try things on. Real notebooks never go in this
repository.
