# ADR 0007: Fewer, lighter parts

Status: accepted (2026-12-25)

## Context

Two charts cost 105 KB of the 121 KB that Insights downloaded. The sheet library, vaul, is no longer maintained [1]. Three
packages existed only to join class names.

## Decision

- **Charts are our own SVG** (`PaceChart`, `Heatmap`, the month bars): about 200 lines, and they behave well under a thumb.
- **One interface library, Base UI**, and only its drawer. It handles the finger, the focus and the iPhone keyboard. It's loaded with the
  sheets, after the first screen.
- **State is a 40-line store** on `useSyncExternalStore`, one for the notebook and one for what's on screen.
- **Search is our own** (`src/lib/search.ts`): words, amounts, dates and typos over an index, about 2 ms a keystroke at 40,000 entries.
- **Sizes have a budget.** `npm run sizes` fails when one is passed.

| Gzipped | Before | Now |
| --- | --- | --- |
| Launch script | 149 KB | 108 KB |
| Insights | 121 KB | 14 KB, with Budget |
| Sheets | in the launch script | 47 KB, loaded when idle |
| Offline cache | 1.7 MB | 1.3 MB |

## Sources

1. https://github.com/emilkowalski/vaul
