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
import { closeSheet, forgetSheet, useUi, type Sheet } from "@/store/ui"

function Body({ sheet, data, today }: { sheet: Sheet; data: Data; today: string }) {
  switch (sheet.kind) {
    case "entry":
      return <EntrySheet entry={sheet.entry} data={data} today={today} />
    case "category":
      return <CategorySheet draft={sheet.draft} date={sheet.date} />
    case "calendar":
      return <CalendarSheet data={data} today={today} />
    case "budget":
      return <BudgetSheet data={data} today={today} month={sheet.month} amount={sheet.amount} limits={sheet.limits} />
    case "bills":
      return <BillsSheet data={data} today={today} add={sheet.add} />
    case "goals":
      return <GoalsSheet data={data} today={today} id={sheet.id} add={sheet.add} />
    case "person":
      return <PersonSheet data={data} personKey={sheet.who} />
    case "search":
      return <SearchSheet data={data} today={today} start={sheet.text} category={sheet.category} />
    case "settings":
      return <SettingsSheet data={data} />
    case "watch":
      return <WatchSheet data={data} today={today} />
    case "help":
      return <HelpSheet />
    case "install":
      return <InstallSheet data={data} />
    case "categories":
      return <CategoriesSheet data={data} add={sheet.add} />
    case "restore":
      return <RestoreSheet restore={sheet.file} from={sheet.from} />
  }
}

/** Every sheet opens here, one at a time, in one drawer that follows the finger. */
export function SheetHost({ data, today }: { data: Data; today: string }) {
  const sheet = useUi((ui) => ui.sheet)
  const open = useUi((ui) => ui.open)
  return (
    <Drawer.Root open={open} onOpenChange={(next) => !next && closeSheet()} onOpenChangeComplete={(next) => !next && forgetSheet()}>
      <Drawer.VirtualKeyboardProvider>
        <Drawer.Portal>
          <Drawer.Backdrop className="sheet-backdrop" />
          <Drawer.Viewport className="fixed inset-0 z-50 flex items-end justify-center">
            {/* A field isn't focused on opening: the keyboard would cover what the sheet has to say. Search asks for it. */}
            <Drawer.Popup initialFocus={false} className="sheet relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.5rem)] w-full max-w-md flex-col rounded-t-sheet bg-card outline-none">
              {sheet && <Body key={sheet.key} sheet={sheet} data={data} today={today} />}
              <NoticeBar inSheet />
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.VirtualKeyboardProvider>
    </Drawer.Root>
  )
}
