# ADR 0006: An advisor made of rules that know when to be quiet

Status: accepted (2026-12-25). Replaces the tips part of ADR 0002. ADR 0011 adds the payday horizon and the questions.

## Context

Insights showed up to six tips of three paragraphs each. Some were wrong: money moved in and out of savings was read as money taken,
two orders from the same shop became a monthly bill, every lunch was an "extra", and an overdraft was announced for a balance nobody
had told the app.

## Decision

- **Facts first** (`advice/facts.ts`). Everything a rule may use is worked out once. A figure that needs more history than there is is null, so a
  rule can't speak from it.
- **Compared with yourself.** No 50/30/20: in the 2023 family income survey, needs alone pass half of income in seven of ten income
  groups [1]. "Usual" is the middle of your last full months.
- **A fixed order of importance** (`advice/rules.ts`): facts that are wrong, running out of cash, bills, the budget, money that just arrived,
  then habits. Your answers can quiet everything except the safety ones.
- **Three cards at most**, each with one figure, one reason and one button. The sums wait behind "Why?".
- **Nothing is said about days nobody logged.** Below half the days logged there's no forecast; below four in five there's no range
  and no "room to spare". With no bill known in the first two months there's no "heading for" either, because a rent would come on top.
- **A forecast has a range.** Its width comes from how much your weeks differ and how far past forecasts were off. Drawing past days
  at random gave an "80%" range that held the truth less than half the time, so it isn't used.
- **Bills are found by their dates.** One due date is fitted per rhythm, and every payment has to sit close to it. Of a bill by its name
  (filed under Bills, or a known biller) one payment may be days early or late, two parts a few days apart are one, and a price that never
  changes may move to another day for good. One that still keeps no date is asked about, and its money stays counted as likely. Before, a
  rent paid before the holidays, or logged late with Tally's own button, was forgotten for months.
- **General guidance only.** No investments, banks or products by name. The one legal figure, the 13th month pay deadline, and the
  deposit insurance limit are from official rules.

## Measured, on made-up people (`npm run eval:forecast`, `npm run eval:bills`)

| | Before | Now |
| --- | --- | --- |
| Average miss of the month's total, from the 7th | 10.4% | 7.9% |
| How often the 80% range held the total, from the third month | no range | 83% |
| Things bought about once a month called a bill | about 12% | about 0.1% |
| Rent paid within two days of the 1st, found | 30% | 100% |

People who skip many days still get a poorer forecast, which is why it's hidden for them.

## Alternatives

- **A language model on the phone.** iPhones end a web page's process at about 2 GB [2], the smallest useful models are downloads of over
  100 MB, and small models get sums wrong.
- **A language model behind an API.** It needs a server, a key and sending spending data away. Worth another look once there's sign-in, and
  then only to put facts already worked out into words.

## Sources

1. Philippine Statistics Authority, 2023 Family Income and Expenditure Survey, tables 7 and 11: https://openstat.psa.gov.ph
2. https://github.com/huggingface/transformers.js/issues/1827
3. Deposit insurance: https://www.pdic.gov.ph/deposit-insurance
