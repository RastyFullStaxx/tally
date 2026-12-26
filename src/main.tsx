import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import { App } from "@/app/App"
import { Rescue } from "@/app/Rescue"
import { followTextSize } from "@/app/textSize"
import { watchUpdates } from "@/app/updates"
import { checkClock } from "@/store/device"
import { openNotebook } from "@/store/notebook"

checkClock()
openNotebook()
watchUpdates()
followTextSize()
// Ask the phone to keep this app's data even when it runs low on space.
void navigator.storage?.persist?.().catch(() => {})

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Rescue>
      <App />
    </Rescue>
  </StrictMode>
)
