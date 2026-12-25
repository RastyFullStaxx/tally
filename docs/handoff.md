# Handoff

Where this branch stands and what's left. Delete this file before it's merged into `main`.

## State

`rasty/tally-advisor` holds everything since version 2: categories of your own, several savings goals (also while typing), an advisor
that looks ahead to payday and answers questions, dated official figures, optional news, safer storage and restores, shorter screens,
and a reader that knows far more everyday English and Tagalog lines. The why is in ADRs 0009 to 0012, the rest in
[architecture.md](architecture.md) and [DESIGN.md](../DESIGN.md).

On the last commit before this note: 393 tests, lint, types, build, sizes and every browser flow in Chromium pass.

**`main` is production.** A push or merge there goes live on phones that hold real notebooks, so only the owner does it. The address
never changes, because the data belongs to it.

## To do, in this order

1. **Read the last merges once more with fresh eyes.** The advisor's sums (`src/lib/advice/`, `needs.ts`, `goals.ts`, `bills.ts`) and
   the line reader (`parse.ts`, `goal-line.ts`, `people-line.ts`, `when.ts`) were each reviewed and corrected apart. The final versions
   haven't been reviewed since, nor together. Look for two answers that disagree, a figure counted twice, and money going the wrong way.
2. **Look at every screen again** at 390 and 320 px, dark and light, and at 390 px with text at 200%, with axe. Last done before the
   final two merges, with no findings.
3. **Repeat the update from version 2** (`c9edba1`) to this build on the same origin, with data: same entries and totals, the update
   waits for a tap, and it opens offline. Last done before the final merges.
4. **Try `api/news.ts` on a preview deployment.** It has only been run locally, against the real feeds. Check the answer, its cache
   headers, and that the card shows once news is switched on.
5. Then hand it to the owner to release.

## Known and open

- Insights can say "December is ₱0 above November". Say they're about the same instead.
- "Log it" on a split bill writes only your share, without the other person.
- A goal with money from before Tally can't be removed until a savings balance is typed. The message says so.
- In a pasted list, a heading that is a period ("Dec 20 to 22") is skipped, so the lines under it land on the open day.
- `gas 50 @ 62` is read as 50 pieces, like `itlog 12 @ 9`.
- `npm run facts` lists the official figures a person has to check by hand. The regulators' sites turn scripts away.

## Not checked anywhere

A real iPhone, and Safari's engine: `npm run e2e -- webkit` needs Playwright's WebKit installed.

## Waiting for the owner

- Release this round?
- News: GMA asks regular users of its feed to write first. News is off until someone switches it on.
- A budget in two halves for whoever is paid twice a month (see [roadmap.md](roadmap.md)). Not started.
- The provider for signing in (ADR 0008).

## Working on it

- Node 24, `npm ci`, then the checks in [architecture.md](architecture.md#checks). For the browser flows, install Playwright as the top
  of `scripts/e2e.mjs` says.
- Every example is invented. No real name, note or amount goes in the code, the tests, a commit or a branch: the repository is public.
- Commits are plain: what changed and why, with no trailers. Work on a branch, never on `main`.
