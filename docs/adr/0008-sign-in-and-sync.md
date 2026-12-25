# ADR 0008: Signing in and syncing, built and switched off

Status: accepted for the base (2026-12-25), nothing is switched on. Supersedes ADR 0003. Choosing the provider and
turning it on are the owner's call (see "Still to choose").

## Context

- The notebook lives on one phone. Deleting the icon, losing the phone or losing the browser's storage loses it, and a
  backup file only helps if one was made.
- ADR 0003 prepared accounts, and parts of it would have lost data or are out of date:
  - Undo that only removes the mark of a delete is deleted again by the next sync. A delete mark that expires after a
    year brings old entries back.
  - The copy was replaced without checking its version, so two phones could overwrite each other.
  - `signIn()` took no arguments, so it couldn't ask for a code and then check it.
  - It only considered Google. Apple advises one-time codes and passkeys for installed web apps, because a link in an
    email opens in the browser, whose storage is separate [1].
  - An installed web app is exempt from Safari's 7-day limit on storage [2], not on a day counter of its own.
- The merge now works for every part of the notebook (`src/lib/merge.ts`): each change carries the time it was made, a
  delete is a change too, and the order of merging doesn't matter.

## Decision

1. **The phone stays the source of truth.** Every screen reads the notebook on the phone and works offline. Sync is a
   copy that catches up while the app is open. A web app on an iPhone can't sync in the background.
2. **One sealed document per account.** The whole notebook is compressed and encrypted on the phone, then stored as one
   row. The host sees an account, an email, a size and a time, never an entry. One document is simpler than a row per
   entry and stays small: 5,000 made-up entries come to 186 KB, 248 KB as the base64 text that is stored.
3. **Save only over the version you read.** If another phone saved first, read again, merge and retry, three times at
   most. The database raises the version itself, so no build can forget to.
4. **A copy that can't be read whole is left alone.** Not merged, not overwritten. That covers a wrong key, a damaged
   copy, and a copy from a newer Tally with a kind of entry this build can't read, whose money would be missing from every
   figure. A field this build doesn't know is kept and sent back as it came.
5. **A random key and a recovery code.** The key seals the notebook. It's stored beside the copy, wrapped by a code of
   28 letters and digits (140 random bits). A code like that is stronger than a password people choose, and needs no slow
   hashing library. The phone keeps the key, so the code is only typed on a new phone.
6. **Sign in with a code from an email first.** It never leaves the installed app. Passkeys can follow: Supabase's are
   experimental and need a confirmed email anyway [3]. Google only if people ask for it.
7. **Supabase over plain `fetch`** is the recommended provider: email codes, a table with rules per account, a free plan,
   and no server to run. Its library is about twice the size this project allows for a dependency, for a handful of
   requests. The engine and the encryption don't know about it, so another provider replaces one file.

## What is built

| File | What it does |
| --- | --- |
| `src/sync/engine.ts` | `syncOnce`: read, open, merge with the notebook as it is at that moment, save here, send back |
| `src/sync/crypto.ts` | AES-256-GCM over gzip with a new IV each time, the recovery code, wrapping and opening the key |
| `src/sync/supabase.ts` | Asking for and checking a code, refreshing, signing out, the copy, deleting the copy |
| `supabase/migrations/0001_vaults.sql` | The `vaults` table, who may touch it, and the version check |
| `src/sync/README.md` | How to switch it on |

The app imports none of it, and a test keeps it that way. No request is made, no key is set, and no screen shows it.

The table has no column for the format: the first byte of the sealed copy says it, and that byte can't be changed
unnoticed. A copy that was deleted isn't made again by the next phone that syncs: only setting up sync creates one.

## Rules for the screens that will use it

- **First sign-in.** No copy: set it up and show the recovery code once. A copy: ask for the code, then merge, and say
  how many entries came in.
- **A different account on a phone that has a notebook.** Remember which account the notebook belongs to. If another one
  signs in, don't sync: offer to export first, then replace. Two people's money must never be merged.
- **Signing out** forgets the session and the key, and keeps the notebook on the phone.
- **A lost code** while a phone still opens the copy: delete the copy and set sync up again, which gives a new key and
  code. A lost code with no phone left means the copy can't be opened by anyone. Say so when the code is shown.
- **Deleting the account**, email and all, needs one small function on a server: Supabase only documents doing it from
  there or by hand in the dashboard [4]. It isn't built. Deleting the copy is, and needs no server.

## Still to choose

- **Whether to switch it on at all**, and with which provider. If Supabase's pause (below) is a problem, Better Auth on
  Vercel with a Neon database is the fallback: the same sealed document, but the owner patches the sign-in code.
- **A domain.** Supabase's own mail service only writes to the project's team, two messages an hour. Codes for anyone
  else need a sending domain [5]. Moving the app itself to a new address starts an empty notebook and breaks every
  passkey, so decide the app's permanent address before other people use it.
- **Whose data it may hold.** The first stored account that isn't the owner's brings duties under the Philippine Data
  Privacy Act [6]: a notice, a named accountable person, deletion on request. Check with a lawyer or the Commission.

## Consequences

- Losing the phone or its storage stops being the end of the notebook, once this is on.
- **A free project pauses** after a week of little use, and stays down until its owner resumes it, for up to a year [7].
  The app then says sync is paused and carries on.
- Every sync moves the whole document. Fine for one notebook; go to a row per entry if a sealed copy passes 1 MB.
- A new field or category in the notebook stops older builds from syncing until they're updated. That is on purpose.

## Checked, and not checked

Checked: the engine, encryption and requests in `tests/sync.test.ts` under Node and in desktop Chromium, against a
stand-in server; the merge on thousands of random notebooks in `tests/merge.test.ts`; the SQL on a plain PostgreSQL 16
with stand-ins for Supabase's roles, by `npm run check:vault`: 30 checks, among them reading, changing and taking over another
account's copy, and three saves at the same moment.

**Not checked: nothing here has run against a real Supabase project, and nothing has run on an iPhone.** In particular:

- Email codes in the installed app, after switching to Mail and back.
- Compression, encryption and keeping the key in IndexedDB in Safari.
- What a paused project looks like from a browser. Its status is documented as 540 [8], but if the answer lacks the
  headers a browser requires, the app can only tell that nothing answered, and says "can't reach your account".

## Revisit when

- The iPhone test in `src/sync/README.md` is done.
- A second person needs to share one notebook. Merging by time is meant for one person's phones.

## Sources

1. https://developer.apple.com/videos/play/wwdc2023/10120/
2. https://webkit.org/tracking-prevention/
3. https://supabase.com/docs/guides/auth/passkeys
4. https://supabase.com/docs/guides/auth/managing-user-data
5. https://supabase.com/docs/guides/auth/auth-smtp
6. https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html
7. https://supabase.com/docs/guides/platform/free-project-pausing
8. https://supabase.com/docs/guides/platform/http-status-codes

Also used: [email codes](https://supabase.com/docs/guides/auth/auth-email-passwordless),
[sessions](https://supabase.com/docs/guides/auth/sessions), [API keys](https://supabase.com/docs/guides/api/api-keys),
[grants and row security](https://supabase.com/docs/guides/api/securing-your-api),
[HKDF](https://www.rfc-editor.org/rfc/rfc5869), [AES-GCM](https://csrc.nist.gov/pubs/sp/800/38/d/final).
