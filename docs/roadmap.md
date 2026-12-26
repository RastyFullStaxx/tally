# Roadmap

What's next, and what was left out on purpose. What shipped is in the git history, and why is in [adr/](adr).

`main` is production, and only the owner merges into it.

## Next

1. **Try it on a real iPhone**, installed, and note the iOS version: 27.3 is the first where the page shrinks for the keyboard, and before
   it the keyboard lies over the page. Everything so far was checked in Chromium at iPhone size. In this order:
   - Type `dentist` with a day still to come and a price: is the message above the keyboard?
   - Tap a chip under the line: does the keyboard come up with the amount selected?
   - Close Tally in the app switcher, open it, tap Search: is the keyboard there on the first try, and the title still at the top?
   - Close the keyboard: is the tab bar back at the bottom edge?
   - Budget, a goal, tap an amount low in the sheet: is it in view?
   - Settings of the phone, Display, Text Size up, and back to Tally: is everything larger, and nothing cut off?
   - With VoiceOver: save a line, delete one, undo it, open and close a sheet.
   - A backup through the share sheet, an update, a day offline, and news switched on.
2. **What the checks on Safari's engine say.** CI runs the browser flows on it in a job of its own that holds nothing up. Once they pass
   there, or the ones that can't are named, that job can stop a release like the others.
3. **Signing in** (ADR 0008), once a provider is chosen. The steps are in [src/sync/README.md](../src/sync/README.md).

## Later, if wanted

- One payment counted over several months ("insurance 12000 over 12 months"). Installments, paid month by month, are bills with an end.
- A budget in two halves, the 1st to the 15th and the 16th to the end, for whoever is paid twice a month. What the first half overspends
  has to come off the second.
- Reading a bank or GCash statement.
- Limits that carry over one by one.
- Reminders. An iPhone web app can't schedule its own; they need a server, so they wait for signing in. A bill could be handed to the
  phone's Reminders through the share sheet: see first whether Reminders is offered there from the Home Screen app. A calendar file isn't
  ready to build on, because in an installed app it opened a page with no way back.
- What December cost beyond a usual month, less the bonuses that came for it, asked for in September over the paydays to 1 December.

## Left out on purpose

- A language model on the phone (ADR 0006).
- Streaks, points and badges for logging. They reward activity, not the outcome.
- A score, a grade, or yourself against other people. Tally only compares you with your own past months.
- Naming a loan, a bank or an investment to take. It says what a rule or a price is, never which one to pick.
- Fixed shares like 50/30/20. For most pay here needs take more than half, so it would only scold.
- News from publishers whose terms don't allow it, and any summary of a story (ADR 0012).
- Asking for your income or balance. Both can be typed, neither is asked for.
- Logging in to a bank or a wallet, and separate accounts with transfers between them. One needs a server that holds other people's
  passwords, the other one more answer for every line. One balance can be typed as `balance cash 2000 gcash 3500`.
- Shared accounts for a group. Everybody would have to install it; a message from the share sheet is enough.
- Scanning receipts. The total is one line to type.
- What newer iPhones offer and a web app can't count on, looked up on 26 December 2026: vibration from a script stopped in iOS 26.5, links that
  open the app from Shortcuts stopped working in April 2026, and there's no sign of long-press shortcuts or of receiving shared text.
