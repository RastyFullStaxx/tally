// The categories in use: the built-in ones, under the names you gave them, and your own. An entry in one of your own also
// keeps the built-in category it's most like, so an older version of Tally still files it somewhere sensible.
// A `key` names either kind: "food", or "own:..." for one of yours.
import { CATEGORIES, EXPENSES, isExpenseId, type CategoryId, type CategorySetting, type ExpenseId } from "./model.ts"

export type Category = {
  key: string
  name: string
  base: ExpenseId // itself, or the built-in one it's most like
  art: string // its picture in public/art, which also gives its colour
  own: boolean
  need: boolean // spending that isn't a choice: advice never suggests less of it
  hidden: boolean // a built-in one you don't use: left out of the lists you pick from
}

export type Categories = { all: readonly Category[]; shown: readonly Category[]; get: (key: string) => Category }

/** Pictures for a category of your own or something you're saving for (scripts/art/keepsakes.py). */
export const KEEPSAKES = {
  pets: "Pets",
  baby: "Baby",
  school: "School",
  home: "Home",
  giving: "Giving",
  care: "Self-care",
  coffee: "Coffee",
  travel: "Travel",
  fitness: "Fitness",
  phone: "Phone",
  laptop: "Laptop",
  clothes: "Clothes",
  music: "Music",
  work: "Work",
  plant: "Plants",
  cake: "Celebrations",
  umbrella: "Rainy day",
  car: "Car",
} as const
export type Keepsake = keyof typeof KEEPSAKES

/** The most categories of your own. Past this a list stops being one look, and most of them would hold one entry. */
export const MOST_OWN = 12
export const isOwnKey = (key: string) => key.startsWith("own:")

const NEEDS: ReadonlySet<ExpenseId> = new Set<ExpenseId>(["bills", "groceries", "transport", "health"])
const builtIn = (id: CategoryId): Category => {
  const base = isExpenseId(id) ? id : "other"
  return { key: id, name: CATEGORIES[id], base, art: id, own: false, need: NEEDS.has(base), hidden: false }
}

const made = new WeakMap<readonly CategorySetting[], Categories>()
const NONE: readonly CategorySetting[] = []

/** The categories for these settings. The same settings give the same object back. */
export function categoriesOf(settings: readonly CategorySetting[] = NONE): Categories {
  let found = made.get(settings)
  if (found) return found
  const setting = new Map(settings.map((s) => [s.id, s]))
  const standard = EXPENSES.map((id): Category => {
    const said = setting.get(id)
    const c = builtIn(id)
    // Other always stays: it's where a note goes when nothing else fits.
    return said ? { ...c, name: said.name || c.name, need: said.need ?? c.need, hidden: !!said.hidden && id !== "other" } : c
  })
  const own = settings
    .filter((s) => isOwnKey(s.id) && s.like)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1))
    .map((s): Category => ({ key: s.id, name: s.name, base: s.like!, art: s.art && Object.hasOwn(KEEPSAKES, s.art) ? s.art : s.like!, own: true, need: s.need ?? NEEDS.has(s.like!), hidden: false }))
  // Your own come first: you made them because the others didn't fit.
  const all = [...own, ...standard]
  const byKey = new Map([...all, builtIn("income"), builtIn("savings")].map((c) => [c.key, c]))
  found = { all, shown: all.filter((c) => !c.hidden), get: (key) => byKey.get(key) ?? byKey.get("other")! }
  made.set(settings, found)
  return found
}

export const BUILT_IN = categoriesOf()

/** Where an entry, a part or a bill is filed. */
export const keyOf = (x: { category: CategoryId; own?: string }): string => x.own ?? x.category

/** How a category is stored on an entry: the built-in one, and yours beside it when it has one. */
export function filedUnder(key: string, categories: Categories): { category: ExpenseId; own?: string } {
  const { base, own } = categories.get(key)
  return own ? { category: base, own: key } : { category: base }
}
