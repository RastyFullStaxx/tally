import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"

import { deleteSeveral, fileSeveral, moveSeveral } from "@/app/edits"
import { Cat } from "@/components/Cat"
import { artColor } from "@/components/category"
import { EntryRow } from "@/components/EntryRow"
import { CloseIcon, RightIcon, SearchIcon } from "@/components/icons"
import { CheckIcon, HistoryIcon } from "@/components/icons-more"
import { Button } from "@/components/ui/Button"
import { RowButton } from "@/components/ui/Card"
import { dayLabel, monthName, monthOf, monthShort, shiftMonth, shortDate } from "@/lib/dates"
import { cx } from "@/lib/cx"
import { count, formatPeso, formatPesoWhole as pesos, formatShort } from "@/lib/format"
import { keyOf } from "@/lib/categories"
import { isLoan, type Data } from "@/lib/model"
import { byMonth, datesIn, inOrder, monthIn, monthToken, search, suggest, tokenLabel, totalsOf, type Hit, type Owed, type Suggestion, type Token, type Totals } from "@/lib/search"
import { canFile } from "@/lib/several"
import { CategoryList } from "@/sheets/CategoryList"
import { Frame, openFrom } from "@/sheets/Frame"
import { DayPicker } from "@/sheets/PickSheets"
import { clearSearches, recentSearches, rememberSearch } from "@/store/lately"
import { useCategories } from "@/store/notebook"
import { openSheet } from "@/store/ui"

// Kept while the app runs, so opening a result and coming back finds the same list.
const PAGE = 60
let left: { text: string; tokens: Token[]; shown: number; byAmount: boolean; limitIn?: string } = { text: "", tokens: [], shown: PAGE, byAmount: false }

/** "12 entries, ₱3,410 spent, about ₱284 each". */
const sumUp = (n: number, sums: Totals, fromSaved = 0) =>
  [
    count(n, "entry", "entries"),
    sums.spent && `${formatPeso(sums.spent)} spent${fromSaved ? `, ${formatPeso(fromSaved)} of it from savings` : ""}`,
    n > 1 && sums.average > 0 && `about ${pesos(sums.average)} each`,
    sums.income && `${formatPeso(sums.income)} in`,
    sums.saved && `${formatPeso(sums.saved)} saved`,
  ]
    .filter(Boolean)
    .join(", ")

/** "Ana owes you ₱3,900", "You owe Ben ₱400". A bill split without names is owed by the others. */
const owing = ({ name, balance }: Owed) =>
  balance > 0
    ? `${name ? `${name} owes` : "The others owe"} you ${formatPeso(balance)}`
    : balance < 0
      ? `You owe ${name || "the others"} ${formatPeso(-balance)}`
      : `You and ${name || "the others"} are all settled`

/** Every entry ever logged. Type what you remember of it, or tap a filter; all of them have to fit. */
export function SearchSheet({ data, today, start, category, again, limitIn }: { data: Data; today: string; start?: string; category?: string; again?: boolean; limitIn?: string }) {
  const categories = useCategories()
  const nameOf = (t: Token) => tokenLabel(t, categories)
  const [text, setText] = useState(start ?? left.text)
  const [tokens, setTokens] = useState<Token[]>(category && !again ? [{ kind: "category", category }] : start === undefined ? left.tokens : [])
  const [shown, setShown] = useState(again ? left.shown : PAGE)
  const [byAmount, setByAmount] = useState(!!again && left.byAmount)
  // The month of the limit on Budget this was opened from, also after looking at an entry.
  const [month] = useState(again ? left.limitIn : limitIn)
  const [recent, setRecent] = useState(recentSearches)
  // The entries selected to change together, null when a tap opens one. `asking` is what for.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [asking, setAsking] = useState<"category" | "day" | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Typing stays instant on a long history: the list catches up a beat later.
  const typed = useDeferredValue(text)
  const active = typed.trim() !== "" || tokens.length > 0
  const found = useMemo(() => (active ? search(data.entries, typed, tokens, today, categories, data.goals) : null), [data.entries, data.goals, typed, tokens, today, categories, active])
  const ideas = useMemo(() => suggest(data.entries, typed, today, categories, data.goals), [data.entries, data.goals, typed, today, categories])

  useEffect(() => {
    left = { text, tokens, shown, byAmount, limitIn: month }
  }, [text, tokens, shown, byAmount, month])
  // Straight to typing, unless it was opened with something to find, or it's back at what was found.
  useEffect(() => {
    if (start === undefined && !again) input.current?.focus({ preventScroll: true })
  }, [start, again])

  const update = (next: string, chips = tokens) => {
    setText(next)
    setTokens(chips)
    setShown(PAGE)
    // What was selected may not be in the new list, and changing what you can't see would surprise you.
    setPicked(picked && (next.trim() || chips.length) ? new Set() : null)
  }
  const take = (s: Suggestion) => update(s.text ?? "", s.token ? [...tokens.filter((t) => t.kind !== s.token!.kind || t.kind === "person"), s.token] : tokens)
  const open = (hit: Hit) => {
    if (picked) return setPicked(new Set(picked.has(hit.entry.id) ? [...picked].filter((id) => id !== hit.entry.id) : [...picked, hit.entry.id]))
    rememberSearch(text)
    openFrom({ kind: "search", again: true }, hit.entry)
  }

  // The same search in every month, also when it's narrowed to one: the row of months is how to get to the others.
  const over = useMemo(() => {
    const { dates, rest } = datesIn(found?.corrected ?? typed, today, categories)
    const others = tokens.filter((t) => t.kind !== "date")
    const asked = [...dates, ...tokens.filter((t) => t.kind === "date")]
    const picked = asked.length === 1 ? monthIn(asked[0]) : null
    if (!found || (asked.length && !picked)) return null
    const { hits } = asked.length ? search(data.entries, rest, others, today, categories, data.goals) : found
    return { ...byMonth(hits), hits, picked, rest, others }
  }, [found, typed, tokens, data.entries, data.goals, today, categories])

  const months = useMemo(() => {
    const all = found?.hits ?? []
    // By amount there are no months to put them under: it's one list.
    if (found?.order || byAmount) return [{ month: null, hits: (found?.order ? all : inOrder(all, "big")).slice(0, shown) }]
    // The best matches come first, so the same month can turn up again further down: one heading holds them all.
    const groups = new Map<string, Hit[]>()
    for (const hit of all.slice(0, shown)) {
      const month = monthOf(hit.entry.date)
      groups.set(month, [...(groups.get(month) ?? []), hit])
    }
    return [...groups].map(([month, hits]) => ({ month, hits })).sort((a, b) => (a.month < b.month ? 1 : -1))
  }, [found, shown, byAmount])

  const chosen = picked ? (found?.hits ?? []).filter((h) => picked.has(h.entry.id)) : []
  const entries = chosen.map((h) => h.entry)
  const finish = () => (setPicked(null), setAsking(null))
  const select = () => (setPicked(new Set()), input.current?.blur())
  if (asking && chosen.length)
    return (
      <Frame key={asking} title={`Move ${count(chosen.length, "entry", "entries")} to`} back={() => setAsking(null)} tall>
        {asking === "category" ? (
          <CategoryList onPick={(key) => (fileSeveral(entries, key, categories), finish())} />
        ) : (
          <DayPicker data={data} today={today} start={monthOf(entries[0].date)} onPick={(date) => (moveSeveral(entries, date), finish())} />
        )}
      </Frame>
    )
  const all = !!found && chosen.length === found.hits.length

  return (
    <Frame
      key="found"
      title={!picked ? "Search" : chosen.length ? `${chosen.length} selected` : "Select entries"}
      tall
      back={picked ? () => setPicked(null) : undefined}
      action={
        picked && found?.hits.length
          ? { label: all ? "None" : "All", run: () => setPicked(new Set(all ? [] : found.hits.map((h) => h.entry.id))) }
          : month && !picked
            ? { label: "Change limit", run: () => openSheet({ kind: "budget", month }) }
            : found?.hits.length
              ? { label: "Select", run: select }
              : undefined
      }
      foot={
        picked && (
          <div className="grid grid-cols-3 gap-2">
            <Button kind="quiet" className="px-2" disabled={!entries.some(canFile)} onClick={() => setAsking("category")}>
              Category
            </Button>
            <Button kind="quiet" className="px-2" disabled={!entries.length} onClick={() => setAsking("day")}>
              Day
            </Button>
            <Button kind="danger" className="px-2" disabled={!entries.length} onClick={() => (deleteSeveral(entries), finish())}>
              Delete
            </Button>
          </div>
        )
      }
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          rememberSearch(text)
          setRecent(recentSearches())
          input.current?.blur() // the results are already there; this puts the keyboard away
        }}
        className="sticky top-0 z-10 -mx-1 bg-card px-1 pt-1 pb-2"
      >
        <div className="flex h-12 items-center gap-2 rounded-control bg-press pl-3 focus-within:outline-2 focus-within:outline-gold">
          <SearchIcon aria-hidden className="size-5 shrink-0 text-faint" />
          <input
            ref={input}
            type="search"
            value={text}
            onChange={(e) => update(e.target.value)}
            aria-label="Search entries"
            placeholder="grab last month, over 500, lunch"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            className="h-full min-w-0 flex-1 bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {(text || tokens.length > 0) && (
            <button type="button" aria-label="Clear the search" onClick={() => (update("", []), input.current?.focus())} className="flex size-12 shrink-0 items-center justify-center text-muted">
              <CloseIcon className="size-5" />
            </button>
          )}
        </div>
        {(tokens.length > 0 || (active && ideas.length > 0)) && (
          <div className="-mx-3 mt-1 -mb-1 no-bar flex gap-1.5 overflow-x-auto overflow-y-hidden px-3 py-1" role="group" aria-label="Filters">
            {tokens.map((t, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Remove the filter ${nameOf(t)}`}
                onClick={() =>
                  update(
                    text,
                    tokens.filter((x) => x !== t)
                  )
                }
                className="relative flex h-9 shrink-0 pressable items-center gap-1 rounded-full bg-gold pr-2 pl-3 text-small font-semibold text-on-gold after:absolute after:inset-x-0 after:-inset-y-1"
              >
                {nameOf(t)}
                <CloseIcon className="size-4" />
              </button>
            ))}
            {active &&
              ideas.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => take(s)}
                  className="relative h-9 shrink-0 pressable rounded-full bg-press px-3 text-small after:absolute after:inset-x-0 after:-inset-y-1"
                >
                  {s.label}
                </button>
              ))}
          </div>
        )}
      </form>

      {!active && (
        <>
          {recent.length > 0 && (
            <section className="mb-4">
              <div className="flex items-center justify-between">
                <h3 className="text-small text-faint">Recent</h3>
                <Button kind="plain" size="small" className="-mr-3" onClick={() => (clearSearches(), setRecent([]))}>
                  Clear
                </Button>
              </div>
              {recent.map((q) => (
                <button key={q} type="button" onClick={() => update(q)} className="flex min-h-11 w-full items-center gap-3 rounded-control text-left text-row active:bg-press">
                  <HistoryIcon className="size-5 text-faint" />
                  <span className="truncate">{q}</span>
                </button>
              ))}
            </section>
          )}
          {ideas.length > 0 && (
            <section>
              <h3 className="mb-2 text-small text-faint">You log these a lot</h3>
              <div className="flex flex-wrap gap-2">
                {ideas.map((s) => (
                  <button key={s.id} type="button" onClick={() => take(s)} className="h-11 pressable rounded-full bg-press px-4 text-row">
                    {s.label} {s.detail && <span className="text-small text-faint">{s.detail}</span>}
                  </button>
                ))}
              </div>
            </section>
          )}
          {!data.entries.length && <Nothing title="Nothing logged yet" text="Entries you type on Today show up here." />}
        </>
      )}

      {/* There before the first result: a region that arrives with its text isn't read out. */}
      <div aria-live="polite" className={cx("text-small text-muted money", found && "pt-1 pb-2")}>
        {found && (
          <>
            {found.ignored.length > 0 && <p>Nothing has “{found.ignored.join("”, “")}”, so it was left out</p>}
            {found.corrected && found.hits.length > 0 && (
              <p>
                Showing <span className="font-medium text-ink">{found.corrected}</span>
              </p>
            )}
            {!picked &&
              found.owed.map((person) => (
                <RowButton key={person.key} onClick={() => openSheet({ kind: "person", who: person.key })} className="text-ink">
                  <span className="min-w-0 flex-1 font-semibold">{owing(person)}</span>
                  <RightIcon aria-hidden className="size-4 shrink-0 text-faint" />
                </RowButton>
              ))}
            {found.hits.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-x-2">
                <p className="min-w-0 flex-[1_1_8rem]">{chosen.length ? sumUp(chosen.length, totalsOf(chosen)) : sumUp(found.hits.length, found, found.paid)}</p>
                <div className="-mr-3 flex shrink-0">
                  {/* Its place in the header is taken by the limit. */}
                  {month && !picked && (
                    <Button kind="plain" size="small" onClick={select}>
                      Select
                    </Button>
                  )}
                  {found.hits.length > 2 && !found.order && (
                    <Button kind="plain" size="small" onClick={() => setByAmount(!byAmount)}>
                      {byAmount ? "Newest first" : "Biggest first"}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {found && (
        <>
          {over && over.months.length > 1 && <MonthRow {...over} today={today} pick={(month) => update(over.rest, month === over.picked ? over.others : [...over.others, monthToken(month)])} />}
          {months.map(({ month, hits }) => (
            <section key={month} aria-label={month ? `${monthName(month)} ${month.slice(0, 4)}` : "By amount"}>
              {month && (
                <h3 className="border-b border-rule pt-2 pb-1 text-small font-medium text-muted">
                  {monthName(month)} {month.slice(0, 4)}
                </h3>
              )}
              <ul>
                {hits.map((hit) => (
                  <li key={hit.entry.id} className="border-b border-rule">
                    <EntryRow
                      entry={hit.entry}
                      onOpen={() => open(hit)}
                      selected={picked?.has(hit.entry.id)}
                      lead={
                        <>
                          {picked && <Mark on={picked.has(hit.entry.id)} />}
                          <span className="w-13 shrink-0 text-small whitespace-nowrap text-faint money">
                            {month ? dayLabel(hit.entry.date) : shortDate(hit.entry.date)}
                            {!month && hit.entry.date.slice(0, 4) !== today.slice(0, 4) && <span className="block">{hit.entry.date.slice(0, 4)}</span>}
                          </span>
                        </>
                      }
                      {...(hit.part ? { amount: formatPeso(hit.amount), note: `${categories.get(hit.part).name} part of ${formatPeso(hit.entry.amount)}` } : {})}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {found.hits.length > shown && (
            <Button kind="quiet" full className="mt-3" onClick={() => setShown(shown + PAGE * 3)}>
              {found.order || byAmount ? "Show more" : "Show older ones"}
            </Button>
          )}
          {!found.hits.length && <Nothing title="Nothing matches" text={tokens.length ? "Try removing a filter." : "Try part of a word, an amount like 245, or a month."} />}
        </>
      )}
    </Frame>
  )
}

/** The round box in front of an entry while several are being selected. */
const Mark = ({ on }: { on: boolean }) => (
  <span aria-hidden className={cx("flex size-6 shrink-0 items-center justify-center rounded-full", on ? "bg-gold text-on-gold" : "border-2 border-faint")}>
    {on && <CheckIcon className="size-4" />}
  </span>
)

/** What the search comes to in each of six months. A tap narrows it to that month, and a second one opens it up again. */
function MonthRow({ of, months, hits, picked, pick, today }: ReturnType<typeof byMonth> & { hits: Hit[]; picked: string | null; pick: (month: string) => void; today: string }) {
  const categories = useCategories()
  const last = months.at(-1)!.month
  const end = picked && picked < shiftMonth(last, -5) ? shiftMonth(picked, 5) : last
  const shown = months.filter((m) => m.month <= end).slice(-6)
  const top = Math.max(...shown.map((m) => m.amount), 1)
  // In the colour of its category when all of it is in one.
  const keys = new Set(hits.filter((h) => !isLoan(h.entry)).map((h) => h.part ?? keyOf(h.entry)))
  const color = of === "income" ? "var(--mint)" : of === "saved" ? "var(--lime)" : keys.size === 1 ? artColor(categories.get([...keys][0]).art) : "var(--spent)"
  return (
    <div role="group" aria-label="By month" className="mb-1 grid auto-cols-fr grid-flow-col gap-1">
      {shown.map(({ month, amount }) => (
        <button
          key={month}
          type="button"
          aria-pressed={month === picked}
          onClick={() => pick(month)}
          className={cx("flex pressable flex-col items-center rounded-control pt-1.5 pb-1 active:bg-press", month === picked && "bg-press")}
        >
          <span aria-hidden className="text-tiny text-muted money">
            {amount ? formatShort(amount) : ""}
          </span>
          {/* An unfinished month is drawn lighter: it isn't the size it will be. */}
          <span aria-hidden className={cx("mt-0.5 flex h-10 items-end", month === monthOf(today) && "opacity-70")}>
            <span className="w-3 rounded-t-chip" style={{ height: `${Math.max(amount > 0 ? 5 : 0, (amount / top) * 100)}%`, background: color }} />
          </span>
          <span className={cx("mt-1 text-small", month === picked ? "font-semibold text-ink" : "text-faint")}>{monthShort(month)}</span>
          <span className="sr-only">
            {month.slice(0, 4)}, {pesos(amount)}
            {month === monthOf(today) && " so far"}
          </span>
        </button>
      ))}
    </div>
  )
}

function Nothing({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center py-6 text-center">
      <Cat pose="peeking" size={144} />
      <p className="mt-2 text-body font-semibold">{title}</p>
      <p className="text-row text-muted">{text}</p>
    </div>
  )
}
