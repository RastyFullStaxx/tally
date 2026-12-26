# Design

What Tally looks like and why, for anyone changing a screen. The tokens live in `src/index.css`, the parts in
`src/components/ui`, and `tests/design.test.ts` holds the floors.

## The idea

A ruled notebook page at night, with a cat sitting on its top line. You write on Today; Budget says what's left; Insights
says what's worth knowing. Calm first: one main thing per screen, plain words, and colour that means something.

## Screens

| Screen   | Job                                 | Leads with                                                                                        |
| -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| Today    | Write a line                        | What's left for today, then the entry line                                                        |
| Budget   | See what's left and change the plan | One number: what's left this month, the same one Today gives, with what bills take of it under it |
| Insights | Learn one useful thing              | One sentence: how the month is likely to end, then the first thing to do about it                 |
| Search   | Find an entry and come back         | The field, already focused                                                                        |

The lead sits on the page itself: the figure or the sentence, what it means, one line of detail. Cards come after it, so
there's never a question of what to read first. One job has one place: the calendar is a sheet, and Insights has a row that
opens it.

With today's page open, its tab puts the cursor in the entry line. From anywhere else the first tap goes to Today
and the second one writes.

The header's buttons never move, so the way back through the months stays under the finger. The way back to now is on the
small line above the title. Budget goes one month ahead, to plan it.

Search is a button beside the tabs, not a tab: it's for finding one thing and returning. Settings is the cat's face, top
right, where phones keep the account picture. Everything else opens in one sheet at a time.

## Tokens

Tailwind's own colours, sizes, corners and shadows are switched off, so a value outside these doesn't exist.

- **Depth.** The page, then cards a little above it: light along the top edge at night, a soft shadow on paper (`--lift`). What
  floats has the one bigger shadow. No borders around cards, no glass, no gradient that isn't doing something: the one there
  is lets the page fade out under the tab bar.
- **Type.** hero 34, title 22, body 17, row 15, small 13, tiny 11 (px at the default size; in rem, so they scale). Tiny is
  for captions and labels on marks, never for anything that has to be read. Money uses tabular figures. On a hero the peso
  sign steps back, so the digits are what's read.
- **Font.** The system font: SF Pro on iPhone. Inter elsewhere, bundled in its Latin subsets (₱ is in Latin Extended).
- **Corners.** chip 8, control 12, card 18, sheet 24, full. Continuous corners where the browser has them.
- **Space.** 16 px at the sides, 12 px between cards, a little more after the lead.
- **Buttons.** `primary` for the one main action, `soft` (gold text) for another action, `quiet` for a choice, `plain` in
  a title or header, `danger` to remove. Pick a kind; a colour passed in a class loses to the kind's own.
- **Large text.** Rows, titles and buttons wrap, and `Hero` figures shrink to one line. Everything fits at 320 px, and at
  390 px with text at 200%: an entry's category goes under its name, and its amount under both, when they don't fit side by side.
  The phone's own text size reaches the page through `src/app/textSize.ts`, from the usual size up to twice that.
- **More contrast.** For whoever asks the phone for it, fields, lines and quiet text get stronger tokens, and nothing else changes.
- **Fields.** A picker has an arrow, so it isn't taken for a text field. A tap on an amount selects it, so typing replaces it.
  An empty amount shows a 0 with a gold line under it and says what to do.
- **Lists of dates.** A bill starts with its date as a small calendar leaf (`DateTile`): eight bills are eight days, not eight
  of the same picture.
- **Motion.** 160 ms for feedback, 200 to 300 ms for things that arrive, one curve. Sheets follow the finger and settle
  with its speed. Another month slides in from its own side, bars grow once when their screen opens, and the tab bar's
  highlight glides to where you went. Saving a line gets a short fade and nothing more, because it happens many times a day.
  A sheet slides in, but Search doesn't: its field takes the cursor inside the tap, and an iPhone moves the page to
  wherever the field is at that moment. With reduced motion only fades remain, and a sheet still follows the finger.

## Colour

| Token       | Means                                                                                                              | Never               |
| ----------- | ------------------------------------------------------------------------------------------------------------------ | ------------------- |
| `gold`      | Something you can do, and today                                                                                    | A figure, a warning |
| `gold-fill` | What's gold all over, with `on-gold` on it. On paper it's lighter than `gold`, which has to be dark enough to read | Text, lines         |
| `spent`     | Your spending, in bars and lines                                                                                   | Text                |
| `coral`     | Really over, late, or about to lose something                                                                      | "A bit ahead"       |
| `mint`      | Money in, money back, under budget                                                                                 | Decoration          |
| `lime`      | Savings                                                                                                            | Anything else       |
| `cat-*`     | A category                                                                                                         | Status              |

`chosen` is the picked option of a few, and has to stand out from its track at a glance: it decides whether money counts as
spending.

A bar on a track is a part of a whole, so its length and the share beside it always agree. A bar that only compares has no
track. The gold tick is an even pace, and only for spending that can have one: bills come when they come.

Past a limit the bar is all that was spent: the limit in its own colour, a gap, and the rest striped, so ₱133 over never looks
like ₱24,000 over. Over a limit is striped as well as coral, and says "over": colour never carries meaning alone. Text is at least 4.5:1 on
every surface in both themes, marks at least 3:1.

The category hues were checked for colour blindness in the order of `EXPENSES` in `src/lib/model.ts`, on the card
surface. Change a hue or the order and check again: neighbours need to stay apart for deuteranopia and protanopia.

## Words

- Say what happened, then what to do. "₱9,432 over budget", not "Budget exceeded".
- Plain words: carried over, share, put aside. Not rollover, allocation, variance.
- Exact amounts for what was typed, whole pesos and "about" for what was worked out.
- A figure keeps its meaning. The big one on Today is what's left for today, down to ₱0; going past it is said underneath.
  Once the month's budget is gone there's nothing to share out, so it's what is left of one of your own light days.
- An amount to hold to is never less than a day of needs, or it would say to skip meals. Say that it doesn't fit, and by how much.
- A date Tally picked itself isn't called payday.
- A button does what its card says, and there's none when it would lead nowhere.
- Money that isn't settled isn't called short. What a month left over is said once it's finished.
- Say what changed and for how long: "Only December: Food ₱9,000".
- Compare like with like: ten days of this month against the same ten of the last one, never against all of it.
- Never scold. No "too much", "failed" or "bad", and no exclamation marks.
- Titles have no full stop. No all caps.

## Advice cards

One headline, one reason, one button that does something in the app. At most three show: two warnings at the most, one good
thing if it's true, and one that asks to put money aside. Their word says how soon: "Do now", "Coming up", "Worth a look",
"Going well". What stays true for weeks takes turns, so the screen is never the same nagging for a month. How a card was
worked out waits behind "Why?", with the official rule it rests on, its source and the day it was checked. The limits (48, 120
and 24 characters, two peso amounts at most) are held by `tests/advice.test.ts` over several hundred made-up days.

The first card comes right after the sentence it's about. Questions sit in one row that runs off the edge, only the ones this
notebook can answer today, and one answer shows at a time. An answer is a sentence and the sums under it, which add up.

News is never beside advice. It's the last card, off until it's switched on, and it says whose headlines they are.

## The cat and the objects

Modelled in Blender from `scripts/art`, rendered to WebP by `npm run art`. One character, one set of lights.

- One cat per screen, plus the small face in the header. None beside a routine figure. On Insights it's the one saying the
  sentence.
- It always sits on something: the page's top line, the line under the sentence, the budget's bar.
- Moments, not decoration: an empty page, a month closed, a goal, a search with no result, a backup.
- The cat is never sad or judging. When money is tight it's kind.
- On Today each line's object stands in the margin, 26px, and the category's name beside the line is plain text: one mark for each is
  enough. Elsewhere a date stands there, and the name is the coloured chip. Money lent or owed has no object.
- A day closes like a ledger: tally marks for its lines and a double rule under what was spent. They count that day and compare it
  with nothing.
- Objects stand for a category or a savings goal, and their name is always beside them. The 18 to choose from for your own
  are in `scripts/art/keepsakes.py`; each brings its colour (`--cat-*` in `src/index.css`).

## Targets and reach

Anything pressable is at least 44 px, or reaches past its edges to 44. The main action of a sheet is in its header, where
the keyboard can't cover it, and a message sits right above the keyboard while you type. The first-launch sheet keeps its button at the foot, in view on the shortest phone. Fields are
at least 16 px, so iPhone doesn't zoom in.
