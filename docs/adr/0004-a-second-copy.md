# ADR 0004: Two copies on the phone, and a file that says what's in it

Status: accepted (2026-12-25). Changes ADR 0001's storage section.

## Context

A phone lost its notebook, and the backup made that day was an empty file that looked like a good one. Tally kept a single
copy in `localStorage`, treated a missing copy as a new phone, and exported whatever was in memory without a word.

How that can happen on an iPhone:

- A Safari tab and the Home Screen app keep separate storage by design [1], so an export from the wrong one is empty.
- Safari deletes what a site stored after seven days without a visit. An installed app is exempt [2].
- WebKit deletes a damaged `localStorage` file without telling the page [3].
- `localStorage` holds 5 MB counted in bytes, two per character once a note has a ₱ or an emoji [4]. The old check assumed
  twice the room there really is.

## Decision

- **`tally:v1` in `localStorage` stays the first copy.** It's read before the first paint, so the app opens on the entries.
- **IndexedDB holds a second copy**, and the first version of each of the last 14 days. The two fail in different ways.
- **Both copies are put together at every launch.** What only one of them holds comes back, and the app says so when entries did. The second copy
  is never written before it has been read. If it doesn't answer, the first write reads it in the same step.
- **A notebook that's cleared while Tally is open is written back when the app comes back into view**, from memory, and the app says so. Clearing the
  browser's data takes both copies and leaves what's on screen, which was gone at the next launch. Whoever means to clear it closes Tally first.
- **A first copy that can't be written is said at once**, because the second one is then all there is.
- **Nothing that can't be read is thrown away.** A notebook that can't be opened is moved aside, once, when there's room, and Settings
  hands it over as a file before it can be removed. In one that opens, fields this version doesn't know are carried along untouched, and entries,
  bills, goals and balances it can't read are kept in `unread`, out of every figure, until a version that knows them reads them.
  Inside one of those, a split or a limit that makes no sense is left out: the money that moved is certain, how it was split isn't.
- **Writing merges.** If the stored text isn't what this tab last wrote, it's merged in first, so two tabs can't erase each
  other. The merge (`src/lib/merge.ts`) is the one sync will use: per entry, the latest change wins, and a delete is a change.
- **Changes are functions of the latest data** (`change(d => next)`), so two in a row can't undo each other, and what's waiting is
  written as soon as the app leaves the screen.
- **An empty notebook makes no backup file.** A real one starts with how many entries it holds and their dates, and a file that
  doesn't match its own count is refused.
- **Restoring only adds.** It says what the file brings besides entries, removes nothing, and leaves a setting alone unless the file's
  one is known to be newer. What it puts in the place of something is said by name: "Baguio trip in place of Laptop", "a budget of ₱15,000
  in place of ₱34,000". With 20 entries or more here and none of them in the file, it may be somebody else's notebook, and it says that
  their money is added to yours.
- **Deleted entries wait two weeks in Settings**, on this phone only. The daily versions don't have one that was typed and deleted on
  the same day.
- **The app asks for a backup** from 20 entries on when there's none, after 60 new entries, or after two weeks with new ones, and warns inside a Safari tab.

## Consequences

- **A restore can be taken back** for ten seconds (`src/lib/back-to.ts`). The second copy has what the file brought by then, so everything is
  put back as a change of its own, later than the file's. A file that was restored counts as the last backup, up to the day it was made.
- **When the app can't be drawn at all** there's one more screen (`src/app/Rescue.tsx`) that uses nothing of the notebook's code: it hands over
  the stored text, which Restore reads, and takes a waiting update before it reloads, because a reload alone never does.
- **The backup is plain text.** A password would lose the notebook with it, so the button says to keep the file where only you can open it.
- Neither copy survives deleting the icon or losing the phone. Only the file does, or sign-in later (ADR 0008).
- The stored shape grew by optional fields. An older build opens it and keeps what it doesn't know. Version 2.0.0 itself didn't yet.
- A copy with one budget for every month gets it written under its first month when it's read.

## Not verified

Nothing here was tried on a real iPhone. The recovery, the merge between tabs and the refused empty backup are checked in Chromium by
`npm run e2e`. What iOS does to an app's storage when its icon is deleted isn't documented by Apple.

## Sources

1. https://bugs.webkit.org/show_bug.cgi?id=181849
2. https://webkit.org/tracking-prevention/
3. https://github.com/WebKit/WebKit/commit/6edc69af3dab
4. https://github.com/WebKit/WebKit/blob/main/Source/WebKit/NetworkProcess/storage/LocalStorageManager.cpp
