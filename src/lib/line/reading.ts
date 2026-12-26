// What reading a line gives, and what it goes by.
import type { Categories } from "../categories.ts"
import type { BudgetRow, Entry } from "../model.ts"
import type { Hidden, Pots } from "./goal-line.ts"
import type { Known } from "./people-line.ts"

export type Draft = Pick<Entry, "amount" | "income" | "note" | "category" | "own" | "parts" | "people" | "goal" | "covered">

export type Reading =
  // date: only when the line names another day. maybeIn: it's read as spending, and its words could also mean it came in
  | { kind: "entry"; draft: Draft; date: string | null; maybeIn?: true }
  | { kind: "later"; draft: Draft; date: string } // spending on a day that hasn't come yet: kept as a bill, not counted as spent
  | { kind: "balance"; of: "cash" | "savings"; amount: number }
  | ({ kind: "budget"; month: string } & Partial<BudgetRow>) // a month's budget, or a limit in it, to check and save in its sheet
  | { kind: "hint"; text: string } // why it can't be saved yet, and what to type instead

export type EntryReading = Extract<Reading, { kind: "entry" }>
export type LaterReading = Extract<Reading, { kind: "later" }>

/** Picks a category for a note, by its key. */
export type Guess = (note: string, amount: number) => string
export type Context = { today: string; guess?: Guess; people?: Known; categories?: Categories; savings?: Pots }
/** The same while a line is being read, with the names of goals out of it. */
export type Inside = Required<Context> & { hidden: Hidden }
