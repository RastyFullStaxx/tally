import { useId, useMemo, useState, type FormEvent } from "react"

import { Art } from "@/components/category"
import { PlusIcon } from "@/components/icons-more"
import { Button } from "@/components/ui/Button"
import { Switch } from "@/components/ui/Choice"
import { Field } from "@/components/ui/Field"
import { Pictures, pictureFor } from "@/components/Pictures"
import { MOST_OWN, type Category, type Keepsake } from "@/lib/categories"
import { shortDate } from "@/lib/dates"
import { count } from "@/lib/format"
import { fileUnder, moveCategory, restoreCategory, withCategory, withoutCategory } from "@/lib/own-categories"
import { CATEGORIES, type CategorySetting, type Data, type ExpenseId } from "@/lib/model"
import { alikeIn } from "@/lib/tidy"
import { CategoryList } from "@/sheets/CategoryList"
import { Frame } from "@/sheets/Frame"
import { change, currentData, useCategories } from "@/store/notebook"
import { hush, say } from "@/store/ui"

/** The built-in category each picture is most like: where an older version of Tally, or a removed category, files it. */
const LIKE: Record<Keepsake, ExpenseId> = {
  pets: "groceries",
  baby: "groceries",
  school: "other",
  home: "other",
  giving: "other",
  care: "health",
  coffee: "food",
  travel: "leisure",
  fitness: "health",
  phone: "other",
  laptop: "shopping",
  clothes: "shopping",
  music: "leisure",
  work: "other",
  plant: "shopping",
  cake: "leisure",
  umbrella: "other",
  car: "transport",
}

/** Every category: what goes in it, and a tap to rename it, stop using it or add one of your own. */
export function CategoriesSheet({ data, add }: { data: Data; add?: boolean }) {
  const { all } = useCategories()
  const [editing, setEditing] = useState<string | null>(add ? "new" : null)
  // One removed in another window has no form any more.
  const edited = all.find((c) => c.key === editing)
  if (editing === "new" || edited) return <CategoryForm data={data} category={edited} onDone={() => setEditing(null)} />
  const full = all.filter((c) => c.own).length >= MOST_OWN
  return (
    <Frame title="Categories" tall>
      <p className="mb-1 text-small text-muted">For an entry, stop at the first one that fits. Tap one here to rename it or stop using it.</p>
      <CategoryList guide onPick={setEditing} />
      <Button kind="soft" full className="mt-3" disabled={full} onClick={() => setEditing("new")}>
        <PlusIcon className="size-5" />
        {full ? `${MOST_OWN} of your own is the most` : "Add your own"}
      </Button>
    </Frame>
  )
}

function CategoryForm({ data, category, onDone }: { data: Data; category?: Category; onDone: () => void }) {
  const form = useId()
  const { all, get } = useCategories()
  const own = !category || category.own
  const [name, setName] = useState(category?.name ?? "")
  const [art, setArt] = useState<string>(category?.art ?? "")
  const [bills, setBills] = useState(category?.base === "bills")
  const [need, setNeed] = useState(!!category?.need)
  const [used, setUsed] = useState(!category?.hidden)
  const [move, setMove] = useState<boolean | null>(null)
  const typed = name.trim()
  // "Coffee" picks the cup by itself, until another picture is tapped.
  const picture = art || pictureFor(typed) || "umbrella"
  const twice = all.some((c) => c.key !== category?.key && c.name.toLowerCase() === typed.toLowerCase())
  const past = useMemo(() => (category || twice ? [] : alikeIn(data.entries, typed)), [category, twice, data.entries, typed])
  const like = bills ? "bills" : category && category.base !== "bills" ? category.base : (LIKE[picture as Keepsake] ?? "other")
  // Moved by itself only when nothing would leave a category it was put in: a "grab home" isn't about the home.
  const moves = move ?? past.every((e) => e.category === like)
  const ready = own ? !!typed && !twice : !twice

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    const now = Date.now()
    if (!own) {
      const id = category.key as ExpenseId
      change((d) => withCategory(d, { id, name: typed === CATEGORIES[id] ? "" : typed, need, hidden: !used, at: now }))
      return onDone()
    }
    const setting: CategorySetting = { id: category?.key ?? `own:${crypto.randomUUID().slice(0, 8)}`, name: typed, like, art: picture, need: need || bills, at: now }
    const moved = moves ? past.map((e) => e.id) : []
    const before = currentData()
    change((d) => {
      const next = fileUnder(withCategory(d, setting), moved, { category: like, own: setting.id }, now)
      return category && category.base !== like ? moveCategory(next, setting.id, like, now) : next
    })
    if (moved.length)
      say(`${count(moved.length, "entry", "entries")} moved to ${typed}.`, {
        label: "Undo",
        run: () => {
          const were = new Map(before.entries.map((e) => [e.id, e]))
          change((d) => moved.reduce((all, id) => fileUnder(all, [id], were.get(id)!, Date.now()), d))
          hush()
        },
      })
    onDone()
  }
  const remove = () => {
    if (!category) return
    const before = currentData()
    change((d) => withoutCategory(d, category.key, Date.now()))
    say(`${category.name} removed. Its entries are in ${get(category.base).name}.`, { label: "Undo", run: () => (change((d) => restoreCategory(d, before, category.key, Date.now())), hush()) })
    onDone()
  }

  return (
    <Frame title={category ? category.name : "A category of your own"} back={onDone} action={{ label: "Save", form, off: !ready }} tall>
      <form id={form} onSubmit={save} className="space-y-4">
        <Art art={picture} size={96} className="mx-auto" />
        <Field
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={own ? "Pets" : CATEGORIES[category.key as ExpenseId]}
          maxLength={24}
          autoComplete="off"
          error={twice ? "There's already one with that name" : null}
          hint={!own && typed !== CATEGORIES[category.key as ExpenseId] ? `Tally calls it ${CATEGORIES[category.key as ExpenseId]}` : null}
        />
        {own && <Pictures value={picture} onPick={setArt} />}
        <div className="divide-y divide-rule rounded-card bg-press px-3">
          {past.length > 0 && (
            <Switch checked={moves} onChange={setMove} hint={`Like ${past.at(-1)!.note}, ${shortDate(past.at(-1)!.date)}`}>
              Move {count(past.length, "past entry", "past entries")} here
            </Switch>
          )}
          {/* Bills always are. */}
          {!bills && (
            <Switch checked={need} onChange={setNeed} hint="Tally won't suggest spending less on it">
              It's a need
            </Switch>
          )}
          {own && (
            <Switch checked={bills} onChange={setBills} hint="Paying one doesn't count as today's spending">
              It's for bills
            </Switch>
          )}
          {!own && category.key !== "other" && (
            <Switch checked={used} onChange={setUsed} hint="Entries already in it stay there">
              Show it when picking
            </Switch>
          )}
        </div>
        {category?.own && (
          <Button kind="danger" className="-ml-4" onClick={remove}>
            Remove this category
          </Button>
        )}
      </form>
    </Frame>
  )
}
