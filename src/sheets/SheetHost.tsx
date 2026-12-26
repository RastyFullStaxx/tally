import { useRef } from "react"
import { Drawer } from "@base-ui/react/drawer"

import { NoticeBar } from "@/components/NoticeBar"
import { BillsSheet } from "@/sheets/BillsSheet"
import { BudgetSheet } from "@/sheets/BudgetSheet"
import { CalendarSheet, CategorySheet } from "@/sheets/PickSheets"
import { EntrySheet } from "@/sheets/EntrySheet"
import { GoalsSheet } from "@/sheets/GoalsSheet"
import { PersonSheet } from "@/sheets/MoneySheets"
import { CategoriesSheet } from "@/sheets/CategoriesSheet"
import { HelpSheet, InstallSheet } from "@/sheets/HelpSheets"
import { SearchSheet } from "@/sheets/SearchSheet"
import { RestoreSheet, SettingsSheet } from "@/sheets/SettingsSheet"
import { WatchSheet } from "@/sheets/WatchSheet"
import type { Data } from "@/lib/model"
import { forgetSheet, leaveSheet, offersToSave, say, screenTitle, sheetOpener, useUi, type Sheet } from "@/store/ui"

function Body({ sheet, data, today }: { sheet: Sheet; data: Data; today: string }) {
  switch (sheet.kind) {
    case "entry":
      return <EntrySheet entry={sheet.entry} data={data} today={today} back={sheet.back} />
    case "category":
      return <CategorySheet draft={sheet.draft} date={sheet.date} today={today} />
    case "calendar":
      return <CalendarSheet data={data} today={today} start={sheet.month} />
    case "budget":
      return <BudgetSheet data={data} today={today} month={sheet.month} amount={sheet.amount} limits={sheet.limits} />
    case "bills":
      return <BillsSheet data={data} today={today} add={sheet.add} bill={sheet.bill} />
    case "goals":
      return <GoalsSheet data={data} today={today} id={sheet.id} add={sheet.add} draft={sheet.goal} />
    case "person":
      return <PersonSheet data={data} personKey={sheet.who} />
    case "search":
      return <SearchSheet data={data} today={today} start={sheet.text} category={sheet.category} again={sheet.again} limitIn={sheet.limitIn} />
    case "settings":
      return <SettingsSheet data={data} />
    case "watch":
      return <WatchSheet data={data} today={today} />
    case "help":
      return <HelpSheet first={sheet.first} />
    case "install":
      return <InstallSheet data={data} />
    case "categories":
      return <CategoriesSheet data={data} add={sheet.add} />
    case "restore":
      return <RestoreSheet restore={sheet.file} from={sheet.from} />
  }
}

/**
 * Where the focus goes when a sheet closes: back to what opened it, unless something on the page has it by then, like the
 * entry line. The drawer can't tell by itself, because Search moves the focus into its field before the drawer looks.
 */
function focusAfter() {
  const now = document.activeElement
  return !now || now === document.body || now.closest("[role=dialog]") ? (sheetOpener() ?? screenTitle()) : false
}

/** Every sheet opens here, one at a time, in one drawer that follows the finger. */
export function SheetHost({ data, today }: { data: Data; today: string }) {
  const sheet = useUi((ui) => ui.sheet)
  const open = useUi((ui) => ui.open)
  const popup = useRef<HTMLDivElement>(null)
  // The field somebody last typed in, for as long as its form is there. A swipe or a tap beside the sheet doesn't throw that away.
  const typed = useRef<Element>(null)
  const close = (next: boolean, { cancel }: Drawer.Root.ChangeEventDetails) => {
    if (next) return
    if (offersToSave() || !typed.current?.isConnected) return leaveSheet()
    cancel()
    say("Not saved yet. Save, or close with the X.")
  }
  return (
    <Drawer.Root open={open} onOpenChange={close} onOpenChangeComplete={(next) => !next && forgetSheet()}>
      <Drawer.VirtualKeyboardProvider>
        <Drawer.Portal>
          <Drawer.Backdrop className="sheet-backdrop" />
          <Drawer.Viewport className="fixed inset-0 z-50 flex items-end justify-center">
            {/* The sheet itself takes the focus, not its first field: the keyboard would cover what it has to say. Search asks for it. */}
            <Drawer.Popup
              ref={popup}
              onInput={(e) => (typed.current = (e.target as Element).closest("form:not([role=search])") && (e.target as Element))}
              initialFocus={popup}
              finalFocus={focusAfter}
              data-still={sheet?.kind === "search" || undefined}
              className="sheet relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.5rem)] w-full max-w-md flex-col rounded-t-sheet bg-card outline-none"
            >
              {sheet && <Body key={sheet.key} sheet={sheet} data={data} today={today} />}
              <NoticeBar inSheet />
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.VirtualKeyboardProvider>
    </Drawer.Root>
  )
}
