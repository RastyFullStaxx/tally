# ADR 0010: Savings are one pot, and goals share it

Status: accepted (2026-12-25)

## Context

There was one goal, and it was shown holding every peso ever saved. Someone saving for a laptop and for a rainy day saw the
laptop reach its target with the rainy-day money, and the same pesos counted as an emergency cushion on the next card. Buying
the laptop then put the month far over budget, though the money had been put aside for a year.

Other apps ask which of several target types this is [1], and each had to add something so that spending saved money doesn't
wreck the month [2][3].

## Decision

- **One pot, many parts.** An entry can name the goal its money goes to (`goal`). One goal can take every saving that names
  none (`rest`). What a goal holds is worked out, never stored, so the parts always add up to the whole. A real balance you
  type moves the whole, and the goal that takes the rest moves with it. What was there before Tally stays in the whole when its
  goal is finished or removed.
- **No types to pick.** A goal has a name, and if you like an amount, and a date or an amount a month. After it's used it's
  done, comes back every year, or fills up again. What was paid from a goal that's done after use counts as reached, so it asks
  for nothing more.
- **A big bill gets a goal of its own.** The card about it, and the one on payday, open a goal with its name, amount and date
  filled in. From then on the goal's card says it, and the money for it isn't in any other goal. Pay that just came is one of
  the paydays before the bill, so payday asks for what was said the day before. The last one asks for all that's left, however
  near the date is: that money is kept for the bill already. Buys that are unusual but come nearly every month get a goal the
  same way, when another goal takes the rest.
- **Goals that hold more than there is** are put right where it went wrong. When money was taken out without saying from where,
  and all of it can have come from one goal, the card opens that line to pick it: taking it out of a goal as well would leave
  the gap as it was. When only a part of it did, or a savings balance you typed is lower than the goals, just the difference
  moves out of one of them.
- **What a month asks for** is what's left over the months to the date, this one included [4]. It goes by what was there when
  the month began, so it holds still while you pay into it, and a missed month spreads over the rest by itself. Paying what it
  asks lands exactly on the target by the date, tried on 500 random plans. One that comes back every year begins its months
  again the month after it was paid. The payday card shares what's left of a month's part by the paydays left in that month, and
  the last payday before the date asks for the rest.
- **No verdict.** A goal is never "at risk". When a month asks for clearly more than it did when the plan began, the card says
  both figures and offers a later date. Changing the amount or the date begins the plan again. A goal for a bill goes by
  paydays, once those are known, so then the payday card is the one that says how much.
- **When it gets there is a range**, from how much your months differ, or only the earliest month when the range is too wide.
- **Paid from savings.** An expense can say it was paid from a goal, all of it or a part. That part isn't this month's
  spending, and it isn't in the budget, the forecast or "above your usual". It still pays the bill it was for.
- **Kept back first** is a switch on a goal, off by default. What the month asks for then comes off what's left to spend
  before anything is spent, and typing the saving changes nothing, because it was already taken off.
- **Every new goal has an id of its own.** The first one used to be called `goal` in every notebook, for versions that knew no other. Restoring
  a tab's notebook into the icon's then put Baguio trip in the place of Laptop, with the money saved for it. A notebook that has a goal
  with that id keeps it, and `Data.goal` is still written equal to it. A version from before there were several shows no goal for a new one.
- **Restoring another notebook leaves each goal what it held.** Both can have a goal that takes the savings naming none. The one here goes on
  doing that, and what the file's goal took is written down under its name.

## Alternatives

- **Moving money between goals as a setting.** It's two savings lines, out of one and into the other, so it can be seen and
  undone like anything else.
- **Matching a saving to a goal by its note.** Renaming a goal, or two goals sharing a word, would move money. The note is
  only used while typing, to pick the goal whose id is then stored.
- **Locks, penalties, round-ups.** Tally can't hold money. A trial with self-chosen penalties in Mindanao saw more than half
  the people lose money to them [5].

## Sources

1. YNAB, getting started with targets: https://support.ynab.com/en_us/getting-started-with-targets-ryAEP08xC.md
2. Monarch, goals: https://help.monarch.com/api/v2/help_center/en-us/articles/44373182867476.json
3. Copilot, spending from savings goals: https://help.copilot.money/en/articles/11100511-spending-from-savings-goals
4. Actual Budget works "save by a date" out the same way, in `category-template-context.ts`: https://github.com/actualbudget/actual
5. John, "When Commitment Fails", 2018: https://economics.yale.edu/sites/default/files/john_when_commitment_fails_march2018.pdf
