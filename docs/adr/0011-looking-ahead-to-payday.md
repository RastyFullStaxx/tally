# ADR 0011: The advisor looks ahead to payday, names the real cause, and takes questions

Status: accepted (2026-12-25). Builds on ADR 0006, which still holds.

## Context

Twelve made-up people were followed for a year each, with money they really ran out of. The advisor did well for someone with
three months of steady entries behind them, and worst where it matters most:

- It worked out that cash ends before payday and then said nothing, because it took off income that was still to come.
- It looked no further than the month's end, so on the 30th it suggested saving money the rent needed on the 1st.
- In the first months it promised hundreds to spare before the rent had been seen twice.
- After a hospital bill it said "start with food" and that an easy day evens it out. It told a student to skip lunch.
- "Can I afford it?" said no to a ₱150 lunch on a third of the days of someone who was fine.

## Decision

- **The horizon is the next payday** (`pay.ts`), found from the dates pay came on, or the same two weeks on every day
  when it has no rhythm. Bills and needs are counted up to there, across the month's end and however far off it is. Pay that lands later is
  never counted as help. A 13th month pay, a gift or a small reward every week doesn't move it: pay is what comes back and brings
  the money. Without a rhythm the end of those two weeks is never called payday, and nothing is said to be needed until then.
  The bills of the two weeks after it are kept for as well before anything is called safe to put aside or spare, and before "Can I
  afford it?" says what a day can take, because no pay is known to come before them. When needs leave too little for those bills,
  that's the answer, whatever the price.
- **What the next pay will be short of isn't free now.** Rent and power can both fall after the 30th. When the bills and needs up to the
  payday after next are more than that pay usually brings, the difference is taken off what's safe to put aside, and on payday the
  card says how much of this pay to keep. The 15th and the 30th often bring different amounts, so each is held to its own.
- **No amount to hold to is less than needs take.** When what's left a day is, the card says that needs alone take more, in
  place of a daily amount that means skipping meals. "Can I afford it?" says both figures. Today says that an amount still
  works by the same day of needs (`needs.ts`), and neither gives one before that's known.
- **Today and the advisor share one horizon.** With a typed balance, Today shows the budget's share of a day or what's in hand
  shared by the days until pay, whichever is less, and it says which. "Will it last" and the payday card give the smaller one too.
- **On payday morning pay is due today,** and it pays the bills that are due from then on, as the day before said. When it's late,
  that's said, and those bills are short again. What today's needs still take isn't free either.
- **A count below zero is wrong, not poor.** Nobody holds less than nothing, so it asks for the real balance and works nothing out
  from that one.
- **A likely bill counts.** One that has been seen once or twice is kept for like the sure ones, and dropped five days after its
  date. Today, the budget, the forecast, "will it last" and "can I afford it" all go by one list (`comingBills` in `bills.ts`), and
  it's called likely wherever it's named. Until a bill is known, the first two months get one figure and no range,
  and no "under": a rent nobody has mentioned would come on top.
- **Your share is for the budget, the whole bill is for the cash.** Rent that's split leaves your hand whole before the others pay
  you back.
- **December runs higher:** 15% more on the days left, or halfway to what your own last December added [1]. In January a day goes
  back to what it cost before, when December took it over that by more than the same 15%.
- **The biggest one-off is named before any category,** and a category below its usual is never blamed. Inside a category it's
  what rose that is named, not what's big every month: a yearly insurance, and not the rent. Needs are described, never
  questioned, and you say which categories are needs.
- **An installment is owed until it ends,** so it's never what a month comes down to, and once it's over its payments are
  neither unusual buys nor a reason to call the next month cheaper. It has one payment for each date, the ones closest to its
  price. What else you buy from the same shop is spending like any other.
- **One-offs aren't basics.** A hospital bill doesn't raise what a day of needs costs.
- **One ask to put money aside at a time,** named after the goal or the bill it's for, at most half of what's free, and none next to
  money running out, also at your usual pace [2][3]. What a payday has to cover comes first for someone over budget or owing.
- **A limit gets followed up,** and so does what you owe, as plain facts.
- **"Under budget" needs most days logged.** Forgotten days can only add spending, so "over" doesn't. In the same way "it lasts",
  "safe to put aside" and "yes, with room to spare" need half of them, and the warnings don't.
- **Four blank days in a row were forgotten, not quiet.** Today's figure is what's left over the days to go, so every day away made it
  bigger: ₱570 on the day someone stopped writing, ₱3,300 eleven days later. Those days now take what a day took in the four weeks before.
  Money counted before such a gap has the gap's spending in it still, so nothing is promised from it: not that it lasts, not an
  amount to put aside, not "with room to spare". A balance typed since settles both. What the money can't cover, it still can't.
- **Slow truths take turns.** A card that stays true for weeks shows for three days and rests for six or more.
- **Yes, tight, or no.** No means the money isn't there: past the budget, or cash that bills and needs take before pay comes,
  whatever the budget says. When only the days after get thinner, the answer is yes, with what's left a day. "With room to spare"
  is only said when no warning would show up once it's logged, and with four in five days written down. Something dearer never gets a better answer than something cheaper.
  Blank days take their share here as they do on Today. Without a budget or a typed balance it goes by what's left of the last pay, for
  someone who earns more than they spend.
- **Lending and pay-later apps are added up.** Each is small by itself. Two of them, or one that takes 15% of what comes in, get a card with
  what they take together, and "What do I still owe?" names them while nobody has said when they end. No app is recommended or judged.
  "It fits better after pay" is only said of what the next pay can take once the bills and needs up to the payday after it are off
  it, or of no more than a day's spending. In the first week nobody knows what a day needs, so the answer goes by the days so far:
  when a day is left with less than those took, it says how much, and when it's less than a quarter of that, it's a no.
- **Questions** (`advice/ask.ts`). Fourteen things a person would ask, each answered from the notebook with its sums, and only
  offered when it can be answered today. One of them is how good last month's forecast was, held to the range as it was shown.
- **Topics can be switched off,** except for money running out.

## Measured, on the same twelve people

| | Before | Now |
| --- | --- | --- |
| Days within five of running out with no word of it, for someone who spends most of it on payday | 309 of 1,095 | 44 |
| The same for an irregular earner | 27 | 1 |
| A known bill due within three days, named by neither its own card nor the cash warning, all people | 678 days | 122 |
| Average miss of the forecast in the first two months, steady worker | 21.3% | 9.5% |
| "No" to a ₱150 lunch, steady worker | 40% of days | 16% |
| "Yes, with room to spare" to that lunch, for someone who logs half the days | 91% of days | 44% |

They are made up, so the sizes matter and the exact figures don't. That no two answers disagree about the money lasting, that the
rows behind each figure add up to it, and that a card's own button does what the card says, is held on random notebooks in
`tests/money.test.ts`.

## Looked at and left out

- **Other forecasting methods.** Croston's family, drawing past weeks at random, conformal ranges and change detection were tried on
  31,000 forecasts. None beat the one here by enough to matter, and some need more months than anyone has.
- **Leaving room for surprises in the forecast.** It took away the lean but made the average miss worse. They're a card and a question.
- **Remembering which cards were seen.** Taking turns by the date does the same with nothing stored.

## Sources

1. Philippine Statistics Authority, household final consumption by quarter, 2017 to 2025: https://openstat.psa.gov.ph
2. Reminders that name what the money is for: https://www.nber.org/bah/2010no3/do-reminders-increase-saving
3. In 1.9 million bank customers, reminders alone raised saving by a twentieth of a percentage point: https://faculty.wharton.upenn.edu/?p=50424
