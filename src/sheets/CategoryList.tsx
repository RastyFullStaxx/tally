import { CategoryArt } from "@/components/category"
import { CheckIcon } from "@/components/icons"
import { cx } from "@/lib/cx"
import { CATEGORIES, EXPENSES, type ExpenseId } from "@/lib/model"

/** What goes in each category, short enough to read while picking and in full for the guide. */
export const CATEGORY_HELP: Record<ExpenseId, [short: string, full: string]> = {
  food: ["Meals, snacks, coffee, delivery", "Eaten or drunk right away: meals, snacks, coffee, milk tea, delivery"],
  bills: ["Rent, electricity, load, subscriptions", "Paid regularly: rent, electricity, water, internet, load, subscriptions"],
  groceries: ["Rice, meat, veggies, soap, pet food", "Kept at home: rice, meat, veggies, eggs, soap, shampoo, pet food"],
  transport: ["Jeep, Grab, MRT, gas, parking, toll", "Getting somewhere: jeep, tricycle, Grab, MRT, bus, gas, parking, toll"],
  shopping: ["Clothes, gadgets, online orders, gifts", "Things you keep: clothes, shoes, gadgets, online orders, gifts"],
  leisure: ["Movies, games, bars, trips, hobbies", "Fun and going out: movies, games, bars, trips, hobbies"],
  health: ["Medicine, doctor, vitamins, gym", "Your body: medicine, doctor, dentist, vitamins, gym"],
  other: ["Only when nothing above fits", "Only when nothing above fits"],
}

/** Every category with what goes in it, all in view: one read, one tap. */
export function CategoryList({ value, onPick }: { value?: ExpenseId; onPick?: (category: ExpenseId) => void }) {
  return (
    <ul className="-mx-2">
      {EXPENSES.map((c) => {
        const row = (
          <>
            <CategoryArt category={c} size={34} />
            <span className="min-w-0 flex-1">
              <span className="block text-row font-medium">{CATEGORIES[c]}</span>
              <span className="block text-small text-muted">{CATEGORY_HELP[c][onPick ? 0 : 1]}</span>
            </span>
            {value === c && <CheckIcon className="size-5 shrink-0 text-gold" />}
          </>
        )
        const shape = "flex min-h-13 w-full items-center gap-3 rounded-control px-2 py-1.5 text-left"
        return (
          <li key={c}>
            {onPick ? (
              <button type="button" aria-pressed={value === c} onClick={() => onPick(c)} className={cx(shape, "transition-colors active:bg-press", value === c && "bg-press")}>
                {row}
              </button>
            ) : (
              <div className={shape}>{row}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The phone's own picker, for a category inside a row. */
export function CategorySelect({ label, value, onChange, options = EXPENSES }: { label: string; value: ExpenseId; onChange: (category: ExpenseId) => void; options?: readonly ExpenseId[] }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as ExpenseId)} className="h-11 min-w-0 flex-1 appearance-none truncate rounded-control bg-press px-3 text-ink">
      {options.map((c) => (
        <option key={c} value={c}>
          {CATEGORIES[c]}
        </option>
      ))}
    </select>
  )
}
