# ADR 0012: Outside facts have an end date, and news is a list anyone can ask for

Status: accepted (2026-12-25)

## Context

Advice sometimes rests on a rule from outside: when 13th month pay is due, what a bank deposit is insured for. Two such figures
were in the code with no source, no date and no way to notice they'd changed. In 2026 alone, fares, wages and the cap on card
installments changed in the middle of the year.

News was asked for too. It's the first thing in Tally that comes from somewhere else while the app is in use.

## Decision

**Facts** (`src/lib/advice/sources.ts`).

- Each has one sentence, its source, a link, the day it was checked and the last day it may be shown. After that it isn't, and
  the card it was on still works.
- They sit behind "Why?", at most one a card, and all of them can be read in the "What Tally watches" sheet.
- One gets in when it changes what someone does this month, can be held against their own entries, and stays true for a month
  or more. Policy rates, wages, pump prices, dividends and headline inflation don't.
- The regulators' sites turn scripts away, so a person checks them. `npm run facts` says which ones are due. A test holds their
  shape and never the date, so an old fact can't stop a release.

**News** (`api/news.ts`, `src/lib/news.ts`).

- **Off until it's switched on.** Trust in news here is low and half of people avoid it at times [1].
- **One function on Tally's own address** reads four public feeds and answers with the same short list for everyone. It takes no
  parameters and reads nothing about who asks. The shared cache answers nearly every request, and keeps the last good list
  while the feeds are down.
- **Headline, source, date and link, as published.** No text, no pictures, no summary. Only GMA News Online is used: its feed
  allows excerpts and links with full credit [2].
- **Which three matter is worked out on the phone,** from what the notebook holds. A topic never leaves it.
- **It's treated as hostile.** The function finds titles and links by position, without a parser, and turns them into plain text.
  Links have to be https on the publisher's own host. The phone checks both again, and shows titles as text only.
- It's kept apart from the notebook and out of backups, and it never mixes with advice.

## Consequences

- The host sees that a phone asked for the list, as it does when the app looks for an update. The switch says so.
- Tally has a function to deploy, so it isn't only files any more. The app still works in full without it.
- The feed's terms cover free, non-commercial use. Adding ads or payment would need GMA's written agreement.

## Alternatives

- **Asking the feeds from the phone.** Each publisher would see the phone, and some don't allow it at all.
- **Other publishers.** Rappler, Inquirer, Philstar, Manila Times, the Philippine News Agency and Google News have terms that
  don't allow this without written permission. One can be added with a line once there is.
- **A scheduled job that writes a file.** Each run would be a commit and a deploy.
- **Official inflation by category.** The statistics office has an open table [3], but its groups aren't Tally's: Bills holds rent and
  phone load, and the index has electricity. A comparison would mislead, and nobody has a year of entries to compare yet.

## Sources

1. Reuters Institute, Digital News Report 2026, Philippines: https://reutersinstitute.politics.ox.ac.uk/digital-news-report/2026/philippines
2. The copyright line of https://data.gmanetwork.com/gno/rss/money/feed.xml, and https://www.gmanetwork.com/news/link-policy/
3. https://openstat.psa.gov.ph
