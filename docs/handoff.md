# Handoff

Where this branch stands and what's left. Delete this file before it's merged into `main`.

## State

`rasty/tally-advisor` holds everything since version 2: categories of your own, several savings goals (also while typing), an advisor
that looks ahead to payday and answers questions, dated official figures, optional news, safer storage and restores, shorter screens,
and a reader that knows far more everyday English and Tagalog lines. The why is in ADRs 0009 to 0012, the rest in
[architecture.md](architecture.md) and [DESIGN.md](../DESIGN.md).

On the last commit before this note: 414 tests, lint, types, build, sizes and every browser flow in Chromium pass.

**`main` is production.** A push or merge there goes live on phones that hold real notebooks, so only the owner does it. The address
never changes, because the data belongs to it.

## To do, in this order

1. **Try `api/news.ts` on a preview deployment.** Vercel builds one for each push of this branch, behind the owner's sign-in. The
   function has only been run locally, against the real feeds. Check the answer, its cache headers, and that the card shows once news
   is switched on.
2. Then hand it to the owner to release.

Done on 2026-12-26: both the advisor and the line reader were reviewed once more as merged, on 24 invented lives walked day by day and
about 1,500 typed lines, and what that found is corrected and tested.

## Known and open

- A goal with money from before Tally can't be removed until a savings balance is typed. The message says so.
- `gas 50 @ 62` is read as 50 liters, like `itlog 12 @ 9`. The amount shows before it's saved.
- `flight 8000 from japan hotel 9000 from japan`, without a comma, is one entry. The 8,000 stays in its note, and the line says so.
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
