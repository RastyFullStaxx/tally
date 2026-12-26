// Outside facts the advisor may cite, each from an official source and good until a date. An expired fact simply isn't
// shown and its card works without it, because a wrong rule costs more trust than a missing one. `npm run facts` lists
// the ones to check again; tests hold the shape, never the date, so an old fact can't stop an unrelated release.
//
// What gets in: it changes what someone does before the month ends, it can be held against their own entries, and it
// stays true for at least a month. Policy rates, wages, pump prices and dividends don't pass.

export type Fact = {
  line: string // whole without the link: the phone may be offline
  source: string
  url: string
  from?: string // not before this day
  checked: string
  until: string // the last day it's shown
}

export const FACTS = {
  pdic: {
    line: "Bank deposits are insured up to ₱1,000,000 per person, per bank.",
    source: "PDIC",
    url: "https://www.pdic.gov.ph/mdic",
    checked: "2026-12-25",
    until: "2027-12-25",
  },
  thirteenth: {
    line: "13th month pay is a twelfth of the basic salary earned in the year, due by 24 December.",
    source: "DOLE, by PNA",
    url: "https://www.pna.gov.ph/article/dole-reminds-companies-to-pay-13th-month-pay-to-their-employees",
    checked: "2026-12-25",
    until: "2027-10-31",
  },
  bonusTax: {
    line: "Up to ₱90,000 of 13th month pay and bonuses together is tax-free.",
    source: "BIR, RR 11-2018",
    url: "https://bir-cdn.bir.gov.ph/local/pdf/Digest%20RR%2011-2018.pdf",
    checked: "2026-12-25",
    until: "2027-10-31",
  },
  cardCap: {
    line: "Credit card interest is capped at 3% a month, and card installments at 1.5% a month added on.",
    source: "BSP Circular 1242",
    url: "https://www.bsp.gov.ph/Regulations/Issuances/2026/1242.pdf",
    checked: "2026-12-25",
    until: "2027-06-25",
  },
  smallLoan: {
    line: "Lending-app loans up to ₱10,000 for up to 4 months: 12% a month at most, late fees apart.",
    source: "SEC rule, by Tribune",
    url: "https://tribune.net.ph/2025/12/11/regulator-cuts-rates-on-small-loans",
    checked: "2026-12-25",
    until: "2027-06-25",
  },
  collectors: {
    line: "Lending app collectors may contact you and your guarantor, not the rest of your contacts.",
    source: "NPC and SEC",
    url: "https://privacy.gov.ph/wp-content/uploads/2026/03/DICT-NPC-SEC-Public-Advisory-on-Online-Lending-Platforms.pdf",
    checked: "2026-12-25",
    until: "2027-12-25",
  },
  water: {
    line: "Metro Manila water bills rise by about 6.4% to 6.9% from January 2027.",
    source: "GMA News",
    url: "https://www.gmanetwork.com/news/topstories/nation/1012610/maynilad-manila-water-customers-face-higher-bills-in-january-2027/story/",
    from: "2026-12-26",
    checked: "2026-12-25",
    until: "2027-03-31",
  },
  december: {
    line: "Households here spend 15% to 18% more from October to December than in the three months before.",
    source: "PSA, 2017 to 2025",
    url: "https://openstat.psa.gov.ph/",
    checked: "2026-12-25",
    until: "2027-12-25",
  },
} as const satisfies Record<string, Fact>

export type FactId = keyof typeof FACTS

/** The fact while it holds. A phone whose clock is behind the day it was checked gets nothing either. */
export function fact(id: FactId, today: string): Fact | null {
  const f: Fact = FACTS[id]
  const from = f.from && f.from > f.checked ? f.from : f.checked
  return today >= from && today <= f.until ? f : null
}

/** The same facts to read through, by what they're about. */
export const FACT_GROUPS: readonly [title: string, ids: readonly FactId[]][] = [
  ["Pay", ["thirteenth", "bonusTax"]],
  ["Borrowing", ["cardCap", "smallLoan", "collectors"]],
  ["Safe money", ["pdic"]],
  ["Prices", ["water", "december"]],
]
