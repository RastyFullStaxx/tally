# Roadmap

What's next, and what was left out on purpose. What shipped is in the git history, and why is in [adr/](adr).

`main` is production, and only the owner merges into it.

## Next

1. **Try it on a real iPhone**, installed: typing with the keyboard up, the sheets, a backup through the share sheet, an update, and a day
   offline. Everything so far was checked in Chromium at iPhone size.
2. **Safari's engine in the browser checks.** `npm run e2e -- webkit` is ready; it needs Playwright's WebKit installed.
3. **Signing in** (ADR 0008), once a provider is chosen. The steps are in [src/sync/README.md](../src/sync/README.md).

## Later, if wanted

- One payment counted over several months ("insurance 12000 over 12 months"). Installments, paid month by month, are bills with an end.
- Reading a bank or GCash statement.
- Limits that carry over one by one.
- Reminders. An iPhone web app can't schedule its own; they need a server, so they wait for signing in.

## Left out on purpose

- A language model on the phone (ADR 0006).
- Streaks, points and badges for logging. They reward activity, not the outcome.
- Asking for your income or balance. Both can be typed, neither is asked for.
