import { cx } from "@/lib/cx"
import { CATEGORIES, type CategoryId } from "@/lib/model"

export const categoryColor = (category: CategoryId) => `var(--cat-${category})`
/** A category's colour, moved toward the text colour until it reads as text. */
export const categoryInk = (category: CategoryId) => `color-mix(in oklab, ${categoryColor(category)} 62%, var(--ink))`

/** The small coloured label beside an entry. */
export function CategoryChip({ category, label }: { category: CategoryId; label?: string }) {
  return (
    <span
      className="shrink-0 rounded-chip px-1.5 py-0.5 text-tiny font-medium"
      style={{ color: categoryInk(category), background: `color-mix(in oklab, ${categoryColor(category)} 17%, transparent)` }}
    >
      {label ?? CATEGORIES[category]}
    </span>
  )
}

export const CategoryDot = ({ category }: { category: CategoryId }) => <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: categoryColor(category) }} />

/** The little object that stands for a category, rendered in Blender (scripts/art). Decoration: the name is beside it. */
export function CategoryArt({ category, size = 36, className }: { category: CategoryId; size?: number; className?: string }) {
  return (
    <img
      src={`/art/${category}.webp`}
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
