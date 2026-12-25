# 9. Your own categories sit beside a built-in one

- Status: accepted
- Date: 2026-12-25

## Context

Eight categories are enough to start with, and too few for someone who wants to know what the dog or the baby costs. The
obvious change, letting `category` be any text, would lose data: a version of Tally that doesn't know a category drops the
whole entry when it reads the notebook, and an older version can be open in another tab or on another phone.

## Decision

- An entry in one of your own keeps a built-in `category` and names yours in the optional field `own` (`own:` and an id).
  An older version reads the built-in one and leaves `own` out. A part of a split receipt and a planned bill do the same.
- Everything that adds up money goes by a **key**: `own` when there is one, else `category` (`keyOf` in
  `src/lib/categories.ts`). Yours is counted on its own, not inside the one it's like, so every total still adds up.
- What the built-in ones are called, whether you use them and whether they're a need are settings too, in the same list.
- **Need or choice** is asked, because advice depends on it: Tally never suggests spending less on a need.
- **Bills** is asked, because paying one isn't today's spending.
- Which built-in one yours is like is not asked. It follows from the picture, and only an older version ever shows it.
- Removing one puts its entries back in the built-in one. If another phone files an entry there before it hears of that,
  `settle` puts it back when the copies meet. That counts as an edit, so all copies end up the same.
- At most 12, with 18 pictures to choose from. A picture brings its colour, so there's nothing else to pick.

## Consequences

- The category learner, the search and the budget limits work with keys, so they needed no special case for yours. The name
  of one is a word the learner knows from the start.
- Opening the notebook in an older version and saving there forgets which entries were in yours. They stay in the built-in
  category, with the money right.
