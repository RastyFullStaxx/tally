import { useId, useMemo, useState, type FormEvent } from "react"

import { Art } from "@/components/category"
import { PlusIcon } from "@/components/icons"
import { Button } from "@/components/ui/Button"
import { Switch } from "@/components/ui/Choice"
import { Field } from "@/components/ui/Field"
import { KEEPSAKES, MOST_OWN, type Category, type Keepsake } from "@/lib/categories"
import { cx } from "@/lib/cx"
import { count } from "@/lib/format"
import { fileUnder, withCategory, withoutCategory } from "@/lib/ledger"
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
const PICTURES = Object.keys(KEEPSAKES) as Keepsake[]

/** Every category: what goes in it, and a tap to rename it, stop using it or add one of your own. */
export function CategoriesSheet({ data, add }: { data: Data; add?: boolean }) {
  const { all, get } = useCategories()
  const [editing, setEditing] = useState<string | null>(add ? "new" : null)
  if (editing) return <CategoryForm data={data} category={editing === "new" ? undefined : get(editing)} onDone={() => setEditing(null)} />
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
  const { all } = useCategories()
  const own = !category || category.own
  const [name, setName] = useState(category?.name ?? "")
  const [art, setArt] = useState<string>(category?.art ?? "")
  const [bills, setBills] = useState(category?.base === "bills")
  const [need, setNeed] = useState(!!category?.need)
  const [used, setUsed] = useState(!category?.hidden)
  const [move, setMove] = useState(true)
  const typed = name.trim()
  // "Coffee" picks the cup by itself, until another picture is tapped.
  const picture = art || PICTURES.find((p) => KEEPSAKES[p].toLowerCase() === typed.toLowerCase()) || "umbrella"
  const twice = all.some((c) => c.key !== category?.key && c.name.toLowerCase() === typed.toLowerCase())
  const past = useMemo(() => (category || twice ? [] : alikeIn(data.entries, typed)), [category, twice, data.entries, typed])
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
    const like = bills ? "bills" : category && category.base !== "bills" ? category.base : (LIKE[picture as Keepsake] ?? "other")
    const setting: CategorySetting = { id: category?.key ?? `own:${crypto.randomUUID().slice(0, 8)}`, name: typed, like, art: picture, need: need || bills, at: now }
    const moved = move ? past : []
    const before = currentData()
    change((d) => fileUnder(withCategory(d, setting), moved, { category: like, own: setting.id }, now))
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
    const setting = data.categories!.find((c) => c.id === category.key)!
    const held = data.entries.filter((e) => e.own === category.key).map((e) => e.id)
    change((d) => withoutCategory(d, category.key, Date.now()))
    say(`${category.name} removed. Its entries are in ${CATEGORIES[category.base]}.`, {
      label: "Undo",
      run: () => {
        change((d) => fileUnder(withCategory(d, { ...setting, at: Date.now() }), held, { category: category.base, own: category.key }, Date.now()))
        hush()
      },
    })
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
        {own && (
          <div role="radiogroup" aria-label="Picture" className="grid grid-cols-6 gap-1">
            {PICTURES.map((p) => (
              <label
                key={p}
                title={KEEPSAKES[p]}
                className={cx(
                  "flex aspect-square items-center justify-center rounded-control has-focus-visible:outline-2 has-focus-visible:outline-gold",
                  picture === p && "bg-press outline-2 outline-gold"
                )}
              >
                <input type="radio" name="picture" aria-label={KEEPSAKES[p]} checked={picture === p} onChange={() => setArt(p)} className="sr-only" />
                <Art art={p} size={38} />
              </label>
            ))}
          </div>
        )}
        <div className="divide-y divide-rule rounded-card bg-press px-3">
          {past.length > 0 && (
            <Switch checked={move} onChange={setMove} hint={`Their note says ${typed.toLowerCase()}`}>
              Move {count(past.length, "past entry", "past entries")} here
            </Switch>
          )}
          <Switch checked={need || bills} onChange={setNeed} hint="Tally won't suggest spending less on it">
            It's a need
          </Switch>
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
