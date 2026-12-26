// Dates are the phone's local day as YYYY-MM-DD, never UTC.

export const pad = (n: number) => String(n).padStart(2, "0")

/** Never `toISOString().slice(0, 10)`: that is the UTC day, which is yesterday before 8am in Manila. */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Whether it's still last night: what's written down then was mostly for the day before. */
export const isLate = (now = new Date()) => now.getHours() < 4

export const monthOf = (date: string) => date.slice(0, 7)
export const dayOf = (date: string) => Number(date.slice(8, 10))

/** Noon, so a midnight daylight-saving jump can't land on the wrong day. Accepts YYYY-MM too. */
export function toDate(date: string) {
  const [y, m, d = 1] = date.split("-").map(Number)
  return new Date(y, m - 1, d, 12)
}

/** Days since 1970 for a calendar date: plain arithmetic, so it's cheap and has no time zone in it. */
export const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10) || 1)) / 86_400_000

export function fromDayNumber(n: number) {
  const d = new Date(n * 86_400_000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export const shiftDay = (date: string, by: number) => fromDayNumber(dayNumber(date) + by)
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from)
/** 0 is Sunday. 1 January 1970 was a Thursday. */
export const weekday = (date: string) => (dayNumber(date) + 4) % 7

/** Months since year 0, for counting between two of them. */
export const toMonths = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1

export function shiftMonth(month: string, by: number) {
  const n = toMonths(month) + by
  return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`
}

export const daysIn = (month: string) => dayNumber(`${shiftMonth(month, 1)}-01`) - dayNumber(`${month}-01`)

/** A date the calendar has: 30 February isn't one. */
export const isRealDay = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && fromDayNumber(dayNumber(date)) === date

/** The day of that month, or its last day when the month is shorter: the 31st in a 30-day month is the 30th. */
export const dayInMonth = (month: string, day: number) => `${month}-${pad(Math.min(day, daysIn(month)))}`

const format = (options: Intl.DateTimeFormatOptions, locale = "en-GB") => {
  const f = new Intl.DateTimeFormat(locale, options)
  return (date: string) => f.format(toDate(date))
}

export const monthName = format({ month: "long" })
export const monthShort = format({ month: "short" })
/** "25 Dec" */
export const shortDate = format({ day: "numeric", month: "short" })
/** "25 December" */
export const longDate = format({ day: "numeric", month: "long" })
/** "25 December", with its year when it isn't this one. */
export const fullDate = (date: string, today = localDate()) => (date.slice(0, 4) === today.slice(0, 4) ? longDate(date) : `${longDate(date)} ${date.slice(0, 4)}`)
/** "Friday" */
export const dayName = format({ weekday: "long" })
/** "Fri 25" */
export const dayLabel = format({ weekday: "short", day: "numeric" })
