/** Joins class names, leaving out the ones that are off. */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ")
