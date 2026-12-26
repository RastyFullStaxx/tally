# Tally

A money notebook for the phone. Type `jollibee 245` and it's saved, in the right category. Budget says what's left. Insights tells you the
one thing worth knowing. It works offline, and everything stays on the phone.

## What you can type

| Line                                                                                           | What it does                                                                                                 |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `coffee 120`, `120 coffee`, `grab 1,250.50`, `rent 12k`                                        | An expense. The largest number is the amount                                                                 |
| `lunch 150, coffee 90`                                                                         | Two entries                                                                                                  |
| `+25000 salary`                                                                                | Money that came in                                                                                           |
| `save 1000`, `ipon 1000 laptop`, `save 500 laptop, 300 japan`                                  | Into savings, for the goal it names. Not spending                                                            |
| `withdraw 500`, `withdraw 500 laptop`, `transfer 500 from laptop to japan`                     | Back out of savings, or from one goal to another                                                             |
| `laptop 45000 from savings`, `laptop 45000, 30000 from savings`, `ticket 8000 from japan trip` | Something bought that savings paid for. What they cover stays out of the month's budget                      |
| `yesterday grab 120`, `lunch 150 kahapon`, `dec 20 gifts 900`, `3 days ago load 100`           | Another day. One still to come, like `dentist dec 18 1500`, is kept with your bills and not counted as spent |
| `puregold 2000: food 1500, health 500`                                                         | One receipt, several categories. `puregold 2000: medicine 500` leaves the rest as groceries                  |
| `dinner 1200 split 3`, `dinner 1200 split with ana, ben`, `dinner 1200 ana owes 500`           | A shared bill. Only your share counts, and Tally keeps who owes the rest                                     |
| `dinner 1200 split 3 ana paid`, `lunch 150 paid by ana`, `i owe ana 400 for dinner`            | Somebody else paid. Your share is spent, and it's owed to them                                               |
| `ana borrowed 500`, `lent ana 500`, `ana owes me 500`, `utang ni ana 500`                      | Lent. Not spending                                                                                           |
| `borrowed 500 from mama`, `utang kay mama 500`                                                 | Borrowed. Not income                                                                                         |
| `ana paid 500`, `paid back mama 500`                                                           | Settles it                                                                                                   |
| `refund 500 lazada`                                                                            | Comes off what you spent there                                                                               |
| `balance 12000`, `savings balance 30000`                                                       | What you really have. Tally counts from it and shows what wasn't logged                                      |
| `budget 20000`, `food budget 5000`, `budget january 18000`                                     | Opens the budget with it filled in, to check and save                                                        |

Pasting several lines adds them all, copied out of a chat too. After midnight, one tap writes on the day before. The chips under the line are what you log most: tap one, fix the amount, save. A wrong category is one tap
on its chip, and the next guess is better for it.

## Budget

- One amount a month, kept until you change it. Months before a change keep the budget they had.
- **What's left over can carry into the next month**, once or every month. It's always shown on its own line. At most a month's budget goes
  forward and at most half is taken back. A month with a week or more of blank days asks first: they may have cost something.
- Limits for the categories you'd like to watch. The rest share "everything else".
- Bills are found from your payments or added by hand, and the daily amount leaves room for them. Tap one to change it.
- An installment is a bill with a number of payments. It counts them down, says what's left to pay, and stops by itself.
- **Savings goals**, as many as you like: a name, and if you want an amount with a date, or an amount a month. They share one pot, so the
  parts always add up. One can be kept back from the budget before anything is spent.
- What people owe you, and what's in hand.
- Tap an entry to change it. Tally says what changed, with an Undo. A friend's part follows a corrected amount, and moving one 7-eleven to Groceries
  offers to move the others.
- Budget goes one month ahead, to plan it. A change can hold for one month only.

## Categories

Eight to start with. Rename them, stop using one, or add up to twelve of your own with a picture. A new one can take the past entries that name it, and one
for your family takes what was sent home.
Mark one as a need, and Tally won't suggest spending less on it.

## Insights

A sentence on how the month is likely to end, a chart, and at most three cards. The advice looks ahead to your next payday, counts the bills on the way,
and knows December costs more. "Why?" shows the sums, and any official rule it rests on, with its source and the day it was checked.

**Can I afford it?** takes a price and checks it against the budget, your cash and your goals. Beside it are the questions your notebook can answer today:
whether money lasts until payday, what changed, what could give, how much to put aside.

"Choose what Tally watches" turns topics off, and money news on: up to three headlines about prices, fares and pay. It's off until you ask for it, and
nothing from the notebook is sent.

## Search

The round button beside the tabs. Words, amounts and dates together: `grab last month`, `over 500`, `medicine oct`, `245`. Typos are fine.

Or ask, in English, Tagalog or both: `when did i last go to jollibee`, `what did i eat yesterday`, `magkano nagastos ko last weekend`, `did i pay meralco
this month`, `jacket around 2000`. Around is 15% either way. `ana owes`, `utang ni ana` or `who owes me` says the balance on top, and a tap opens the
person's page.

A row of months over the results shows what the search came to in each: a category, a shop, a person, a goal. Tap one to see only that month.
For a trip, put the same word in every line, like `dinner baguio 890`, and Search adds them up.

**Select** marks several entries: it says what they come to, and moves them to another category or day, or deletes them. Each has an Undo.

A tap on a category's limit in Budget opens Search on what was spent there, with **Change limit** at the top.

Days can be open-ended or a weekday (`since dec 10`, `before november`, `weekend jollibee`), and `biggest december` or `cheapest lunch` sorts by amount. A goal's
name finds what it paid for, and `from savings` finds all of it.

## Your data

Two copies on the phone, and a daily snapshot for two weeks. If one copy loses something, the other brings it back by itself. An entry you deleted waits
in Settings for two weeks. Neither copy survives a lost phone or a deleted icon, so **make a backup**: tap the cat, then Back up. Restoring adds what's
missing, says first what else it changes, and never removes anything.

On an iPhone, use Tally from its Home Screen icon. A browser tab, or a chat app's own browser, keeps a separate notebook, which may be cleared. It needs iOS 16.4 or later.

## Developing

```
npm ci
npm run dev
npm test && npm run lint && npm run build
```

Node 24. The layers and rules are in [docs/architecture.md](docs/architecture.md), the look in [DESIGN.md](DESIGN.md), and the reasons in
[docs/adr](docs/adr). Signing in is built and switched off: [src/sync/README.md](src/sync/README.md).

**Deploying.** A push to `main` deploys to the existing Vercel project once the tests, lint and build pass. Never change the address: the phone's data
belongs to it. A new version downloads in the background and waits for Update, in Settings.

**Art.** `npm run art` renders the cat and the category objects in Blender and packs them into `public/art`.

**Licences.** The icons are MingCute (Apache 2.0) and the font is Inter (OFL 1.1). The packages in the app are named in `licenses.md`, beside the built one.
