# ADR 0002: Learning on the phone: a category guesser that knows words and learns yours

Status: accepted (2026-10-13), the guesser replaced 2026-12-25. Tips and the forecast moved to ADR 0006.

## Context

- Picking a category is the slowest part of writing an entry down. A good first guess makes it no work at all.
- ADR 0001 still holds: offline, free, and no spending data leaves the phone.
- The first version was a Naive Bayes classifier with a short keyword list as a weak prior. It scored 97% on its own
  benchmark and did much worse on notes it hadn't been tuned on. Two reasons:
  - **It learned how often you use a category.** After three leisure entries, a new coffee shop was Leisure.
  - **The list knew too little.** A new notebook has nothing else to go by, and most first-time notes fell to Other.

## Decision

**Two things say what a word means: the word list and your own entries** (`src/lib/words.ts`, `src/lib/classifier.ts`).

- **A real word list.** About 1,200 phrases in English and Tagalog: places (`PLACES`), things (`THINGS`) and other
  spellings of both. One spelling each. `canonical()` finds the plurals, joined words and nicknames.
- **The list is worth 2.5 of your entries.** Two odd entries don't move Starbucks out of Food, three do.
- **Each word votes on its own**, and a word that is surer of one category votes louder. How often you use a category
  counts for nothing, so a note of unknown words is Other and says it isn't sure.
- **Things say more than places** ("7-eleven load" is a load), unless you've moved the place yourself.
- **Details count half:** words after "to", "for" or "sa", and where a ride went.
- **Your newest entries count most**, by a 90-day half-life among your own. A habit doesn't fade because you stopped.
- **The guess, in order:** an exact repeat of a note → the vote → a word spelled almost like one Tally knows → Other.
- **Nothing is stored.** The model is rebuilt from the entries when they change, so there's nothing to migrate and a
  correction counts from the next line on.

Loans, savings and receipts in several parts teach nothing: they have no single category. Income is remembered by its
exact note only.

## Measuring it

`npm run eval:classifier` replays five made-up people, three times each. Every entry is guessed from the ones before it.
It also checks the word list alone against 284 notes written before the list was.

| | Before | Now |
| --- | --- | --- |
| Word list alone, held-out notes | 22.2% | 99.6% |
| First 100 entries | 65.7% | 91.3% |
| First-time notes among them | 47.8% | 86.8% |
| After the first 100 | 81.2% | 96.2% |
| First-time notes there | 52.6% | 90.7% |

**Read these as an upper bound.** The held-out notes and the list have the same author, so they share a vocabulary. A
real notebook has odder words and scores lower. What carries over is the direction, and the first weeks gain the most.

Taking out one rule at a time, only matching by spelling matters much on its own (4 points in the first 100 entries).
Every other number moves a score by about a point, so nothing rests on fine tuning.

## Consequences

- **Cost.** Training on 6,000 entries takes about 10 ms on a desktop, less than half of the old model's time. A guess
  that reaches the spelling step takes up to 2 ms.
- **An exact repeat always wins.** A note saved as Other once stays Other until you change it.
- **A place of your own can outvote a thing.** After ten groceries at "aling cora", "aling cora load" is Groceries.
- **The list needs care.** A phrase may appear once, in one spelling; `tests/words.test.ts` checks it.

## Alternatives considered

- **A cloud model.** It needs the network and a paid key, and sends spending data to a third party.
- **A trained model in the browser** (TensorFlow.js, ONNX). Megabytes in an app that has to open offline, to guess
  between eight categories.
- **Similarity by three-letter pieces**, used before. It matched words by their endings: "walking" with "parking".
- **The amount as a signal.** It didn't help and slightly hurt the first 100 entries. It decides one case: water under
  ₱100 is a drink, above it a bill.

## Revisit when

- Entries pass about 20,000, or training is noticeable on the phone. Then train as entries are added.
- Another language is needed: the list is the part that knows any.
