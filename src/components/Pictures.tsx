import { Art } from "@/components/category"
import { KEEPSAKES, type Keepsake } from "@/lib/categories"
import { cx } from "@/lib/cx"

const PICTURES = Object.keys(KEEPSAKES) as Keepsake[]

/** The picture a name asks for by itself: "Coffee" is the cup, "New laptop" the laptop. */
export const pictureFor = (name: string): Keepsake | undefined => {
  const words = name.toLowerCase().split(/\s+/)
  if (words.some((w) => /^(?:family|pamilya|parents|magulang)$/.test(w))) return "giving"
  return PICTURES.find((p) => words.some((w) => w === p || KEEPSAKES[p].toLowerCase().split(" ")[0] === w))
}

/** One picture out of all of them, all in view. */
export function Pictures({ value, onPick }: { value: string; onPick: (picture: Keepsake) => void }) {
  return (
    <div role="radiogroup" aria-label="Picture" className="grid grid-cols-6 gap-1">
      {PICTURES.map((p) => (
        <label
          key={p}
          title={KEEPSAKES[p]}
          className={cx(
            "flex aspect-square pressable items-center justify-center rounded-control has-focus-visible:outline-2 has-focus-visible:outline-gold",
            value === p && "bg-press outline-2 outline-gold"
          )}
        >
          <input type="radio" name="picture" aria-label={KEEPSAKES[p]} checked={value === p} onChange={() => onPick(p)} className="sr-only" />
          <Art art={p} size={38} />
        </label>
      ))}
    </div>
  )
}
