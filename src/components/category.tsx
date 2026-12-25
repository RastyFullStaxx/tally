import { cx } from "@/lib/cx"
import { useCategories } from "@/store/notebook"

/** A picture's colour. A category wears the colour of its picture. */
export const artColor = (art: string) => `var(--cat-${art})`

/** The small coloured label beside an entry. */
export function CategoryChip({ category, label }: { category: string; label?: string }) {
  const { name, art } = useCategories().get(category)
  return (
    <span
      className="max-w-[min(9rem,100%)] shrink-0 truncate rounded-chip px-1.5 py-0.5 text-tiny font-medium"
      // The colour, moved toward the text colour until it reads as text.
      style={{ color: `color-mix(in oklab, ${artColor(art)} 62%, var(--ink))`, background: `color-mix(in oklab, ${artColor(art)} 17%, transparent)` }}
    >
      {label ?? name}
    </span>
  )
}

/** The little object that stands for a category, rendered in Blender (scripts/art). Decoration: the name is beside it. */
export const CategoryArt = ({ category, ...props }: { category: string; size?: number; className?: string }) => <Art art={useCategories().get(category).art} {...props} />

export function Art({ art, size = 36, className }: { art: string; size?: number; className?: string }) {
  return (
    <img
      src={`/art/${art}.webp`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cx("shrink-0 object-contain", className)}
      style={{ width: size, height: size }}
    />
  )
}
