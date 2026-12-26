import { loadSheets } from "@/app/chunks"
import { useUpdates } from "@/app/updates"
import { openSheet } from "@/store/ui"

/** The cat's face, top right: Settings, where phones keep the account picture. A dot says an update is ready. */
export function SettingsButton() {
  const { ready } = useUpdates()
  const label = ready ? "Settings. An update is ready" : "Settings"
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerDown={() => void loadSheets().catch(() => {})}
      onClick={() => openSheet({ kind: "settings" })}
      className="relative -mr-1 flex size-[44px] shrink-0 pressable items-center justify-center rounded-full"
    >
      <img src="/art/face.webp" alt="" width={36} height={36} draggable={false} className="size-[36px] rounded-full bg-track object-cover" />
      {ready && <span aria-hidden className="absolute top-0.5 right-0.5 size-3 rounded-full border-2 border-bg bg-coral" />}
    </button>
  )
}
