# ADR 0005: Whose money it was, and budgets that know their month

Status: accepted (2026-12-25)

## Context

An entry was an amount, a category and a direction. Real notebooks need more: money lent was filed as spending, money paid back as
income, one receipt covered food and medicine, and a corrected balance became an invented expense. The budget was one number for every
month, so changing it changed how last month was judged, and nothing left over could be carried.

## Decision

**One typed line stays one entry.** Two optional fields say what part of it isn't simply spending:

- `parts`: pieces in other categories. The entry's own category holds the rest, so the pieces always add up.
- `people`: other people's share. On money out it's what they'll pay back; on money in, what was only coming back or was borrowed.

Separate rows for the pieces were rejected: other apps ship tools to repair pieces that lost their whole [1].

**Everything that adds up reads the Book** (`src/lib/book.ts`): one pass over the entries, in which each spend is already your own share
in its own category. A refund is a negative spend. Loans and savings are neither spending nor income. The Book is built once per change.

**Balances per person** are the sum of their shares, signed. Above zero they owe you, below zero you owe them.

**A bill split evenly** gives each other person the amount divided and rounded down. You take the centavos that don't divide.

**Budgets start in a month** and hold until another does. A month can have limits for some categories; "everything else" is worked out, so
limits can't pass the total.

**Carry-over is worked out, never stored:** `budget + carried in - spent`, walked from the first month. An entry added late for November
corrects December by itself, which a stored figure can't do [2]. Three limits of our own: at most one month's budget goes forward, at most half
of the next budget is taken back, and a month with nothing logged passes nothing on. It's off until you say so, once or for every month, and it's
always shown on its own line, because a hidden carry is what people complain about most [3].

**Days nobody wrote down aren't money left over.** A week in a row, or more than half a month, is a gap: a person came back from two weeks
away and was told December closed ₱9,964 under, and had it added to January. Now such a month says how many days are blank and offers to
fill them in, and nothing is carried from it without an answer, also when carrying over is automatic. A blank day here and there had
nothing to write down. A month that ended over is over all the same, because forgotten days can only have cost something.

**A real balance can be typed** (`balance 12000`). Cash in hand is counted from it, and the next one shows what wasn't logged. It's never asked for.
What it found missing is logged in the middle of the days nobody wrote down, when you've just come back from three or more of them, and not on
the day you came back: that day would have paid for all of it. When a payday went by without a line, it asks about that pay first, because
what went out is that much more than the two balances say (`src/lib/unwritten.ts`).

## Consequences

- Totals, the forecast, limits and the CSV agree, because they read the same Book.
- Old lines that say "borrowed" are found and offered for marking (`src/lib/tidy.ts`), not changed on their own.
- Not built: spreading one payment over several months, and limits that carry over one by one.

## Sources

1. https://github.com/actualbudget/actual/blob/master/packages/loot-core/src/server/tools/app.ts
2. https://github.com/firefly-iii/firefly-iii/blob/main/app/Jobs/CreateAutoBudgetLimits.php
3. https://github.com/actualbudget/actual/issues/1338
