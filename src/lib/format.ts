// How money and words are shown. Money is integer centavos everywhere.

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", trailingZeroDisplay: "stripIfInteger" })
const pesoShort = new Intl.NumberFormat("en-PH", { notation: "compact", maximumFractionDigits: 1 })

/** Exactly what was typed: "₱1,250.50", "₱186". */
export const formatPeso = (centavos: number) => peso.format(centavos / 100)
/** For small spaces, without the sign: "1.2K". */
export const formatShort = (centavos: number) => pesoShort.format(centavos / 100)
/** Whole pesos, for figures the app works out rather than ones you typed. */
export const formatPesoWhole = (centavos: number) => formatPeso(Math.round(centavos / 100) * 100)

/**
 * A daily allowance, rounded down so it's easy to hold in your head and never promises too much: to ₱10 under ₱1,000,
 * to ₱50 above.
 */
export const roundDown = (centavos: number) => {
  const step = Math.abs(centavos) < 100000 ? 1000 : 5000
  return Math.floor(centavos / step) * step
}

export const capitalize = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1)
/** "1 entry", "12 entries". */
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`
