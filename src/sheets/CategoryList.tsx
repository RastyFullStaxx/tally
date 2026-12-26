import { CategoryArt } from "@/components/category"
import { RightIcon } from "@/components/icons"
import { CheckIcon } from "@/components/icons-more"
import { Select } from "@/components/ui/Field"
import type { Category } from "@/lib/categories"
import { cx } from "@/lib/cx"
import type { ExpenseId } from "@/lib/model"
import { useCategories } from "@/store/notebook"

/** What goes in each category, short enough to read while picking and in full for the guide. */
const HELP: Record<ExpenseId, [short: string, full: string]> = {
  food: ["Meals, snacks, coffee, delivery", "Eaten or drunk right away: meals, snacks, coffee, milk tea, delivery"],
  bills: ["Rent, electricity, load, subscriptions", "Paid regularly: rent, electricity, water, internet, load, subscriptions"],
  groceries: ["Rice, meat, veggies, soap, pet food", "Kept at home: rice, meat, veggies, eggs, soap, shampoo, pet food"],
  transport: ["Jeep, Grab, MRT, gas, parking, toll", "Getting somewhere: jeep, tricycle, Grab, MRT, bus, gas, parking, toll"],
  shopping: ["Clothes, gadgets, online orders, gifts", "Things you keep: clothes, shoes, gadgets, online orders, gifts"],
  leisure: ["Movies, games, bars, trips, hobbies", "Fun and going out: movies, games, bars, trips, hobbies"],
  health: ["Medicine, doctor, vitamins, gym", "Your body: medicine, doctor, dentist, vitamins, gym"],
  other: ["Only when nothing above fits", "Only when nothing above fits"],
}
const helpFor = (c: Category, full: boolean) => (c.own ? "Your own" : HELP[c.base][full ? 1 : 0])

/** Every category with what goes in it, all in view: one read, one tap. `guide` lists the unused ones too. */
export function CategoryList({ value, onPick, guide }: { value?: string; onPick: (key: string) => void; guide?: boolean }) {
  const { all, shown } = useCategories()
  return (
    <ul className="-mx-2">
      {(guide ? all : shown).map((c) => (
        <li key={c.key}>
          <button
            type="button"
            aria-pressed={guide ? undefined : value === c.key}
            onClick={() => onPick(c.key)}
            className={cx("flex min-h-13 w-full items-center gap-3 rounded-control px-2 py-1.5 text-left transition-colors active:bg-press", value === c.key && "bg-press")}
          >
            <CategoryArt category={c.key} size={34} />
            <span className="min-w-0 flex-1">
              <span className="block text-row font-medium">{c.name}</span>
              <span className="block text-small text-muted">{c.hidden ? "Not in use" : helpFor(c, !!guide)}</span>
            </span>
            {value === c.key && <CheckIcon className="size-5 shrink-0 text-gold" />}
            {guide && <RightIcon className="size-4 shrink-0 text-faint" />}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The phone's own picker, for a category inside a row. */
export function CategorySelect({ label, value, onChange, options }: { label: string; value: string; onChange: (key: string) => void; options?: readonly string[] }) {
  const { shown, get } = useCategories()
  const keys = options ?? [...new Set([...shown.map((c) => c.key), value])]
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="flex-[1_1_6rem]">
      {keys.map((key) => (
        <option key={key} value={key}>
          {get(key).name}
        </option>
      ))}
    </Select>
  )
}
