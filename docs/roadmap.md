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
2. **Safari's engine in the browser checks.** `npm run e2e -- webkit` is ready; it needs Playwright's WebKit installed.
3. **Signing in** (ADR 0008), once a provider is chosen. The steps are in [src/sync/README.md](../src/sync/README.md).

## Later, if wanted

- One payment counted over several months ("insurance 12000 over 12 months"). Installments, paid month by month, are bills with an end.
- A budget in two halves, the 1st to the 15th and the 16th to the end, for whoever is paid twice a month. What the first half overspends
  has to come off the second.
- Reading a bank or GCash statement.
- Limits that carry over one by one.
- Reminders. An iPhone web app can't schedule its own; they need a server, so they wait for signing in.

## Left out on purpose

- A language model on the phone (ADR 0006).
- Streaks, points and badges for logging. They reward activity, not the outcome.
- A score, a grade, or yourself against other people. Tally only compares you with your own past months.
- Naming a loan, a bank or an investment to take. It says what a rule or a price is, never which one to pick.
- Fixed shares like 50/30/20. For most pay here needs take more than half, so it would only scold.
- News from publishers whose terms don't allow it, and any summary of a story (ADR 0012).
- Asking for your income or balance. Both can be typed, neither is asked for.
